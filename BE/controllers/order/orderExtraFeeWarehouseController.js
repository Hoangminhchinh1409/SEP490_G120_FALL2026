const prisma = require('../../config/prisma');
const { saveOrderMeta, parseOrderMeta, recordOrderStatusHistory } = require('../../services/orderHelperService');
const { parseOptionalFeeAmount } = require('../../utils/extraFeeRules');
const {
  calculateAfterHoursWaiting,
  resolveContractWaitingRate
} = require('../../utils/waitingFeeCalculator');

const buildOrderWhere = (idParam) => {
  const clean = String(idParam || '').trim();
  return /^\d+$/.test(clean) ? { id: BigInt(clean) } : { order_code: clean };
};

const statusKey = (status) =>
  String(status || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_');

const HOLD_BLOCKED_STATUSES = [
  'DRAFT',
  'PENDING',
  'QUOTED',
  'CANCELLED',
  'CLOSED',
  'DELIVERED',
  'COMPLETED'
];

// Các mode hợp lệ khi xử lý đơn đang chờ thông quan hoặc chờ giao tại kho khách
const RESUME_ALLOWED = {
  CUSTOMS_CLEARED: ['CUSTOMS_HOLD', 'STORED_IN_WAREHOUSE'],
  DELIVERY_READY: ['DELIVERY_WAITING'],
  RECORD_WAITING_FEES: ['CUSTOMS_HOLD', 'DELIVERY_WAITING']
};

const HOLD_REASON_MAX_LENGTH = 500;
const STATE_CHANGED = 'ORDER_STATE_CHANGED';

/**
 * GET /api/orders/:id/waiting-fee-estimate
 * Gợi ý phí chờ xe sau 17:00 cùng ngày (giờ VN) theo đơn giá trong hợp đồng khách hàng.
 */
const getWaitingFeeEstimate = async (req, res) => {
  try {
    const { id } = req.params;
    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
      include: {
        trip_stops: {
          orderBy: { sequence: 'asc' }
        }
      }
    });
    if (!currentOrder) {
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    }

    const curKey = statusKey(currentOrder.status);
    const meta = parseOrderMeta(currentOrder);
    const stops = currentOrder.trip_stops || [];

    const isPickup = (s) =>
      ['PICKUP', 'ORIGIN', 'LẤY HÀNG'].includes(String(s.stop_type || '').trim().toUpperCase());

    let targetStop = null;
    if (curKey === 'CUSTOMS_HOLD') {
      targetStop = stops.find((s) => isPickup(s) && s.actual_arrival) || stops.find((s) => isPickup(s));
    } else if (curKey === 'DELIVERY_WAITING') {
      targetStop = stops.find((s) => !isPickup(s) && s.actual_arrival) || stops.find((s) => !isPickup(s));
    } else {
      targetStop = stops.find((s) => s.actual_arrival) || stops[0] || null;
    }

    let arrivalTime = targetStop?.actual_arrival || null;
    if (!arrivalTime && targetStop?.id) {
      const arrEvent = await prisma.trip_events.findFirst({
        where: { trip_stop_id: targetStop.id, event_type: 'Arrived' },
        select: { phone_time: true, created_at: true },
        orderBy: { created_at: 'desc' }
      });
      if (arrEvent) {
        arrivalTime = arrEvent.phone_time || arrEvent.created_at;
      }
    }
    if (!arrivalTime) {
      arrivalTime =
        curKey === 'DELIVERY_WAITING'
          ? meta.delivery_waiting_at || null
          : meta.customs_hold_at || null;
    }

    const rateInfo = await resolveContractWaitingRate(prisma, currentOrder.id);
    const calc = calculateAfterHoursWaiting({
      arrivalTime,
      endTime: new Date(),
      ratePerHour: rateInfo.ratePerHour
    });

    return res.json({
      success: true,
      estimate: {
        ...calc,
        contract_number: rateInfo.contractNumber,
        rate_source: rateInfo.source,
        order_status: curKey,
        stop_type: targetStop?.stop_type || null
      }
    });
  } catch (err) {
    console.error('getWaitingFeeEstimate Exception:', err);
    return res.status(500).json({ message: 'Lỗi khi tính gợi ý phí chờ xe', error: err.message });
  }
};

/**
 * POST /api/orders/:id/customs-hold
 * Chuyển đơn sang Chờ thông quan (CUSTOMS_HOLD) — xe & tài xế tiếp tục chờ tại điểm lấy hàng cho đến khi lấy được hàng.
 */
