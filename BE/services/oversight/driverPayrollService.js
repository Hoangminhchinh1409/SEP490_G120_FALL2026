const prisma = require('../../config/prisma');
const { parsePeriodRange } = require('./managerKpiService');
const { parseVndAmount } = require('../../utils/moneyParser');

/**
 * Bảng lương tài xế (NHÁP — thử nghiệm, chốt 02/12, xem SRS_PLAN G49).
 *
 * Lương = Tiền km: chuyến hoàn thành × km kế hoạch VietMap (phần tài xế chạy) × đơn giá/km (mặc định 3.000 đ)
 *       + Chuyến huỷ sau khi tài xế đã bắt đầu chạy × mức cố định (mặc định 500.000 đ)
 *       + Phụ cấp đêm × Đêm qua đêm
 * Lái phụ nhận % (tiền km và tiền chuyến huỷ). Thay tài xế giữa chuyến: km theo chặng đã chạy.
 * Đã bỏ: lương ngày, khoán chuyến ngắn theo chuyến (chốt 02/12), thưởng đúng giờ (SRS_PLAN G47).
 * Số liệu đầu vào lấy từ bảng công chuyến (driverPerformanceService). Hệ thống không chi trả,
 * không tính thuế / BHXH; khoản trừ vi phạm do Manager điều chỉnh tay (chưa lưu ở bản thử nghiệm).
 */

const POLICY_KEY = 'driver_payroll_policy';
const MAX_MONEY = 50000000;

const DEFAULT_POLICY = Object.freeze({
  rate_per_km: 3000,
  cancelled_trip_flat: 500000,
  // Lái phụ là tài xế thứ hai có bằng, thay ca lái trên chuyến dài → 70% so với lái chính (chốt 02/12)
  secondary_share_percent: 70,
  overnight_allowance: 100000
});
// Tên trường cũ đã lưu trong system_settings → tên mới
const LEGACY_KEYS = { rate_per_km: 'long_trip_rate_per_km' };

// [min, max, nhãn] cho từng trường chính sách
const POLICY_RULES = {
  rate_per_km: [0, 1000000, 'Đơn giá mỗi km'],
  cancelled_trip_flat: [0, MAX_MONEY, 'Tiền chuyến bị huỷ sau khi đã chạy'],
  secondary_share_percent: [0, 100, 'Tỷ lệ lái phụ (%)'],
  overnight_allowance: [0, MAX_MONEY, 'Phụ cấp đêm']
};

const makeError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

/** Kiểm tra và chuẩn hoá chính sách: mọi trường là số nguyên trong khoảng cho phép. */
function validatePolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw makeError('Chính sách lương không hợp lệ.');
  }
  const policy = {};
  Object.entries(POLICY_RULES).forEach(([key, [min, max, label]]) => {
    // Chỉ nhận số / chuỗi số: Number(true) = 1 và Number("  ") = 0 không được coi là đơn giá
    const num = parseVndAmount(input[key]);
    if (num === null || !Number.isInteger(num) || num < min || num > max) {
      throw makeError(`${label} phải là số nguyên từ ${min.toLocaleString('vi-VN')} đến ${max.toLocaleString('vi-VN')}.`);
    }
    policy[key] = num;
  });
  return policy;
}

/** Đọc chính sách đã lưu; thiếu / hỏng thì dùng mặc định (từng trường). */
async function getPolicy() {
  const row = await prisma.system_settings
    .findFirst({ where: { key: POLICY_KEY }, select: { value: true, updated_time: true, updated_by: true } })
    .catch(() => null);
  let stored = row?.value;
  if (typeof stored === 'string') {
    try {
      stored = JSON.parse(stored);
    } catch {
      stored = null;
    }
  }
  const merged = { ...DEFAULT_POLICY };
  if (stored && typeof stored === 'object') {
    Object.entries(POLICY_RULES).forEach(([key, [min, max]]) => {
      const raw = stored[key] ?? (LEGACY_KEYS[key] ? stored[LEGACY_KEYS[key]] : undefined);
      const num = Number(raw);
      if (raw !== undefined && raw !== null && Number.isInteger(num) && num >= min && num <= max) merged[key] = num;
    });
  }
  return {
    policy: merged,
    is_default: !row,
    updated_time: row?.updated_time ? new Date(row.updated_time).toISOString() : null
  };
}

async function savePolicy(input, actor = {}) {
  const policy = validatePolicy(input);
  const before = await getPolicy();
  const now = new Date();
  const actorId = actor.id !== undefined && actor.id !== null ? BigInt(actor.id) : null;
  await prisma.system_settings.upsert({
    where: { key: POLICY_KEY },
    create: { key: POLICY_KEY, value: policy, updated_by: actorId, updated_time: now },
    update: { value: policy, updated_by: actorId, updated_time: now }
  });
  // Activity log chỉ ghi thêm
  await prisma.activity_logs
    .create({
      data: {
        actor_id: actorId,
        actor_type: String(actor.role || 'MANAGER').toUpperCase().slice(0, 10),
        action: 'UPDATE_DRIVER_PAYROLL_POLICY',
        target_type: 'SYSTEM_SETTING',
        target_id: BigInt(0),
        changes: { before: before.policy, after: policy },
        reason: 'Cập nhật chính sách lương tài xế (bảng lương nháp)',
        created_time: now
      }
    })
    .catch((err) => console.warn('[driverPayrollService] activity log failed:', err?.message));
  return { policy, is_default: false, updated_time: now.toISOString() };
}

const roleFactorOf = (trip, policy) => (trip.role === 'SECONDARY' ? policy.secondary_share_percent / 100 : 1);

