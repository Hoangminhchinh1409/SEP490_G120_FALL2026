/**
 * Nguồn DUY NHẤT để chuẩn hoá loại sự cố & xác định "sự cố lớn" (cần Quản lý duyệt bồi thường).
 *
 * Dùng chung cho:
 *  - Luồng Điều phối viên (incidentService: quyền escalate)
 *  - Tab Sự cố của Quản lý (incidentQueryController.getIncidents)
 *  - Biểu đồ "Sự cố lớn theo loại" trên Dashboard (managerKpiService)
 *
 * DB đang chứa nhiều cách viết cho cùng một loại (app tài xế ghi "Cargo Damage", "Traffic Accident",
 * "Cargo Theft/Loss"; dữ liệu cũ ghi "Cargo Damaged", "ACCIDENT"...). Mọi so sánh phải đi qua
 * normalizeIncidentTypeKey() thay vì so chuỗi thô.
 */

// "Cargo Theft/Loss" -> "CARGO_THEFT_LOSS", "Traffic Accident" -> "TRAFFIC_ACCIDENT"
const normalizeIncidentTypeKey = (rawType) =>
  String(rawType || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

// Nhóm sự cố lớn (khớp với bộ lọc "Loại sự cố" trên tab Sự cố của Quản lý)
const MAJOR_INCIDENT_GROUPS = {
  DAMAGED_LOST_CARGO: {
    label: 'Hàng hư hỏng / mất',
    color: '#EF4444',
    keys: ['DAMAGED_LOST_CARGO', 'DAMAGED_CARGO', 'CARGO_DAMAGE', 'CARGO_DAMAGED', 'CARGO_LOST', 'CARGO_THEFT_LOSS']
  },
  TRAFFIC_ACCIDENT: {
    label: 'Tai nạn giao thông',
    color: '#F59E0B',
    keys: ['TRAFFIC_ACCIDENT', 'ACCIDENT']
  },
  CARGO_HELD: {
    label: 'Hàng / xe bị giữ',
    color: '#6366F1',
    keys: ['CARGO_HELD', 'HELD_BY_AUTHORITIES', 'SEIZED_BY_AUTHORITY']
  },
  // Giao trễ làm khách phát sinh thiệt hại (lỡ chuyến bay, phí lưu kho/lưu container, bị phạt hợp đồng)
  DELIVERY_DELAY: {
    label: 'Giao trễ gây thiệt hại',
    color: '#0EA5E9',
    keys: ['DELIVERY_DELAY_DAMAGE', 'DELIVERY_DELAY', 'LATE_DELIVERY']
  },
  // Giao sai địa chỉ / sai người nhận / nhầm hàng giữa các điểm dừng
  WRONG_DELIVERY: {
    label: 'Giao nhầm / giao sai',
    color: '#A855F7',
    keys: ['WRONG_DELIVERY', 'MISDELIVERY', 'MIS_DELIVERY']
  }
};

/** Trả về mã nhóm sự cố lớn theo LOẠI (DAMAGED_LOST_CARGO | TRAFFIC_ACCIDENT | ...) hoặc null. */
const getMajorIncidentGroup = (rawType) => {
  const key = normalizeIncidentTypeKey(rawType);
  for (const [group, def] of Object.entries(MAJOR_INCIDENT_GROUPS)) {
    if (def.keys.includes(key)) return group;
  }
  return null;
};

/** Loại sự cố thuộc diện bồi thường (được escalate lên Quản lý). */
const isCompensationEligibleType = (rawType) => getMajorIncidentGroup(rawType) !== null;

/**
 * Nhóm sự cố lớn theo CẢ loại lẫn hậu quả:
 * loại khác (vd. hỏng xe, thời tiết) nhưng hàng của khách bị ảnh hưởng (cargo_affected = true)
 * — vd. xe lạnh hỏng máy làm hàng đông lạnh hỏng — vẫn thuộc diện bồi thường, xếp vào nhóm hàng hư hỏng/mất.
 */
const getIncidentCompensationGroup = (incident) => {
  if (!incident) return null;
  const byType = getMajorIncidentGroup(incident.type);
  if (byType) return byType;
  return incident.cargo_affected === true ? 'DAMAGED_LOST_CARGO' : null;
};

/** Sự cố (loại + hậu quả) có được chuyển lên Quản lý duyệt bồi thường không. */
const isCompensationEligibleIncident = (incident) => getIncidentCompensationGroup(incident) !== null;

// Trạng thái cho thấy sự cố đã được chuyển lên / đang được Quản lý xử lý
const MANAGER_HANDLED_STATUSES = ['ESCALATED', 'APPROVED', 'PAID', 'RESOLVED', 'DONE', 'CLOSED', 'REJECTED', 'IN_PROGRESS'];

/**
 * Sự cố có thuộc danh sách "Sự cố lớn" của Quản lý không.
 * @param {object} incident  cần các trường: type, cargo_affected, status, escalated_time, resolved_by
 * @param {number} claimsCount  số compensation_claims của sự cố
 */
const isManagerMajorIncident = (incident, claimsCount = 0) => {
  if (!isCompensationEligibleIncident(incident)) return false;
  const status = String(incident.status || '').toUpperCase();
  return (
    MANAGER_HANDLED_STATUSES.includes(status) ||
    Boolean(incident.escalated_time) ||
    incident.resolved_by != null ||
    Number(claimsCount) > 0
  );
};

/** Điều kiện Prisma (phần trạng thái) — phần loại/hậu quả lọc bằng getIncidentCompensationGroup sau khi tải. */
const MANAGER_HANDLED_PRISMA_WHERE = {
  OR: [
    { status: { in: MANAGER_HANDLED_STATUSES.flatMap((s) => [s, s.charAt(0) + s.slice(1).toLowerCase()]) } },
    { escalated_time: { not: null } },
    { resolved_by: { not: null } },
    { compensation_claims: { some: {} } }
  ]
};

module.exports = {
  normalizeIncidentTypeKey,
  MAJOR_INCIDENT_GROUPS,
  getMajorIncidentGroup,
  isCompensationEligibleType,
  getIncidentCompensationGroup,
  isCompensationEligibleIncident,
  isManagerMajorIncident,
  MANAGER_HANDLED_STATUSES,
  MANAGER_HANDLED_PRISMA_WHERE
};