const putOrderOnCustomsHold = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      reason,
      waiting_fee = 0,
      driver_allowance_fee = 0
    } = req.body || {};

    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
      include: { customers: true, order_notes: true, extra_fees: true }
    });
    if (!currentOrder) {
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    }
    if (currentOrder.is_closed || HOLD_BLOCKED_STATUSES.includes(statusKey(currentOrder.status))) {
      return res.status(400).json({
        message: `Đơn hàng đang ở trạng thái ${currentOrder.status}${currentOrder.is_closed ? ' (đã đóng)' : ''}, không thể chuyển sang chờ thông quan.`
      });
    }
    if (typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập lý do chờ thông quan.' });
    }
    if (reason.trim().length > HOLD_REASON_MAX_LENGTH) {
      return res.status(400).json({ message: `Lý do tối đa ${HOLD_REASON_MAX_LENGTH} ký tự.` });
    }

    let parsedWaiting;
    let parsedAllowance;
    try {
      parsedWaiting = parseOptionalFeeAmount(waiting_fee, 'Phí chờ xe sau 17h');
      parsedAllowance = parseOptionalFeeAmount(driver_allowance_fee, 'Phụ cấp tài xế chờ');
    } catch (feeErr) {
      return res.status(400).json({ message: feeErr.message });
    }
    const cleanReason = reason.trim();

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const actorId = BigInt(Number(req.user?.id || 3));

    const orderStops = await prisma.trip_stops.findMany({
      where: { order_id: currentOrder.id },
      orderBy: { sequence: 'desc' }
    });
    const activeTripId = orderStops[0]?.trip_id || null;

    const addedFees = [];

    await prisma.$transaction(async (tx) => {
      const moved = await tx.orders.updateMany({
        where: { id: currentOrder.id, status: currentOrder.status },
        data: {
          status: 'CUSTOMS_HOLD',
          document_status: 'Pending Documents',
          updated_at: nowDate
        }
      });
      if (moved.count === 0) throw Object.assign(new Error(STATE_CHANGED), { code: STATE_CHANGED });

      if (parsedWaiting > 0) {
        await tx.extra_fees.create({
          data: {
            order_id: currentOrder.id,
            trip_id: activeTripId,
            fee_type: 'WAITING',
            amount: BigInt(parsedWaiting),
            reason: `[Phí chờ xe sau 17:00 - Chờ thông quan] ${cleanReason}`.slice(0, 255),
            source: 'Dispatcher',
            status: 'Confirmed',
            recorded_by: actorId,
            confirmed_by: actorId,
            confirmed_time: nowDate
          }
        });
        addedFees.push({
          fee_type: 'WAITING',
          label: 'Phí chờ xe ngoài giờ (sau 17:00)',
          amount: parsedWaiting,
          reason: cleanReason
        });
      }

      if (parsedAllowance > 0) {
        await tx.extra_fees.create({
          data: {
            order_id: currentOrder.id,
            trip_id: activeTripId,
            fee_type: 'SURCHARGE',
            amount: BigInt(parsedAllowance),
            reason: `[Phụ cấp tài xế chờ thông quan] ${cleanReason}`.slice(0, 255),
            source: 'Dispatcher',
            status: 'Confirmed',
            recorded_by: actorId,
            confirmed_by: actorId,
            confirmed_time: nowDate
          }
        });
        addedFees.push({
          fee_type: 'SURCHARGE',
          label: 'Phụ cấp tài xế chờ thông quan',
          amount: parsedAllowance,
          reason: cleanReason
        });
      }

      await tx.order_notes.create({
        data: {
          order_id: currentOrder.id,
          content: `[CHỜ THÔNG QUAN TẠI ĐIỂM LẤY] ${cleanReason} | Xe & tài xế chờ tại điểm lấy hàng đến khi lấy được hàng (miễn phí chờ đến 17:00).`.slice(0, 480),
          created_by: actorId
        }
      });
    });

    await recordOrderStatusHistory(currentOrder.id, 'CUSTOMS_HOLD', Number(actorId)).catch(() => {});

    const meta = parseOrderMeta(currentOrder);
    const token = (currentOrder.tracking_token || currentOrder.order_code || '').trim();
    const frontendBase = String(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const reuploadUrl = `${frontendBase}/customer/order-documents/${token}`;

    await saveOrderMeta(
      Number(currentOrder.id),
      {
        customs_hold_reason: cleanReason,
        customs_hold_at: nowIso
      },
      Number(actorId)
    );

    let emailSent = false;
    const customerEmail = meta.customer_email || currentOrder.customers?.email || meta.accounting_email || null;
    if (addedFees.length > 0 && customerEmail) {
      try {
        const { sendExtraFeeNotificationEmail } = require('../../services/emailService');
        const allConfirmed =
          (currentOrder.extra_fees || [])
            .filter((f) => String(f.status || '').toUpperCase() === 'CONFIRMED')
            .reduce((s, f) => s + Number(f.amount || 0), 0) +
          parsedWaiting +
          parsedAllowance;
        const mailRes = await sendExtraFeeNotificationEmail({
          customerEmail,
          customerName: currentOrder.customers?.company_name || currentOrder.receiver_name || 'Quý khách',
          orderCode: currentOrder.order_code,
          fees: addedFees,
          baseAgreedPrice: Number(currentOrder.agreed_price || 0),
          totalExtraFees: allConfirmed,
          note: `Xe và tài xế đang chờ tại điểm lấy hàng do hàng chưa được thông quan (miễn phí chờ đến 17:00 cùng ngày). Vui lòng bổ sung chứng từ hợp lệ tại: ${reuploadUrl}`
        });
        emailSent = Boolean(mailRes?.success);
      } catch (mailErr) {
        console.warn('putOrderOnCustomsHold email warning:', mailErr.message);
      }
    }

    const zaloOpsMessage = `[NEXLOG OPS] Đơn #${currentOrder.order_code} (${currentOrder.customers?.company_name || 'Khách hàng'}) đang chờ thông quan tại điểm lấy hàng: ${cleanReason}. Link bộ chứng từ: ${reuploadUrl}`;

    return res.json({
      success: true,
      message: `Đã chuyển đơn ${currentOrder.order_code} sang Chờ thông quan. Xe & tài xế sẽ chờ tại điểm lấy hàng đến khi hoàn tất thông quan.`,
      status: 'CUSTOMS_HOLD',
      email_sent: emailSent,
      reupload_url: reuploadUrl,
      zalo_ops_message: zaloOpsMessage,
      added_fees: addedFees
    });
  } catch (err) {
    if (err?.code === STATE_CHANGED) {
      return res.status(409).json({ message: 'Trạng thái đơn vừa thay đổi, vui lòng tải lại đơn hàng.' });
    }
    console.error('putOrderOnCustomsHold Exception:', err);
    return res.status(500).json({ message: 'Lỗi khi chuyển trạng thái chờ thông quan', error: err.message });
  }
};

