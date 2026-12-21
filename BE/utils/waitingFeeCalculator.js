/**
 * Bộ tính phí chờ xe theo quy tắc mới của ALS / NEXLOG:
 * - Miễn phí thời gian chờ từ lúc tài xế đến nơi (Arrived) cho đến hết giờ làm việc 17:00 cùng ngày (giờ VN UTC+7).
 * - Từ sau 17:00 trở đi tính phí chờ theo đơn giá trong hợp đồng khách hàng (waiting_fee_rate VNĐ/giờ, làm tròn theo block 30 phút).
 * - Các khoản phụ cấp tài xế (chờ thông quan, lưu đêm, nghỉ gần kho khách) do Điều phối viên tự nhập.
 */

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const FREE_CUTOFF_HOUR_VN = 17;
const DEFAULT_WAITING_FEE_PER_HOUR = 150000;

/**
 * Lấy mốc 17:00:00 (UTC+7) của cùng ngày (theo giờ VN) với arrivalDate.
 */
const getVnCutoff17h = (arrivalDate) => {
  const arr = arrivalDate instanceof Date ? arrivalDate : new Date(arrivalDate);
  if (Number.isNaN(arr.getTime())) return null;
  const vnShifted = new Date(arr.getTime() + VN_OFFSET_MS);
  const y = vnShifted.getUTCFullYear();
  const m = vnShifted.getUTCMonth();
  const d = vnShifted.getUTCDate();
  // 17:00:00 giờ VN = 10:00:00 UTC cùng ngày VN
  const cutoffUtcMs = Date.UTC(y, m, d, FREE_CUTOFF_HOUR_VN, 0, 0, 0) - VN_OFFSET_MS;
  return new Date(cutoffUtcMs);
};

/**
 * Đếm số đêm chênh lệch theo ngày lịch Việt Nam (UTC+7).
 */
const countVnNights = (startDate, endDate) => {
  const s = new Date(startDate.getTime() + VN_OFFSET_MS);
  const e = new Date(endDate.getTime() + VN_OFFSET_MS);
  const sDay = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate());
  const eDay = Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate());
  return Math.max(0, Math.round((eDay - sDay) / (24 * 60 * 60 * 1000)));
};

/**
 * Tính thời gian chờ ngoài giờ (sau 17:00) và gợi ý phí chờ theo đơn giá hợp đồng (VNĐ/giờ).
 */
const calculateAfterHoursWaiting = ({
  arrivalTime,
  endTime = new Date(),
  ratePerHour = DEFAULT_WAITING_FEE_PER_HOUR,
} = {}) => {
  const arrDate = arrivalTime ? new Date(arrivalTime) : null;
  const endDate = endTime ? new Date(endTime) : new Date();
  const parsedRate = Number(ratePerHour);
  const effectiveRate =
    Number.isFinite(parsedRate) && parsedRate > 0
      ? parsedRate
      : DEFAULT_WAITING_FEE_PER_HOUR;

  if (!arrDate || Number.isNaN(arrDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return {
      arrival_time: null,
      end_time: endDate && !Number.isNaN(endDate.getTime()) ? endDate.toISOString() : null,
      cutoff_17h_iso: null,
      total_waiting_minutes: 0,
      billable_minutes: 0,
      billable_hours: 0,
      rate_per_hour: effectiveRate,
      suggested_waiting_fee: 0,
      is_overnight: false,
      overnight_nights: 0,
    };
  }

  const arrMs = arrDate.getTime();
  const endMs = Math.max(arrMs, endDate.getTime());
  const totalWaitingMinutes = Math.max(0, Math.round((endMs - arrMs) / 60000));

  const cutoffDate = getVnCutoff17h(arrDate);
  const billableStartMs = Math.max(arrMs, cutoffDate.getTime());
  const billableMinutes =
    endMs > billableStartMs ? Math.ceil((endMs - billableStartMs) / 60000) : 0;

  // Tính theo block 30 phút dựa trên đơn giá hợp đồng VNĐ/giờ
  const halfHourBlocks = billableMinutes > 0 ? Math.ceil(billableMinutes / 30) : 0;
  const suggestedWaitingFee = halfHourBlocks * Math.round(effectiveRate / 2);

  const overnightNights = countVnNights(arrDate, new Date(endMs));

  return {
    arrival_time: arrDate.toISOString(),
    end_time: new Date(endMs).toISOString(),
    cutoff_17h_iso: cutoffDate.toISOString(),
    total_waiting_minutes: totalWaitingMinutes,
    billable_minutes: billableMinutes,
    billable_hours: Number((billableMinutes / 60).toFixed(2)),
    rate_per_hour: effectiveRate,
    suggested_waiting_fee: suggestedWaitingFee,
    is_overnight: overnightNights > 0,
    overnight_nights: overnightNights,
  };
};

/**
 * Tra cứu đơn giá phí chờ (VNĐ/giờ) từ hợp đồng gắn với đơn hàng hoặc hợp đồng của khách hàng.
 */
const resolveContractWaitingRate = async (prisma, orderId) => {
  if (!prisma || !orderId) {
    return {
      ratePerHour: DEFAULT_WAITING_FEE_PER_HOUR,
      contractNumber: null,
      source: "DEFAULT",
    };
  }

  try {
    const order = await prisma.orders.findUnique({
      where: { id: BigInt(orderId) },
      select: {
        contract_id: true,
        customer_id: true,
        transport_contracts: {
          select: { contract_number: true, waiting_fee_rate: true },
        },
      },
    });

    const directRate = Number(order?.transport_contracts?.waiting_fee_rate || 0);
    if (directRate > 0) {
      return {
        ratePerHour: directRate,
        contractNumber: order.transport_contracts.contract_number || null,
        source: "ORDER_CONTRACT",
      };
    }

    if (order?.customer_id) {
      const custContract = await prisma.transport_contracts.findFirst({
        where: {
          customer_id: order.customer_id,
          waiting_fee_rate: { gt: 0n },
        },
        orderBy: [{ valid_to: "desc" }, { id: "desc" }],
        select: { contract_number: true, waiting_fee_rate: true },
      });

      const custRate = Number(custContract?.waiting_fee_rate || 0);
      if (custRate > 0) {
        return {
          ratePerHour: custRate,
          contractNumber: custContract.contract_number || null,
          source: "CUSTOMER_CONTRACT",
        };
      }
    }
  } catch (err) {
    console.warn("[resolveContractWaitingRate] warning:", err.message);
  }

  return {
    ratePerHour: DEFAULT_WAITING_FEE_PER_HOUR,
    contractNumber: null,
    source: "DEFAULT",
  };
};

module.exports = {
  FREE_CUTOFF_HOUR_VN,
  DEFAULT_WAITING_FEE_PER_HOUR,
  getVnCutoff17h,
  calculateAfterHoursWaiting,
  resolveContractWaitingRate,
};
