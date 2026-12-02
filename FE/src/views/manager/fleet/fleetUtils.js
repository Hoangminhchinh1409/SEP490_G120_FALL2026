import dayjs from 'dayjs';

// Số ngày cảnh báo trước khi giấy tờ hết hạn
export const WARN_DAYS = 30;
export const URGENT_DAYS = 15;

/**
 * Tính mức cảnh báo cho một ngày hết hạn (đăng kiểm, bảo hiểm, GPLX).
 * Trả về { level, days, label, tone } — level: MISSING | EXPIRED | URGENT | WARNING | OK
 */
export function getExpiryInfo(dateStr) {
  if (!dateStr) {
    return { level: 'MISSING', days: null, label: 'Chưa có ngày hết hạn', tone: 'slate' };
  }
  const d = dayjs(dateStr);
  if (!d.isValid()) {
    return { level: 'MISSING', days: null, label: 'Ngày không hợp lệ', tone: 'slate' };
  }
  const days = d.startOf('day').diff(dayjs().startOf('day'), 'day');
  if (days < 0) return { level: 'EXPIRED', days, label: `Quá hạn ${Math.abs(days)} ngày`, tone: 'red' };
  if (days === 0) return { level: 'URGENT', days, label: 'Hết hạn hôm nay', tone: 'red' };
  if (days <= URGENT_DAYS) return { level: 'URGENT', days, label: `Còn ${days} ngày`, tone: 'orange' };
  if (days <= WARN_DAYS) return { level: 'WARNING', days, label: `Còn ${days} ngày`, tone: 'amber' };
  return { level: 'OK', days, label: `Còn ${days} ngày`, tone: 'emerald' };
}

export const isAlertLevel = (level) => level === 'EXPIRED' || level === 'URGENT' || level === 'WARNING' || level === 'MISSING';

export const formatDate = (dateStr) => (dateStr ? dayjs(dateStr).format('DD/MM/YYYY') : '—');

export const normalizeStatus = (raw, fallback = 'ACTIVE') =>
  String(raw || fallback).trim().toUpperCase().replace(/\s+/g, '_');

export const TONE_CLASSES = {
  red: 'bg-red-50 text-red-700 ring-red-200',
  orange: 'bg-orange-50 text-orange-700 ring-orange-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  blue: 'bg-blue-50 text-blue-700 ring-blue-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
  slate: 'bg-slate-100 text-slate-600 ring-slate-200'
};

export const TONE_DOT = {
  red: 'bg-red-500',
  orange: 'bg-orange-500',
  amber: 'bg-amber-500',
  emerald: 'bg-emerald-500',
  blue: 'bg-blue-500',
  violet: 'bg-violet-500',
  slate: 'bg-slate-400'
};

export const TRUCK_STATUS = {
  AVAILABLE: { label: 'Sẵn sàng', tone: 'emerald', icon: 'check_circle' },
  ON_TRIP: { label: 'Đang chạy chuyến', tone: 'blue', icon: 'local_shipping' },
  MAINTENANCE: { label: 'Bảo dưỡng / Sửa chữa', tone: 'amber', icon: 'build' },
  INACTIVE: { label: 'Ngưng hoạt động', tone: 'slate', icon: 'block' }
};

export const DRIVER_STATUS = {
  ACTIVE: { label: 'Hoạt động', tone: 'emerald' },
  ON_TRIP: { label: 'Đang chạy chuyến', tone: 'blue' },
  RESTING: { label: 'Đang nghỉ', tone: 'violet' },
  INACTIVE: { label: 'Tạm dừng', tone: 'slate' }
};

export const getTruckStatusMeta = (status) =>
  TRUCK_STATUS[normalizeStatus(status, 'AVAILABLE')] || { label: status || 'Không rõ', tone: 'slate', icon: 'help' };

export const getDriverStatusMeta = (status) =>
  DRIVER_STATUS[normalizeStatus(status)] || { label: status || 'Không rõ', tone: 'slate' };

