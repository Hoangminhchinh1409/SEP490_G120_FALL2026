/**
 * Quy tắc gắn cờ đơn & mức tải điều phối — dùng chung cho màn hình Order Workload (UC-20)
 * và JOB-03 (BR-09, MSG32) để hai nơi luôn ra cùng một kết quả.
 *
 * Mốc thời gian "vào trạng thái" lấy từ order_status_history, KHÔNG dùng orders.updated_at:
 * updated_at bị đổi bởi mọi thao tác (điều chuyển ĐPV, JOB-03 bật/tắt cờ...) nên sẽ
 * reset đồng hồ và làm mất cờ của đơn chưa được xử lý.
 */

const HOUR_MS = 60 * 60 * 1000;

const DEFAULT_WAITING_HOURS = 4; // BR-09
const DEFAULT_DOC_DEADLINE_HOURS = 24; // MSG32
const IN_TRANSIT_LATE_HOURS = 24; // Bổ sung ngoài BR-09: chuyến chạy quá 24h

// Mức tải điều phối (A6 không quy định sức chứa — đặt tại đây để FE/BE dùng chung một nguồn)
const WORKLOAD_CAPACITY = 8;
const WORKLOAD_OVERLOAD_AT = 6;
const WORKLOAD_BUSY_AT = 4;

const WAITING_STATUSES = ['DRAFT', 'CONFIRMED', 'READY_FOR_PLANNING'];
const CLOSED_STATUSES = ['DELIVERED', 'COMPLETED', 'DELIVERED_EXCEPTION', 'CANCELLED', 'CLOSED'];
const ACTIVE_STATUSES = [
  'DRAFT',
  'CONFIRMED',
  'READY_FOR_PLANNING',
  'PLANNED',
  'ASSIGNED',
  'ACCEPTED',
  'PICKED_UP',
  'IN_TRANSIT',
  'HANDED_OVER_VENDOR'
];

const FLAG_TYPES = {
  WAITING_TOO_LONG: 'WAITING_TOO_LONG',
  OVERDUE_DOCS: 'OVERDUE_DOCS',
  LATE_RISK: 'LATE_RISK',
  // Chỉ màn hình Workload: ĐPV phụ trách không còn ACTIVE nên đơn không có người xử lý
  DISPATCHER_INACTIVE: 'DISPATCHER_INACTIVE'
};