/** Tiền của 1 chuyến hoàn thành cho 1 tài xế: km (phần tài xế chạy) × đơn giá/km × tỷ lệ vai trò. */
function computeTripPay(trip, policy) {
  // Số km lỗi (âm) không được tạo ra tiền âm
  const planned = Math.max(0, Number(trip.planned_distance_km) || 0);
  const km = Math.max(0, Number(trip.km) || 0);
  const roleFactor = roleFactorOf(trip, policy);
  return {
    kind: 'COMPLETED',
    share: planned > 0 ? Math.round(Math.min(1, km / planned) * 1000) / 1000 : 1,
    role_factor: roleFactor,
    missing_km: !(planned > 0),
    pay: Math.round(km * policy.rate_per_km * roleFactor)
  };
}

/** Tiền của 1 chuyến bị huỷ sau khi tài xế đã bắt đầu chạy: mức cố định × tỷ lệ vai trò. */
function computeCancelledTripPay(trip, policy) {
  const roleFactor = roleFactorOf(trip, policy);
  return {
    kind: 'CANCELLED',
    share: 1,
    role_factor: roleFactor,
    missing_km: false,
    pay: Math.round(policy.cancelled_trip_flat * roleFactor)
  };
}

/** Phần tính thuần: bảng công (output của getDriverPerformance) + chính sách → bảng lương nháp. */
function computePayroll(performance, policy) {
  // Chỉ tài xế có chuyến được trả tiền trong kỳ
  const drivers = (performance?.drivers || []).filter((d) =>
    d.has_activity && (d.trips || []).some((t) => t.counted || t.cancelled_after_start));
  const lines = drivers.map((d) => {
    const tripLines = (d.trips || [])
      .filter((t) => t.counted || t.cancelled_after_start)
      .map((t) => ({
        id: t.id,
        code: t.code,
        route: t.route,
        completed_at: t.completed_at,
        planned_start: t.planned_start,
        role: t.role,
        planned_distance_km: t.planned_distance_km,
        km: t.km,
        ...(t.counted ? computeTripPay(t, policy) : computeCancelledTripPay(t, policy))
      }));
    const completedLines = tripLines.filter((t) => t.kind === 'COMPLETED');
    const cancelledLines = tripLines.filter((t) => t.kind === 'CANCELLED');
    const kmPay = completedLines.reduce((acc, t) => acc + t.pay, 0);
    const cancelledPay = cancelledLines.reduce((acc, t) => acc + t.pay, 0);
    const overnightPay = (d.overnight_count || 0) * policy.overnight_allowance;
    return {
      driver_id: d.id,
      name: d.name,
      phone: d.phone,
      license_number: d.license_number,
      license_class: d.license_class,
      overnight_count: d.overnight_count || 0,
      completed_trips: completedLines.length,
      completed_as_secondary: d.completed_as_secondary || 0,
      partial_trips: d.partial_trips || 0,
      total_distance_km: d.total_distance_km || 0,
      cancelled_trips: cancelledLines.length,
      // Thông tin để Manager cân nhắc điều chỉnh tay (không tự trừ tiền)
      incidents_company_fault: d.incidents_company_fault || 0,
      claims_approved: d.claims_approved || 0,
      continuous_driving_alerts: d.continuous_driving_alerts || 0,
      span_anomaly_trips: d.span_anomaly_trips || 0,
      trips_without_actions: d.trips_without_actions || 0,
      missing_km_trips: completedLines.filter((t) => t.missing_km).length,
      km_pay: kmPay,
      cancelled_pay: cancelledPay,
      overnight_pay: overnightPay,
      gross_pay: kmPay + cancelledPay + overnightPay,
      trips: tripLines
    };
  });
  lines.sort((a, b) => b.gross_pay - a.gross_pay || String(a.name).localeCompare(String(b.name), 'vi'));
  const sum = (key) => lines.reduce((acc, l) => acc + (l[key] || 0), 0);
  return {
    drivers: lines,
    summary: {
      driver_count: lines.length,
      km_pay: sum('km_pay'),
      cancelled_pay: sum('cancelled_pay'),
      cancelled_trips: sum('cancelled_trips'),
      total_distance_km: Math.round(sum('total_distance_km') * 10) / 10,
      overnight_pay: sum('overnight_pay'),
      gross_pay: sum('gross_pay'),
      drivers_need_review: lines.filter((l) =>
        l.span_anomaly_trips > 0 || l.trips_without_actions > 0 || l.missing_km_trips > 0 ||
        l.incidents_company_fault > 0 || l.claims_approved > 0).length
    }
  };
}

/**
 * Bảng lương nháp theo tháng.
 * @param {string} periodStr  "YYYY-MM"
 * @param {Function} getPerformance  (period) => bảng công (truyền vào để dùng bản có cache)
 */
async function getPayroll(periodStr, getPerformance) {
  const range = parsePeriodRange(periodStr);
  if (!range || !range.month) {
    throw makeError('Bảng lương tính theo tháng: chọn kỳ dạng tháng (VD 2026-11).');
  }
  const [performance, policyInfo] = await Promise.all([getPerformance(periodStr), getPolicy()]);
  return {
    period: `${range.year}-${String(range.month).padStart(2, '0')}`,
    status: 'DRAFT',
    policy: policyInfo.policy,
    policy_is_default: policyInfo.is_default,
    policy_updated_time: policyInfo.updated_time,
    ...computePayroll(performance, policyInfo.policy)
  };
}

module.exports = {
  DEFAULT_POLICY,
  POLICY_KEY,
  validatePolicy,
  getPolicy,
  savePolicy,
  computeTripPay,
  computeCancelledTripPay,
  computePayroll,
  getPayroll
};