/**
 * POST /api/orders/:id/resume-from-hold
 * Xử lý tiếp tục đơn từ Chờ thông quan (CUSTOMS_HOLD -> ACCEPTED) hoặc Chờ giao tại kho khách (DELIVERY_WAITING -> IN_TRANSIT),
 * hoặc chỉ ghi nhận phụ phí chờ & phụ cấp tài xế trong lúc xe đang chờ (RECORD_WAITING_FEES).
 */
const resumeOrderFromHoldOrWarehouse = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      mode = 'CUSTOMS_CLEARED', // 'CUSTOMS_CLEARED' | 'DELIVERY_READY' | 'RECORD_WAITING_FEES'
      waiting_fee = 0,
      driver_allowance_fee = 0,
      note = ''
    } = req.body || {};

    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
      include: { customers: true, order_notes: true, extra_fees: true }
    });
    if (!currentOrder) {
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    }
    if (!Object.prototype.hasOwnProperty.call(RESUME_ALLOWED, mode)) {
      return res.status(400).json({
        message: 'Phương án xử lý không hợp lệ (chỉ nhận CUSTOMS_CLEARED, DELIVERY_READY hoặc RECORD_WAITING_FEES).'
      });
    }
    const currentKey = statusKey(currentOrder.status);
    if (!RESUME_ALLOWED[mode].includes(currentKey)) {
      return res.status(400).json({
        message: `Đơn hàng đang ở trạng thái ${currentOrder.status}, không thể thực hiện thao tác ${mode}.`
      });
    }

    let pWaiting;
    let pAllowance;
    try {
      pWaiting = parseOptionalFeeAmount(waiting_fee, 'Phí chờ xe sau 17h');
      pAllowance = parseOptionalFeeAmount(driver_allowance_fee, 'Phụ cấp tài xế');
    } catch (feeErr) {
      return res.status(400).json({ message: feeErr.message });
    }

    if (mode === 'RECORD_WAITING_FEES' && pWaiting <= 0 && pAllowance <= 0) {
      return res.status(400).json({
        message: 'Vui lòng nhập ít nhất 1 khoản phụ phí (Phí chờ xe sau 17h hoặc Phụ cấp tài xế) để ghi nhận.'
      });
    }

    const meta = parseOrderMeta(currentOrder);
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const actorId = BigInt(Number(req.user?.id || 3));

    const orderStops = await prisma.trip_stops.findMany({
      where: { order_id: currentOrder.id },
      orderBy: { sequence: 'desc' }
    });
    const activeTripId = orderStops[0]?.trip_id || null;

    const isDeliveryContext = currentKey === 'DELIVERY_WAITING' || mode === 'DELIVERY_READY';
    let nextStatus = currentOrder.status;
    if (mode === 'CUSTOMS_CLEARED') {
      nextStatus = 'ACCEPTED';
    } else if (mode === 'DELIVERY_READY') {
      nextStatus = 'IN_TRANSIT';
    }

    const addedFees = [];
    const cleanNote = String(note || '').trim();

    await prisma.$transaction(async (tx) => {
      const updateData = {
        updated_at: nowDate
      };
      if (mode === 'CUSTOMS_CLEARED') {
        updateData.status = 'ACCEPTED';
        updateData.document_status = 'APPROVED';
        updateData.is_closed = false;
      } else if (mode === 'DELIVERY_READY') {
        updateData.status = 'IN_TRANSIT';
        updateData.is_closed = false;
      }

      const moved = await tx.orders.updateMany({
        where: { id: currentOrder.id, status: currentOrder.status },
        data: updateData
      });
      if (moved.count === 0) throw Object.assign(new Error(STATE_CHANGED), { code: STATE_CHANGED });

      if (pWaiting > 0) {
        const waitingLabel = isDeliveryContext
          ? 'Phí chờ xe sau 17:00 tại kho khách'
          : 'Phí chờ xe sau 17:00 (chờ thông quan)';
        const waitingReason = cleanNote
          ? `[${waitingLabel}] ${cleanNote}`
          : waitingLabel;
        await tx.extra_fees.create({
          data: {
            order_id: currentOrder.id,
            trip_id: activeTripId,
            fee_type: 'WAITING',
            amount: BigInt(pWaiting),
            reason: waitingReason.slice(0, 255),
            source: 'Dispatcher',
            status: 'Confirmed',
            recorded_by: actorId,
            confirmed_by: actorId,
            confirmed_time: nowDate
          }
        });
        addedFees.push({
          fee_type: 'WAITING',
          label: waitingLabel,
          amount: pWaiting,
          reason: waitingReason
        });
      }

      if (pAllowance > 0) {
        const allowanceLabel = isDeliveryContext
          ? 'Phụ cấp tài xế nghỉ gần kho khách'
          : 'Phụ cấp tài xế chờ thông quan';
        const allowanceReason = cleanNote
          ? `[${allowanceLabel}] ${cleanNote}`
          : allowanceLabel;
        await tx.extra_fees.create({
          data: {
            order_id: currentOrder.id,
            trip_id: activeTripId,
            fee_type: 'SURCHARGE',
            amount: BigInt(pAllowance),
            reason: allowanceReason.slice(0, 255),
            source: 'Dispatcher',
            status: 'Confirmed',
            recorded_by: actorId,
            confirmed_by: actorId,
            confirmed_time: nowDate
          }
        });
        addedFees.push({
          fee_type: 'SURCHARGE',
          label: allowanceLabel,
          amount: pAllowance,
          reason: allowanceReason
        });
      }

      const noteContent =
        mode === 'CUSTOMS_CLEARED'
          ? `[THÔNG QUAN HOÀN TẤT] Mở khóa cho tài xế bốc hàng tại điểm lấy. ${cleanNote}`
          : mode === 'DELIVERY_READY'
            ? `[KHÁCH SẴN SÀNG NHẬN HÀNG] Báo tài xế tiến hành dỡ hàng tại kho khách. ${cleanNote}`
            : `[GHI NHẬN PHỤ PHÍ CHỜ / PHỤ CẤP TÀI XẾ] ${cleanNote || 'Cập nhật phụ phí trong thời gian xe chờ.'}`;

      await tx.order_notes.create({
        data: {
          order_id: currentOrder.id,
          content: noteContent.slice(0, 480),
          created_by: actorId
        }
      });
    });

    if (mode === 'CUSTOMS_CLEARED' || mode === 'DELIVERY_READY') {
      await recordOrderStatusHistory(currentOrder.id, nextStatus, Number(actorId)).catch(() => {});
      await saveOrderMeta(
        Number(currentOrder.id),
        {
          resumed_at: nowIso,
          resume_mode: mode,
          ...(mode === 'DELIVERY_READY' ? { delivery_waiting_resolved_at: nowIso } : {})
        },
        Number(actorId)
      );

      // Gửi thông báo cho tài xế đang chờ trên chuyến
      try {
        const driverModel = require('../../models/driverModel');
        const activeStops = await prisma.trip_stops.findMany({
          where: { order_id: currentOrder.id, status: { not: 'Done' } },
          select: { trip_id: true }
        });
        const tripIds = [...new Set(activeStops.map((s) => s.trip_id).filter(Boolean))];
        if (tripIds.length > 0) {
          const tripDrivers = await prisma.trip_drivers.findMany({
            where: { trip_id: { in: tripIds }, released_time: null },
            include: { driver_profiles: true }
          });
          const driverMsg =
            mode === 'CUSTOMS_CLEARED'
              ? `[THÔNG QUAN HOÀN TẤT] Đơn ${currentOrder.order_code} đã hoàn tất thông quan. Bạn có thể bấm Bắt đầu bốc hàng để tiếp tục hành trình!`
              : `[KHÁCH SẴN SÀNG NHẬN HÀNG] Đơn ${currentOrder.order_code}: Khách đã sẵn sàng nhận hàng tại kho. Bạn hãy tiến hành Bắt đầu dỡ hàng và hoàn tất giao hàng!`;
          for (const td of tripDrivers) {
            const driverUserId = td.driver_profiles?.user_account_id;
            if (driverUserId) {
              await driverModel.createSystemNotification({
                userAccountId: Number(driverUserId),
                targetType: 'TRIP',
                targetId: Number(tripIds[0]),
                message: driverMsg
              });
            }
          }
        }
      } catch (notifErr) {
        console.warn('resumeOrderFromHoldOrWarehouse notify driver warning:', notifErr.message);
      }
    }

    // Gửi Gmail thông báo phụ phí cho khách hàng nếu có phát sinh
    let emailSent = false;
    const customerEmail = meta.customer_email || currentOrder.customers?.email || meta.accounting_email || null;
    if (addedFees.length > 0 && customerEmail) {
      try {
        const { sendExtraFeeNotificationEmail } = require('../../services/emailService');
        const totalConfirmed =
          (currentOrder.extra_fees || [])
            .filter((f) => String(f.status || '').toUpperCase() === 'CONFIRMED')
            .reduce((s, f) => s + Number(f.amount || 0), 0) +
          pWaiting +
          pAllowance;
        const emailNote =
          mode === 'CUSTOMS_CLEARED'
            ? 'Hồ sơ thông quan đã hoàn tất, xe tiếp tục bốc hàng và vận chuyển.'
            : mode === 'DELIVERY_READY'
              ? 'Khách hàng đã sẵn sàng nhận hàng tại kho, tài xế tiến hành dỡ hàng và hoàn tất giao hàng.'
              : 'Cập nhật phụ phí chờ xe ngoài giờ (sau 17:00) và phụ cấp tài xế phát sinh.';
        const mailRes = await sendExtraFeeNotificationEmail({
          customerEmail,
          customerName: currentOrder.customers?.company_name || currentOrder.receiver_name || 'Quý khách',
          orderCode: currentOrder.order_code,
          fees: addedFees,
          baseAgreedPrice: Number(currentOrder.agreed_price || 0),
          totalExtraFees: totalConfirmed,
          note: cleanNote ? `${emailNote} Ghi chú: ${cleanNote}` : emailNote
        });
        emailSent = Boolean(mailRes?.success);
      } catch (mailErr) {
        console.warn('resumeOrderFromHoldOrWarehouse email warning:', mailErr.message);
      }
    }

    const successMsg =
      mode === 'CUSTOMS_CLEARED'
        ? `Đã xác nhận thông quan hoàn tất — mở khóa tài xế bốc hàng cho đơn ${currentOrder.order_code}.`
        : mode === 'DELIVERY_READY'
          ? `Đã báo tài xế tiến hành dỡ hàng tại kho khách cho đơn ${currentOrder.order_code}.`
          : `Đã ghi nhận phụ phí chờ / phụ cấp tài xế cho đơn ${currentOrder.order_code}${emailSent ? ' và gửi Gmail cho khách hàng' : ''}.`;

    return res.json({
      success: true,
      message: successMsg,
      status: nextStatus,
      email_sent: emailSent,
      added_fees: addedFees
    });
  } catch (err) {
    if (err?.code === STATE_CHANGED) {
      return res.status(409).json({ message: 'Đơn hàng vừa được xử lý, vui lòng tải lại đơn hàng.' });
    }
    console.error('resumeOrderFromHoldOrWarehouse Exception:', err);
    return res.status(500).json({ message: 'Lỗi khi xử lý đơn hàng đang chờ', error: err.message });
  }
};

module.exports = {
  getWaitingFeeEstimate,
  putOrderOnCustomsHold,
  resumeOrderFromHoldOrWarehouse
};