const normalizeStatus = (status) =>
  String(status || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

const toDate = (value) => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

// Giá trị system_settings có thể là số, chuỗi hoặc JSON { value } / { days }
const parseSettingNumber = (raw, fallback) => {
  if (raw === null || raw === undefined) return fallback;
  const val = typeof raw === 'object' ? raw.value ?? raw.days ?? raw.hours : raw;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/**
 * Lần gần nhất đơn chuyển vào `status` theo lịch sử (history có thể chưa sắp xếp).
 */
const latestHistoryAt = (history, status) => {
  if (!Array.isArray(history) || history.length === 0) return null;
  let latest = null;
  for (const h of history) {
    if (normalizeStatus(h.status) !== status) continue;
    const at = toDate(h.changed_at);
    if (at && (!latest || at > latest)) latest = at;
  }
  return latest;
};

/**
 * Thời điểm đơn vào trạng thái hiện tại.
 * Ưu tiên lịch sử; thiếu lịch sử thì dùng trường riêng của trạng thái, sau cùng là created_at.
 * Chỉ các trạng thái ngoài nhóm chờ mới được rơi về updated_at (không ảnh hưởng cờ chờ / chứng từ).
 */
const getStatusEnteredAt = (order, statusUpper = normalizeStatus(order?.status)) => {
  const fromHistory = latestHistoryAt(order?.order_status_history, statusUpper);
  if (fromHistory) return fromHistory;
  if (statusUpper === 'READY_FOR_PLANNING') {
    return toDate(order?.ready_for_planning_at) || toDate(order?.created_at);
  }
  if (WAITING_STATUSES.includes(statusUpper)) {
    return toDate(order?.created_at);
  }
  return toDate(order?.updated_at) || toDate(order?.created_at);
};

const formatHours = (h) => (Number.isInteger(h) ? `${h}h` : `${Math.round(h * 10) / 10}h`);

/**
 * Đánh giá cờ của một đơn.
 * @param {object} order — cần: status, is_closed, document_status, created_at, ready_for_planning_at,
 *   updated_at, waiting_too_long, late_risk, order_status_history[] (tùy chọn)
 * @param {object} opts — { now, waitingHours, docDeadlineHours, hasTrip }
 */
const evaluateOrderFlags = (order, opts = {}) => {
  const now = opts.now || new Date();
  const waitingHours = opts.waitingHours || DEFAULT_WAITING_HOURS;
  const docDeadlineHours = opts.docDeadlineHours || DEFAULT_DOC_DEADLINE_HOURS;
  const hasTrip = Boolean(opts.hasTrip);

  const statusUpper = normalizeStatus(order?.status);
  const isClosed = Boolean(order?.is_closed) || CLOSED_STATUSES.includes(statusUpper);
  const statusEnteredAt = getStatusEnteredAt(order, statusUpper) || now;
  const ageHours = Math.max(0, (now - statusEnteredAt) / HOUR_MS);

  const flagTypes = [];
  const reasons = [];
  let thresholdHours = null;

  if (!isClosed) {
    const isWaitingStatus = WAITING_STATUSES.includes(statusUpper);
    const waitingApplies = isWaitingStatus && !(statusUpper === 'READY_FOR_PLANNING' && hasTrip);
    if (waitingApplies) {
      thresholdHours = waitingHours;
      if (ageHours > waitingHours) {
        flagTypes.push(FLAG_TYPES.WAITING_TOO_LONG);
        const label = {
          DRAFT: 'Bản nháp',
          CONFIRMED: 'Đã xác nhận',
          READY_FOR_PLANNING: 'Chờ xếp xe'
        }[statusUpper];
        reasons.push(`${label} quá ${formatHours(waitingHours)}`);
      }
    }

    if (statusUpper === 'CONFIRMED' && normalizeStatus(order?.document_status) !== 'APPROVED') {
      const confirmedAt = latestHistoryAt(order?.order_status_history, 'CONFIRMED') || toDate(order?.created_at) || now;
      const docAgeHours = (now - confirmedAt) / HOUR_MS;
      if (docAgeHours > docDeadlineHours) {
        flagTypes.push(FLAG_TYPES.OVERDUE_DOCS);
        reasons.push(`Quá hạn chứng từ ${formatHours(docDeadlineHours)}`);
      }
    }

    if (statusUpper === 'IN_TRANSIT') {
      thresholdHours = IN_TRANSIT_LATE_HOURS;
      if (ageHours > IN_TRANSIT_LATE_HOURS || order?.late_risk) {
        flagTypes.push(FLAG_TYPES.LATE_RISK);
        reasons.push('Nguy cơ trễ chuyến');
      }
    }
  }

  return {
    statusUpper,
    isClosed,
    isActive: !isClosed && ACTIVE_STATUSES.includes(statusUpper),
    statusEnteredAt,
    ageHours,
    thresholdHours,
    flagTypes,
    isFlagged: flagTypes.length > 0,
    flagReason: reasons.join(' · '),
    // Cờ chờ (waiting_too_long) do JOB-03 lưu: chờ quá lâu hoặc quá hạn chứng từ
    shouldSetWaitingFlag:
      flagTypes.includes(FLAG_TYPES.WAITING_TOO_LONG) || flagTypes.includes(FLAG_TYPES.OVERDUE_DOCS)
  };
};

/**
 * Mức tải của một điều phối viên — nguồn duy nhất cho badge trên FE.
 */
const evaluateDispatcherLoad = (activeCount) => {
  const active = Number(activeCount) || 0;
  const loadPercent = Math.min(100, Math.round((active / WORKLOAD_CAPACITY) * 100));
  let level = 'AVAILABLE';
  let label = 'Còn nhận được';
  if (active >= WORKLOAD_OVERLOAD_AT) {
    level = 'OVERLOADED';
    label = 'Quá tải';
  } else if (active >= WORKLOAD_BUSY_AT) {
    level = 'BUSY';
    label = 'Khá bận';
  }
  return { loadPercent, level, label, capacity: WORKLOAD_CAPACITY };
};

module.exports = {
  DEFAULT_WAITING_HOURS,
  DEFAULT_DOC_DEADLINE_HOURS,
  IN_TRANSIT_LATE_HOURS,
  WORKLOAD_CAPACITY,
  WORKLOAD_OVERLOAD_AT,
  WORKLOAD_BUSY_AT,
  WAITING_STATUSES,
  CLOSED_STATUSES,
  ACTIVE_STATUSES,
  FLAG_TYPES,
  normalizeStatus,
  parseSettingNumber,
  getStatusEnteredAt,
  evaluateOrderFlags,
  evaluateDispatcherLoad
};
