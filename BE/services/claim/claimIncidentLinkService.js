/**
 * Liên kết Sự cố (incidents) ↔ Yêu cầu bồi thường (compensation_claims).
 *
 * Màn "Sự cố lớn" của Manager thao tác theo incident_id, còn quy tắc nghiệp vụ bồi thường (BF-04)
 * nằm trong claimWorkflowService theo claim_id. Module này tìm ĐÚNG claim / ĐÚNG đơn hàng của một
 * sự cố để controller sự cố gọi lại claimWorkflowService, thay vì tự cài một bộ quy tắc thứ hai.
 */
const prisma = require('../../config/prisma');
const { createHttpError } = require('./claimHelper');

const OPEN_CLAIM_STATUSES = ['PENDING', 'NEED_INFO'];

const claimCode = (id) => `CLM-${String(id).padStart(4, '0')}`;

/**
 * Xác định đơn hàng bị ảnh hưởng bởi sự cố.
 * 1. Sự cố gắn với điểm dừng (trip_stop_id) → đơn của điểm dừng đó.
 * 2. Chuyến chỉ chở đúng 1 đơn → đơn đó.
 * 3. Chuyến gom nhiều đơn mà sự cố không gắn điểm dừng → không tự đoán (tránh gửi nhầm khách).
 * Trả về { orderId, reason } — orderId = null kèm reason khi không xác định được.
 */
const resolveIncidentOrderId = async (incident, db = prisma) => {
  if (incident?.trip_stop_id) {
    const stop = await db.trip_stops.findUnique({
      where: { id: BigInt(incident.trip_stop_id) },
      select: { order_id: true }
    });
    if (stop?.order_id) return { orderId: stop.order_id, reason: null };
  }

  if (!incident?.trip_id) {
    return { orderId: null, reason: 'Sự cố không gắn với chuyến xe nào.' };
  }

  const stops = await db.trip_stops.findMany({
    where: { trip_id: BigInt(incident.trip_id), order_id: { not: null } },
    select: { order_id: true }
  });
  const distinctOrderIds = [...new Set(stops.map((s) => String(s.order_id)))];

  if (distinctOrderIds.length === 1) {
    return { orderId: BigInt(distinctOrderIds[0]), reason: null };
  }
  if (distinctOrderIds.length === 0) {
    return { orderId: null, reason: 'Chuyến xe của sự cố chưa gắn đơn hàng nào.' };
  }
  return {
    orderId: null,
    reason: `Chuyến xe gom ${distinctOrderIds.length} đơn hàng và sự cố chưa gắn điểm dừng cụ thể, không xác định được đơn bị ảnh hưởng.`
  };
};

/**
 * Lấy claim đang chờ xét duyệt (PENDING / NEED_INFO) của sự cố; nếu sự cố chưa có claim nào thì tạo mới
 * (PENDING) cho đúng đơn hàng bị ảnh hưởng.
 * - Nhiều claim đang chờ (chuyến gom nhiều đơn) → 409: phải xét từng claim ở màn Phê duyệt bồi thường.
 * - Đã có claim nhưng không còn claim nào đang chờ → 400: đã ra quyết định trước đó.
 */
const getOrCreateOpenIncidentClaim = async (incidentId, { requestedAmount = 0, actorId = null, reason = '' } = {}) => {
  const incident = await prisma.incidents.findUnique({
    where: { id: BigInt(incidentId) },
    select: {
      id: true,
      trip_id: true,
      trip_stop_id: true,
      description: true,
      compensation_claims: { select: { id: true, status: true }, orderBy: { id: 'desc' } }
    }
  });
  if (!incident) {
    throw createHttpError('Không tìm thấy thông tin sự cố.', 404);
  }

  const claims = incident.compensation_claims || [];
  const openClaims = claims.filter((c) => OPEN_CLAIM_STATUSES.includes(String(c.status || '').toUpperCase()));

  if (openClaims.length > 1) {
    throw createHttpError(
      `Sự cố có ${openClaims.length} yêu cầu bồi thường đang chờ (${openClaims.map((c) => claimCode(c.id)).join(', ')}). ` +
        'Vui lòng xét duyệt từng yêu cầu tại màn Phê duyệt bồi thường.',
      409
    );
  }
  if (openClaims.length === 1) {
    return { claimId: Number(openClaims[0].id), created: false };
  }
  if (claims.length > 0) {
    throw createHttpError('Sự cố này đã được ra quyết định bồi thường trước đó, không thể xét duyệt lại.', 400);
  }

  const { orderId, reason: orderReason } = await resolveIncidentOrderId(incident);
  if (!orderId) {
    throw createHttpError(
      `${orderReason} Vui lòng nhờ Điều phối viên tạo yêu cầu bồi thường cho đúng đơn hàng trước khi xét duyệt.`,
      400
    );
  }

  const amount = Number(requestedAmount);
  const created = await prisma.compensation_claims.create({
    data: {
      incident_id: incident.id,
      order_id: BigInt(orderId),
      source: 'INCIDENT',
      amount: BigInt(Number.isFinite(amount) && amount > 0 ? Math.round(amount) : 0),
      reason:
        reason ||
        `Bồi thường phát sinh từ sự cố INC-${String(incident.id).padStart(3, '0')}: ${incident.description || 'Lỗi vận hành'}`,
      status: 'PENDING',
      created_by: actorId ? BigInt(actorId) : null
    },
    select: { id: true }
  });
  return { claimId: Number(created.id), created: true };
};

/**
 * Claim đã duyệt (APPROVED) của sự cố — dùng khi ghi nhận thanh toán từ màn Sự cố lớn.
 */
const getApprovedIncidentClaimId = async (incidentId) => {
  const incident = await prisma.incidents.findUnique({
    where: { id: BigInt(incidentId) },
    select: {
      id: true,
      compensation_claims: { select: { id: true, status: true }, orderBy: { id: 'desc' } }
    }
  });
  if (!incident) {
    throw createHttpError('Không tìm thấy thông tin sự cố.', 404);
  }
  const approved = (incident.compensation_claims || []).filter(
    (c) => String(c.status || '').toUpperCase() === 'APPROVED'
  );
  if (approved.length === 0) {
    throw createHttpError('Chỉ có thể ghi nhận thanh toán cho sự cố có yêu cầu bồi thường đang ở trạng thái APPROVED.', 400);
  }
  if (approved.length > 1) {
    throw createHttpError(
      `Sự cố có ${approved.length} yêu cầu bồi thường đã duyệt (${approved.map((c) => claimCode(c.id)).join(', ')}). ` +
        'Vui lòng ghi nhận thanh toán từng yêu cầu tại màn Phê duyệt bồi thường.',
      409
    );
  }
  return Number(approved[0].id);
};

module.exports = {
  resolveIncidentOrderId,
  getOrCreateOpenIncidentClaim,
  getApprovedIncidentClaimId
};
