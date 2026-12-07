import { getExpiryInfo, isAlertLevel, normalizeStatus, fmtNumber } from './fleetUtils.js';

/** Số liệu tổng quan đội xe: trạng thái, giấy tờ, bảo dưỡng */
export function summarizeTrucks(trucks = []) {
  const s = {
    total: trucks.length,
    byStatus: { AVAILABLE: 0, ON_TRIP: 0, MAINTENANCE: 0, INACTIVE: 0 },
    docAlert: 0,
    docExpired: 0,
    maintDue: 0,
    maintOverdue: 0
  };
  trucks.forEach((t) => {
    const status = normalizeStatus(t.status, 'AVAILABLE');
    if (s.byStatus[status] !== undefined) s.byStatus[status] += 1;
    const a = getExpiryInfo(t.inspection_expiry).level;
    const b = getExpiryInfo(t.insurance_expiry).level;
    if (isAlertLevel(a) || isAlertLevel(b)) s.docAlert += 1;
    if (a === 'EXPIRED' || b === 'EXPIRED') s.docExpired += 1;
    if (t.maintenance_status === 'OVERDUE' || t.maintenance_status === 'DUE_SOON') s.maintDue += 1;
    if (t.maintenance_status === 'OVERDUE') s.maintOverdue += 1;
  });
  return s;
}

/** Số liệu tổng quan tài xế: trạng thái và giấy phép lái xe */
export function summarizeDrivers(drivers = []) {
  const s = {
    total: drivers.length,
    byStatus: { ACTIVE: 0, ON_TRIP: 0, RESTING: 0, INACTIVE: 0 },
    licenseAlert: 0,
    licenseExpired: 0
  };
  drivers.forEach((d) => {
    const status = normalizeStatus(d.status);
    if (s.byStatus[status] !== undefined) s.byStatus[status] += 1;
    const level = getExpiryInfo(d.expiry || d.license_expiry).level;
    if (isAlertLevel(level)) s.licenseAlert += 1;
    if (level === 'EXPIRED') s.licenseExpired += 1;
  });
  return s;
}

const DOC_RANK = { EXPIRED: { rank: 0, tone: 'red' }, URGENT: { rank: 2, tone: 'orange' }, WARNING: { rank: 3, tone: 'amber' } };
const lowerFirst = (str) => str.charAt(0).toLowerCase() + str.slice(1);

function docIssue(label, date) {
  const info = getExpiryInfo(date);
  const meta = DOC_RANK[info.level];
  if (!meta) return null;
  // Hết hạn ngay hôm nay giữ màu đỏ như getExpiryInfo
  const tone = info.days === 0 ? info.tone : meta.tone;
  return { ...meta, tone, action: 'EDIT', sort: info.days, message: `${label} ${lowerFirst(info.label)}` };
}

function maintenanceIssue(t) {
  const km = Number(t.km_until_maintenance);
  if (t.maintenance_status === 'OVERDUE') {
    return {
      rank: 1,
      tone: 'red',
      action: 'MAINTENANCE',
      sort: Number.isFinite(km) ? km : 0,
      message: Number.isFinite(km) ? `Quá kỳ bảo dưỡng ${fmtNumber(Math.abs(km))} km` : 'Quá kỳ bảo dưỡng'
    };
  }
  if (t.maintenance_status === 'DUE_SOON') {
    return {
      rank: 3,
      tone: 'amber',
      action: 'MAINTENANCE',
      sort: Number.isFinite(km) ? km : 0,
      message: Number.isFinite(km) ? `Còn ${fmtNumber(km)} km đến kỳ bảo dưỡng` : 'Sắp đến kỳ bảo dưỡng'
    };
  }
  return null;
}

const worst = (issues) =>
  issues.filter(Boolean).sort((a, b) => a.rank - b.rank || a.sort - b.sort)[0] || null;

/**
 * Danh sách việc cần xử lý ngay: mỗi xe / tài xế tối đa một dòng (vấn đề nặng nhất).
 * Thứ tự: quá hạn giấy tờ → quá kỳ bảo dưỡng → giấy tờ còn ≤ 15 ngày → giấy tờ còn ≤ 30 ngày / sắp đến kỳ bảo dưỡng.
 * Giấy tờ chưa có ngày hết hạn không đưa vào đây (vẫn được đếm ở thẻ cảnh báo).
 */
export function buildAttentionItems(trucks = [], drivers = [], limit = 5) {
  const all = [];
  trucks.forEach((t) => {
    const issue = worst([
      docIssue('Đăng kiểm', t.inspection_expiry),
      docIssue('Bảo hiểm', t.insurance_expiry),
      maintenanceIssue(t)
    ]);
    if (issue) all.push({ key: `TRUCK-${t.id}`, kind: 'TRUCK', title: t.plate_number || 'Xe', record: t, ...issue });
  });
  drivers.forEach((d) => {
    const issue = docIssue('GPLX', d.expiry || d.license_expiry);
    if (issue) all.push({ key: `DRIVER-${d.id}`, kind: 'DRIVER', title: d.full_name || d.name || 'Tài xế', record: d, ...issue });
  });
  all.sort((a, b) => a.rank - b.rank || a.sort - b.sort || String(a.title).localeCompare(String(b.title), 'vi'));
  const items = all.slice(0, limit).map((item) => {
    const rest = { ...item };
    delete rest.sort;
    return rest;
  });
  // "Xem tất cả" mở danh sách chứa dòng đầu tiên bị ẩn (vượt quá giới hạn)
  const firstHidden = all[limit];
  let overflowTarget = null;
  if (firstHidden) {
    if (firstHidden.kind === 'DRIVER') overflowTarget = { kind: 'DRIVERS', filter: 'LICENSE_ALERT' };
    else overflowTarget = { kind: 'TRUCKS', filter: firstHidden.action === 'MAINTENANCE' ? 'MAINT_DUE' : 'DOC_ALERT' };
  }
  return { items, total: all.length, overflowTarget };
}