export const LICENSE_CLASS_LABEL = {
  B2: 'Xe tải dưới 3,5 tấn',
  C: 'Xe tải từ 3,5 tấn',
  FC: 'Đầu kéo, container'
};

// Hạng bằng nào lái được xe yêu cầu hạng nào (FC ⊇ C ⊇ B2)
const LICENSE_RANK = { B2: 1, C: 2, FC: 3 };
export const canDriveClass = (driverClass, requiredClass) =>
  (LICENSE_RANK[normalizeStatus(driverClass, '')] || 0) >= (LICENSE_RANK[normalizeStatus(requiredClass, '')] || 99);

export const truckPayload = (t) => {
  const v = t.payload_kg ?? t.allowed_payload;
  return v == null ? null : Number(v);
};

export const truckBox = (t) => {
  const l = t.box_length ?? t.box_length_cm;
  const w = t.box_width ?? t.box_width_cm;
  const h = t.box_height ?? t.box_height_cm;
  if (l == null || w == null || h == null) return null;
  const volume = (Number(l) * Number(w) * Number(h)) / 1_000_000;
  return { l: Number(l), w: Number(w), h: Number(h), volume };
};

export const fmtNumber = (n, digits = 0) =>
  Number(n).toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Liệt kê các thông tin còn thiếu trong hồ sơ xe */
export function getTruckMissingFields(t) {
  const missing = [];
  if (!t.model) missing.push('Dòng xe');
  if (truckPayload(t) == null) missing.push('Tải trọng');
  if (!truckBox(t)) missing.push('Kích thước thùng');
  if (!t.required_license_class) missing.push('Hạng bằng yêu cầu');
  if (!t.inspection_expiry) missing.push('Hạn đăng kiểm');
  if (!t.insurance_expiry) missing.push('Hạn bảo hiểm');
  if (!t.gps_device_id) missing.push('Thiết bị GPS');
  return missing;
}

/** Liệt kê các thông tin còn thiếu trong hồ sơ tài xế */
export function getDriverMissingFields(d) {
  const missing = [];
  if (!d.phone) missing.push('Số điện thoại');
  if (!d.license_number) missing.push('Số GPLX');
  if (!(d.license_class || d.license)) missing.push('Hạng GPLX');
  if (!(d.expiry || d.license_expiry)) missing.push('Hạn GPLX');
  return missing;
}

// ==========================================
// Bảo dưỡng định kỳ theo số km
// ==========================================
export const MAINTENANCE_STATUS = {
  OVERDUE: { label: 'Quá kỳ bảo dưỡng', short: 'Quá kỳ', tone: 'red' },
  DUE_SOON: { label: 'Sắp đến kỳ bảo dưỡng', short: 'Sắp đến kỳ', tone: 'orange' },
  OK: { label: 'Chưa đến kỳ', short: 'Chưa đến kỳ', tone: 'emerald' },
  NO_HISTORY: { label: 'Chưa ghi nhận lần bảo dưỡng nào', short: 'Chưa có lịch sử', tone: 'slate' },
  NO_ODOMETER: { label: 'Chưa nhập số km trên đồng hồ', short: 'Chưa có số km', tone: 'slate' }
};

export const getMaintenanceMeta = (t) =>
  MAINTENANCE_STATUS[t.maintenance_status] || MAINTENANCE_STATUS.NO_ODOMETER;

export const isMaintenanceDue = (t) => t.maintenance_status === 'OVERDUE' || t.maintenance_status === 'DUE_SOON';

/** Hiển thị số giờ nằm xưởng: "5 giờ", "2 ngày 3 giờ" */
export const formatDowntime = (hours) => {
  if (hours == null) return null;
  if (hours < 24) return `${hours} giờ`;
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  return h ? `${d} ngày ${h} giờ` : `${d} ngày`;
};
