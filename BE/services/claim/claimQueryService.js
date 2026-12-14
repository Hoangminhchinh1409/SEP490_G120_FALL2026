const prisma = require('../../config/prisma');
const { parseOrderMeta } = require('../orderHelperService');
const { sendIncidentCargoAffectedEmail } = require('../emailService');
const { serializePrisma, toBigInt, toNum, formatDateOnly } = require('../../utils/prismaHelper');
const {
  DEFAULT_CLAIM_WINDOW_DAYS,
  DEFAULT_LIABILITY_CAP,
  VALID_CLAIM_TYPES,
  DELIVERED_ORDER_STATUSES,
  INCIDENT_TYPE_DISPLAY_MAP,
  createHttpError,
  normalizeStatusKey,
  normalizeClaimType,
  parseJsonStringArray,
  getClaimWindowDays,
  parseRequestedAmount,
  assertGuestEvidencePhotos,
  uploadEvidencePhotos,
  notifyManagers,
  notifyDispatchers,
  getOrderDeliveredAt,
  parseEvidencePhotos,
  formatPublicClaim,
  getClaimRelationsInclude,
  formatDetailedClaim,
  buildOrderTokenWhere,
  getActiveContractMap,
  parseClaimIdParam
} = require('./claimHelper');

// Quy tắc form khiếu nại của khách — khớp FE/src/views/t/tracking/ClaimRequestModal.jsx (CLAIM_RULES)
const GUEST_CLAIM_RULES = {
  reasonMin: 20,
  reasonMax: 1000,
  phoneRegex: /^0\d{9}$/,
  supplementNoteMin: 10,
  supplementNoteMax: 1000,
  maxPhotosPerSubmit: 5,
  maxPhotosTotal: 10
};

// Khách bổ sung hồ sơ được khi còn chờ thẩm định
const SUPPLEMENTABLE_STATUSES = ['PENDING', 'NEED_INFO'];
// Thứ tự ưu tiên khi đơn có nhiều hồ sơ (dữ liệu cũ): việc khách cần làm trước lên trước
const ACTIVE_PRIORITY = ['PAID', 'NEED_INFO', 'PENDING', 'APPROVED', 'REJECTED'];

const pickActiveClaim = (claims = []) => {
  for (const status of ACTIVE_PRIORITY) {
    const found = claims.find((c) => String(c.status || '').toUpperCase() === status);
    if (found) return found;
  }
  return null;
};

const pad2 = (n) => String(n).padStart(2, '0');
// dd/MM/yyyy HH:mm theo giờ Việt Nam (SRS V.3)
const formatVnDateTime = (date) => {
  const vn = new Date(date.getTime() + 7 * 3600000);
  return `${pad2(vn.getUTCDate())}/${pad2(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()} ${pad2(vn.getUTCHours())}:${pad2(vn.getUTCMinutes())}`;
};

const createDispatcherClaim = async (payload = {}, userId = 1) => {
  const reason = String(payload.reason || '').trim();
  if (!reason) {
    throw createHttpError('Vui lòng nhập lý do / mô tả thiệt hại để tạo yêu cầu bồi thường.', 400);
  }

  const amountNum = parseRequestedAmount(payload.amount);

  const claimType = normalizeClaimType(payload.claim_type);

  let resolvedIncidentId = null;
  let resolvedTripCode = null;
  let resolvedOrderId = payload.order_id ? toBigInt(payload.order_id) : null;

  if (payload.incident_id !== undefined && payload.incident_id !== null && String(payload.incident_id).trim() !== '') {
    const incIdNum = parseInt(String(payload.incident_id).replace(/^INC-/i, '').trim(), 10);
    if (!Number.isFinite(incIdNum) || incIdNum <= 0) {
      throw createHttpError('Mã sự cố không hợp lệ.', 400);
    }

    const incident = await prisma.incidents.findUnique({
      where: { id: BigInt(incIdNum) },
      select: {
        id: true,
        trip_id: true,
        trips: {
          select: {
            trip_code: true,
            trip_stops: {
              where: { order_id: { not: null } },
              select: { order_id: true }
            }
          }
        }
      }
    });

    if (!incident) {
      throw createHttpError('Không tìm thấy sự cố liên quan.', 404);
    }
    resolvedIncidentId = incident.id;
    resolvedTripCode = incident.trips?.trip_code || null;

    const tripOrderIds = [...new Set(
      (incident.trips?.trip_stops || [])
        .map((s) => s.order_id?.toString())
        .filter(Boolean)
    )];

    if (resolvedOrderId) {
      if (tripOrderIds.length > 0 && !tripOrderIds.includes(resolvedOrderId.toString())) {
        throw createHttpError('Đơn hàng được chọn không thuộc chuyến xe xảy ra sự cố này.', 400);
      }
    } else if (tripOrderIds.length === 1) {
      resolvedOrderId = BigInt(tripOrderIds[0]);
    } else {
      throw createHttpError('Vui lòng chọn đơn hàng bị ảnh hưởng trên chuyến xe.', 400);
    }
  }

  if (!resolvedOrderId) {
    throw createHttpError('Vui lòng chọn đơn hàng cần tạo yêu cầu bồi thường.', 400);
  }

  const order = await prisma.orders.findUnique({
    where: { id: resolvedOrderId },
    select: {
      id: true,
      order_code: true,
      tracking_token: true,
      receiver_name: true,
      order_notes: true,
      customers: {
        select: {
          company_name: true,
          contact_person: true,
          email: true
        }
      }
    }
  });
  if (!order) {
    throw createHttpError('Không tìm thấy đơn hàng tương ứng.', 404);
  }

  const uploadedUrls = await uploadEvidencePhotos(payload.evidence_photos || payload.photos);
  const now = new Date();
  const actorBigId = toBigInt(userId || 1);

  const created = await prisma.compensation_claims.create({
    data: {
      order_id: order.id,
      incident_id: resolvedIncidentId,
      source: 'INCIDENT',
      claim_type: claimType,
      amount: BigInt(Math.round(amountNum)),
      reason,
      evidence_photos: uploadedUrls,
      evidence: uploadedUrls[0] || null,
      status: 'PENDING',
      created_by: actorBigId,
      updated_at: now
    }
  });

  if (resolvedIncidentId) {
    await prisma.incidents.update({
      where: { id: resolvedIncidentId },
      data: { cargo_affected: true, updated_at: now },
      select: { id: true }
    }).catch((err) => {
      console.warn('[claimService] createDispatcherClaim set cargo_affected warning:', err.message);
    });
  }

  const claimIdNum = toNum(created.id);
  const claimCode = `CLM-${String(claimIdNum).padStart(4, '0')}`;

  try {
    await prisma.activity_logs.create({
      data: {
        actor_id: actorBigId,
        actor_type: 'DISPATCHER',
        action: 'CREATE_CLAIM_FROM_INCIDENT',
        target_type: 'COMPENSATION_CLAIM',
        target_id: created.id,
        changes: {
          claim_code: claimCode,
          order_id: toNum(order.id),
          order_code: order.order_code,
          incident_id: resolvedIncidentId ? toNum(resolvedIncidentId) : null,
          claim_type: claimType,
          amount: Math.round(amountNum),
          status: 'PENDING'
        },
        reason: reason.slice(0, 255),
        created_time: now
      }
    });
  } catch (logErr) {
    console.warn('[claimService] createDispatcherClaim activity_logs warning:', logErr.message);
  }

  await notifyManagers({
    claimId: claimIdNum,
    claimCode,
    orderCode: order.order_code,
    sourceLabel: 'Điều phối viên (sự cố)'
  });

  let emailSent = false;
  let customerEmail = null;
  try {
    let orderMeta = {};
    try {
      orderMeta = parseOrderMeta(order);
    } catch {
      orderMeta = {};
    }
    customerEmail = order.customers?.email || orderMeta?.customer_email || orderMeta?.contract_details?.customer_email || null;
    if (customerEmail) {
      const clientOrigin = process.env.FRONTEND_URL || process.env.CLIENT_URL || 'http://localhost:3000';
      const trackingToken = (order.tracking_token || order.order_code || '').trim();
      const trackingUrl = trackingToken ? `${clientOrigin}/t/${trackingToken}` : null;
      const sendRes = await sendIncidentCargoAffectedEmail({
        customerEmail,
        customerName: order.customers?.company_name || order.receiver_name || 'Quý khách hàng',
        contactPerson: order.customers?.contact_person || order.receiver_name || '',
        orderCode: order.order_code,
        tripCode: resolvedTripCode,
        incidentCode: resolvedIncidentId ? `INC-${String(toNum(resolvedIncidentId)).padStart(3, '0')}` : null,
        claimCode,
        claimType,
        reason,
        trackingUrl
      });
      emailSent = Boolean(sendRes?.success);
    }
  } catch (mailErr) {
    console.warn('[claimService] createDispatcherClaim email warning:', mailErr.message);
  }

  return {
    ...formatPublicClaim(created),
    email_sent: emailSent,
    customer_email: customerEmail
  };
};

/**
 * Lấy danh sách Claim + trạng thái cửa sổ khiếu nại 14 ngày cho Tracking Page
 */
const getOrderClaimsForTracking = async (order) => {
  const emptyResult = {
    claims: [],
    active_claim_id: null,
    has_open_claim: false,
    claim_block_reason: 'NOT_DELIVERED',
    can_submit_claim: false,
    claim_window_days: DEFAULT_CLAIM_WINDOW_DAYS,
    delivered_at: null,
    claim_window_deadline: null,
    claim_window_expired: false
  };

  if (!order?.id) return emptyResult;

  const [rows, claimWindowDays, deliveredAt] = await Promise.all([
    prisma.compensation_claims.findMany({
      where: { order_id: BigInt(order.id) },
      orderBy: { id: 'desc' }
    }),
    getClaimWindowDays(),
    getOrderDeliveredAt(order)
  ]);

  const statusKey = normalizeStatusKey(order.status);
  const isCancelled = statusKey === 'CANCELLED';
  const isDelivered = !isCancelled && (
    DELIVERED_ORDER_STATUSES.map(normalizeStatusKey).includes(statusKey) ||
    Boolean(order.is_closed && statusKey !== 'DRAFT')
  );

  let deadline = null;
  let expired = false;
  if (isDelivered && deliveredAt) {
    deadline = new Date(deliveredAt.getTime() + claimWindowDays * 86400000);
    expired = Date.now() > deadline.getTime();
  }

  const claims = (rows || []).map(formatPublicClaim);
  const activeClaim = pickActiveClaim(claims);
  // Mỗi đơn chỉ 1 hồ sơ bồi thường: đã có hồ sơ (đang xử lý hoặc đã đóng) thì không tạo mới
  const blockReason = !isDelivered
    ? 'NOT_DELIVERED'
    : claims.length > 0
      ? (activeClaim ? 'ACTIVE_CLAIM' : 'CLAIM_CLOSED')
      : expired
        ? 'EXPIRED'
        : null;

  return {
    claims,
    active_claim_id: activeClaim ? activeClaim.id : null,
    has_open_claim: Boolean(activeClaim),
    claim_block_reason: blockReason,
    can_submit_claim: blockReason === null,
    claim_window_days: claimWindowDays,
    delivered_at: deliveredAt ? deliveredAt.toISOString() : null,
    claim_window_deadline: deadline ? deadline.toISOString() : null,
    claim_window_expired: Boolean(isDelivered && expired)
  };
};

/**
 * Guest gửi yêu cầu bồi thường từ Tracking Page (UC-47, BR-59: <= 14 ngày)
 */
const createGuestClaimByToken = async (token, payload = {}) => {
  const whereFilter = buildOrderTokenWhere(token);
  if (!whereFilter) {
    throw createHttpError('Thiếu mã tra cứu đơn hàng.', 400);
  }

  const order = await prisma.orders.findFirst({
    where: whereFilter,
    select: {
      id: true,
      order_code: true,
      status: true,
      is_closed: true,
      receiver_name: true,
      receiver_phone: true,
      created_at: true,
      updated_at: true
    }
  });

  if (!order) {
    throw createHttpError('Không tìm thấy đơn hàng tương ứng với mã tra cứu này.', 404);
  }

  const statusKey = normalizeStatusKey(order.status);
  if (statusKey === 'CANCELLED') {
    throw createHttpError('Đơn hàng đã hủy, không thể gửi yêu cầu bồi thường.', 400);
  }

  const isDelivered =
    DELIVERED_ORDER_STATUSES.map(normalizeStatusKey).includes(statusKey) ||
    Boolean(order.is_closed && statusKey !== 'DRAFT');

  if (!isDelivered) {
    throw createHttpError('Chỉ có thể gửi yêu cầu bồi thường sau khi đơn hàng đã hoàn tất giao hàng (Delivered).', 400);
  }

  const [claimWindowDays, deliveredAt] = await Promise.all([
    getClaimWindowDays(),
    getOrderDeliveredAt(order)
  ]);

  if (deliveredAt) {
    const deadlineMs = deliveredAt.getTime() + claimWindowDays * 86400000;
    if (Date.now() > deadlineMs) {
      throw createHttpError(
        `Đã quá thời hạn ${claimWindowDays} ngày kể từ khi giao hàng để gửi yêu cầu bồi thường.`,
        400
      );
    }
  }

  // Mỗi đơn chỉ 1 hồ sơ bồi thường (khách dùng "Bổ sung hồ sơ" thay vì tạo hồ sơ mới)
  const existingClaim = await prisma.compensation_claims.findFirst({
    where: { order_id: order.id },
    orderBy: { id: 'desc' },
    select: { id: true, status: true }
  });
  if (existingClaim) {
    const code = `CLM-${String(toNum(existingClaim.id)).padStart(4, '0')}`;
    const isOpen = ACTIVE_PRIORITY.includes(String(existingClaim.status || '').toUpperCase());
    throw createHttpError(
      isOpen
        ? `Đơn hàng đã có hồ sơ bồi thường ${code} đang xử lý. Quý khách vui lòng dùng chức năng "Bổ sung hồ sơ".`
        : `Hồ sơ bồi thường ${code} của đơn hàng đã kết thúc. Vui lòng liên hệ Hotline nếu cần hỗ trợ thêm.`,
      409
    );
  }

  const reason = String(payload.reason || payload.description || '').trim();
  if (!reason) {
    throw createHttpError('Vui lòng nhập mô tả chi tiết thiệt hại / lý do khiếu nại.', 400);
  }
  if (reason.length < GUEST_CLAIM_RULES.reasonMin || reason.length > GUEST_CLAIM_RULES.reasonMax) {
    throw createHttpError(
      `Mô tả thiệt hại cần từ ${GUEST_CLAIM_RULES.reasonMin} đến ${GUEST_CLAIM_RULES.reasonMax} ký tự.`,
      400
    );
  }

  // Điều phối viên phải gọi được khách để xác minh / báo kết quả (BR-28) → SĐT bắt buộc, đúng định dạng VN
  const submittedByPhone = String(payload.submitted_by_phone || '')
    .replace(/[\s.\-()]/g, '')
    .replace(/^\+84/, '0');
  if (!GUEST_CLAIM_RULES.phoneRegex.test(submittedByPhone)) {
    throw createHttpError('Vui lòng nhập số điện thoại liên hệ hợp lệ (10 chữ số, bắt đầu bằng 0).', 400);
  }

  const amountNum = parseRequestedAmount(payload.amount);

  const claimType = normalizeClaimType(payload.claim_type);
  const rawPhotos = payload.evidence_photos || payload.photos;
  const photoCount = Array.isArray(rawPhotos) ? rawPhotos.filter(Boolean).length : rawPhotos ? 1 : 0;
  // Hàng hư hỏng phải có ảnh minh chứng (tài liệu luồng khiếu nại: "nên bắt buộc với hàng hư hỏng")
  if (claimType === 'Damage' && photoCount === 0) {
    throw createHttpError('Khiếu nại hàng hư hỏng cần ít nhất 1 ảnh minh chứng.', 400);
  }
  assertGuestEvidencePhotos(rawPhotos);
  const uploadedUrls = await uploadEvidencePhotos(rawPhotos);
  const submittedByName = payload.submitted_by_name
    ? String(payload.submitted_by_name).trim().slice(0, 150)
    : (order.receiver_name || null);

  const now = new Date();
  let linkedIncidentId = null;
  try {
    const orderStops = await prisma.trip_stops.findMany({
      where: { order_id: order.id },
      orderBy: { id: 'desc' },
      select: { id: true, trip_id: true, stop_type: true }
    });
    const deliveryStop =
      (orderStops || []).find((s) => /DROP|DELIV/i.test(String(s.stop_type || ''))) ||
      (orderStops || [])[0] ||
      null;
    if (deliveryStop?.trip_id) {
      const incType = claimType === 'Loss' ? 'CARGO_LOST' : 'CARGO_DAMAGED';
      const createdIncident = await prisma.incidents.create({
        data: {
          trip_id: deliveryStop.trip_id,
          trip_stop_id: deliveryStop.id,
          type: incType,
          description: reason.slice(0, 500),
          photos: uploadedUrls,
          status: 'Escalated',
          cargo_affected: true,
          proposed_compensation_amount: BigInt(Math.round(amountNum)),
          reported_time: now,
          escalated_time: now,
          escalation_reason: 'Khách hàng gửi yêu cầu bồi thường từ Trang tra cứu',
          updated_at: now
        },
        select: { id: true }
      });
      linkedIncidentId = createdIncident.id;
    }
  } catch (incErr) {
    console.warn('[claimService] createGuestClaimByToken link incident warning:', incErr.message);
  }

  const created = await prisma.compensation_claims.create({
    data: {
      order_id: order.id,
      incident_id: linkedIncidentId,
      source: 'CUSTOMER_CLAIM',
      claim_type: claimType,
      amount: BigInt(Math.round(amountNum)),
      reason,
      evidence_photos: uploadedUrls,
      evidence: uploadedUrls[0] || null,
      status: 'PENDING',
      created_by: null,
      submitted_by_name: submittedByName,
      submitted_by_phone: submittedByPhone,
      updated_at: now
    }
  });

  const claimIdNum = toNum(created.id);
  const claimCode = `CLM-${String(claimIdNum).padStart(4, '0')}`;

  try {
    await prisma.activity_logs.create({
      data: {
        actor_id: null,
        actor_type: 'GUEST',
        action: 'GUEST_SUBMIT_CLAIM',
        target_type: 'COMPENSATION_CLAIM',
        target_id: created.id,
        changes: {
          claim_code: claimCode,
          order_id: toNum(order.id),
          order_code: order.order_code,
          claim_type: claimType,
          amount: Math.round(amountNum),
          status: 'PENDING'
        },
        reason: reason.slice(0, 255),
        created_time: now
      }
    });
  } catch (logErr) {
    console.warn('[claimService] createGuestClaimByToken activity_logs warning:', logErr.message);
  }

  await notifyManagers({
    claimId: claimIdNum,
    claimCode,
    orderCode: order.order_code,
    sourceLabel: 'Khách hàng (Trang tra cứu)'
  });

  return formatPublicClaim(created);
};

/**
 * Khách bổ sung hồ sơ bồi thường từ trang theo dõi (khi hồ sơ PENDING / NEED_INFO).
 * - Nội dung bổ sung nối vào reason kèm mốc thời gian; ảnh nối vào evidence_photos (và ảnh sự cố liên kết).
 * - Hồ sơ đang NEED_INFO → quay về PENDING để Quản lý thẩm định tiếp.
 */
const supplementGuestClaimByToken = async (token, claimIdParam, payload = {}) => {
  const whereFilter = buildOrderTokenWhere(token);
  if (!whereFilter) {
    throw createHttpError('Thiếu mã tra cứu đơn hàng.', 400);
  }
  const order = await prisma.orders.findFirst({
    where: whereFilter,
    select: { id: true, order_code: true }
  });
  if (!order) {
    throw createHttpError('Không tìm thấy đơn hàng tương ứng với mã tra cứu này.', 404);
  }

  const claimIdNum = parseClaimIdParam(claimIdParam);
  const claim = await prisma.compensation_claims.findFirst({
    where: { id: BigInt(claimIdNum), order_id: order.id }
  });
  if (!claim) {
    throw createHttpError('Không tìm thấy hồ sơ bồi thường của đơn hàng này.', 404);
  }
  const statusUpper = String(claim.status || '').toUpperCase();
  if (!SUPPLEMENTABLE_STATUSES.includes(statusUpper)) {
    throw createHttpError('Hồ sơ đã có quyết định, không thể bổ sung thêm. Vui lòng liên hệ Hotline nếu cần hỗ trợ.', 400);
  }

  const note = String(payload.note || '').trim();
  const rawPhotos = Array.isArray(payload.evidence_photos) ? payload.evidence_photos.filter(Boolean) : [];
  if (note.length > GUEST_CLAIM_RULES.supplementNoteMax) {
    throw createHttpError(`Nội dung bổ sung tối đa ${GUEST_CLAIM_RULES.supplementNoteMax} ký tự.`, 400);
  }
  if (note.length < GUEST_CLAIM_RULES.supplementNoteMin && rawPhotos.length === 0) {
    throw createHttpError(
      `Vui lòng nhập nội dung bổ sung (tối thiểu ${GUEST_CLAIM_RULES.supplementNoteMin} ký tự) hoặc đính kèm ảnh.`,
      400
    );
  }
  if (rawPhotos.length > GUEST_CLAIM_RULES.maxPhotosPerSubmit) {
    throw createHttpError(`Mỗi lần bổ sung tối đa ${GUEST_CLAIM_RULES.maxPhotosPerSubmit} ảnh.`, 400);
  }
  assertGuestEvidencePhotos(rawPhotos);
  // Đếm theo số ảnh đã lưu thật, không gộp ảnh trùng (gộp trước khi đếm sẽ lách được giới hạn)
  const storedPhotos = parseJsonStringArray(claim.evidence_photos);
  const existingPhotos = storedPhotos.length > 0 ? storedPhotos : parseEvidencePhotos(claim);
  if (existingPhotos.length + rawPhotos.length > GUEST_CLAIM_RULES.maxPhotosTotal) {
    throw createHttpError(
      `Hồ sơ đã có ${existingPhotos.length} ảnh; tổng số ảnh tối đa ${GUEST_CLAIM_RULES.maxPhotosTotal}.`,
      400
    );
  }

  const uploadedUrls = rawPhotos.length > 0 ? await uploadEvidencePhotos(rawPhotos) : [];
  const now = new Date();
  const stamp = formatVnDateTime(now);
  const supplementLine = note
    ? `[Bổ sung ${stamp}] ${note}`
    : `[Bổ sung ${stamp}] Đính kèm thêm ${uploadedUrls.length} ảnh.`;
  const mergedPhotos = [...existingPhotos, ...uploadedUrls];
  const wasNeedInfo = statusUpper === 'NEED_INFO';

  const updated = await prisma.compensation_claims.update({
    where: { id: claim.id },
    data: {
      reason: `${String(claim.reason || '').trim()}\n\n${supplementLine}`,
      evidence_photos: mergedPhotos,
      evidence: claim.evidence || mergedPhotos[0] || null,
      ...(wasNeedInfo ? { status: 'PENDING' } : {}),
      updated_at: now
    }
  });

  if (claim.incident_id) {
    try {
      const incident = await prisma.incidents.findUnique({
        where: { id: claim.incident_id },
        select: { photos: true, status: true }
      });
      if (incident) {
        await prisma.incidents.update({
          where: { id: claim.incident_id },
          data: {
            ...(uploadedUrls.length > 0 ? { photos: [...(incident.photos || []), ...uploadedUrls] } : {}),
            // NEED_INFO đặt sự cố về IN_PROGRESS; khách bổ sung xong → chờ Quản lý duyệt lại
            ...(wasNeedInfo && String(incident.status || '').toUpperCase() === 'IN_PROGRESS' ? { status: 'Escalated' } : {}),
            updated_at: now
          },
          select: { id: true }
        });
      }
    } catch (incErr) {
      console.warn('[claimService] supplementGuestClaimByToken sync incident warning:', incErr.message);
    }
  }

  const claimCode = `CLM-${String(claimIdNum).padStart(4, '0')}`;
  try {
    await prisma.activity_logs.create({
      data: {
        actor_id: null,
        actor_type: 'GUEST',
        action: 'GUEST_SUPPLEMENT_CLAIM',
        target_type: 'COMPENSATION_CLAIM',
        target_id: claim.id,
        changes: {
          claim_code: claimCode,
          previous_status: statusUpper,
          status: wasNeedInfo ? 'PENDING' : statusUpper,
          added_photos: uploadedUrls.length,
          has_note: Boolean(note)
        },
        reason: supplementLine.slice(0, 255),
        created_time: now
      }
    });
  } catch (logErr) {
    console.warn('[claimService] supplementGuestClaimByToken activity_logs warning:', logErr.message);
  }

  const message = `[${claimCode}] Khách hàng đã BỔ SUNG HỒ SƠ bồi thường cho đơn ${order.order_code}${uploadedUrls.length ? ` (+${uploadedUrls.length} ảnh)` : ''}.`;
  await Promise.all([
    notifyManagers({ claimId: claimIdNum, claimCode, orderCode: order.order_code, sourceLabel: 'Khách hàng', customMessage: message }),
    notifyDispatchers({ claimId: claimIdNum, message })
  ]);

  return formatPublicClaim(updated);
};


const getAllClaimsForPortal = async () => {
  const [rawClaims, activeContractMap] = await Promise.all([
    prisma.compensation_claims.findMany({
      orderBy: { id: 'desc' },
      include: getClaimRelationsInclude()
    }),
    getActiveContractMap()
  ]);

  const claims = (rawClaims || []).map((c) => formatDetailedClaim(c, activeContractMap));

  const summary = {
    total: claims.length,
    pending: claims.filter((x) => x.status === 'PENDING').length,
    approved: claims.filter((x) => x.status === 'APPROVED').length,
    rejected: claims.filter((x) => x.status === 'REJECTED').length,
    paid: claims.filter((x) => x.status === 'PAID').length,
    closed_compensated: claims.filter((x) => x.status === 'CLOSED_COMPENSATED').length,
    closed_rejected: claims.filter((x) => x.status === 'CLOSED_REJECTED').length,
    awaiting_call: claims.filter((x) => (x.status === 'APPROVED' || x.status === 'REJECTED') && !x.called_at).length,
    awaiting_payment: claims.filter((x) => x.status === 'APPROVED' && Boolean(x.called_at)).length
  };

  return { claims, summary };
};


const getClaimById = async (id) => {
  const numId = parseClaimIdParam(id);
  const [row, activeContractMap] = await Promise.all([
    prisma.compensation_claims.findUnique({
      where: { id: BigInt(numId) },
      include: getClaimRelationsInclude()
    }),
    getActiveContractMap()
  ]);

  if (!row) {
    throw createHttpError('Không tìm thấy yêu cầu bồi thường.', 404);
  }

  return formatDetailedClaim(row, activeContractMap);
};

/**
 * Manager thẩm định & ra quyết định Approve / Reject Claim (BF-04)
 * Lưu trạng thái APPROVED hoặc REJECTED (KHÔNG đóng ngay - chờ Dispatcher gọi khách)
 */

/**
 * BUG-SYS-50: Điều phối viên đính kèm bổ sung hồ sơ/chứng từ cho khiếu nại khi Quản lý yêu cầu thêm thông tin (NEED_INFO / PENDING).
 */
const supplementDispatcherClaim = async (claimIdParam, payload = {}, actorId = null) => {
  const numId = parseClaimIdParam(claimIdParam);
  const claim = await prisma.compensation_claims.findUnique({
    where: { id: BigInt(numId) },
    include: {
      orders: { select: { id: true, order_code: true } }
    }
  });
  if (!claim) {
    throw createHttpError('Không tìm thấy yêu cầu bồi thường.', 404);
  }
  const statusUpper = String(claim.status || '').toUpperCase();
  if (!SUPPLEMENTABLE_STATUSES.includes(statusUpper)) {
    throw createHttpError('Chỉ được bổ sung hồ sơ cho khiếu nại đang chờ thẩm định (PENDING / NEED_INFO).', 400);
  }

  const note = String(payload.note || payload.comment || payload.description || '').trim();
  const rawDocs = [
    ...(Array.isArray(payload.documents) ? payload.documents : []),
    ...(Array.isArray(payload.attachments) ? payload.attachments : []),
    ...(Array.isArray(payload.evidence_photos) ? payload.evidence_photos : []),
    ...(Array.isArray(payload.photos) ? payload.photos : []),
    ...(payload.file_url ? [payload.file_url] : []),
    ...(payload.url ? [payload.url] : [])
  ]
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object') {
        return String(item.url || item.file_url || item.file_link || '').trim();
      }
      return '';
    })
    .filter(Boolean);

  if (rawDocs.length === 0 && !note) {
    throw createHttpError('Vui lòng đính kèm ít nhất 1 chứng từ/tệp hoặc nhập nội dung bổ sung.', 400);
  }

  const uploadedUrls = [];
  for (const item of rawDocs.slice(0, 10)) {
    if (item.startsWith('data:')) {
      const url = await cloudinaryService.uploadDataUriIfNeeded(item, 'nexlog/claims/supplements');
      if (url) uploadedUrls.push(url);
    } else if (/^https?:\/\//i.test(item)) {
      uploadedUrls.push(item);
    }
  }

  if (uploadedUrls.length === 0 && !note) {
    throw createHttpError('Đường dẫn chứng từ không hợp lệ (chỉ nhận https:// hoặc data URI).', 400);
  }

  const existingPhotos = Array.isArray(claim.evidence_photos) ? claim.evidence_photos : [];
  const mergedPhotos = [...new Set([...existingPhotos, ...uploadedUrls])];
  const now = new Date();
  const wasNeedInfo = statusUpper === 'NEED_INFO';
  const supplementLine = `[Điều phối bổ sung hồ sơ${uploadedUrls.length ? ` (${uploadedUrls.length} tệp)` : ''}]: ${note || 'Đã đính kèm bổ sung chứng từ theo yêu cầu Quản lý.'}`;

  await prisma.compensation_claims.update({
    where: { id: claim.id },
    data: {
      evidence_photos: mergedPhotos,
      ...(mergedPhotos[0] && !claim.evidence ? { evidence: mergedPhotos[0] } : {}),
      reason: `${String(claim.reason || '').trim()}\n\n${supplementLine}`.trim(),
      status: wasNeedInfo ? 'PENDING' : claim.status,
      updated_at: now
    }
  });

  if (wasNeedInfo && claim.incident_id) {
    await prisma.incidents
      .update({
        where: { id: claim.incident_id },
        data: { status: 'Escalated', updated_at: now }
      })
      .catch(() => {});
  }

  try {
    const managers = await prisma.users.findMany({
      where: { role_id: 2n, status: { in: ['ACTIVE', 'Active'] } },
      select: { id: true }
    });
    if (managers && managers.length > 0) {
      const clmCode = `CLM-${String(claim.id).padStart(4, '0')}`;
      await prisma.notifications.createMany({
        data: managers.map((m) => ({
          user_account_id: m.id,
          target_type: 'CLAIM',
          target_id: claim.id,
          message: `[${clmCode}] Điều phối viên đã bổ sung hồ sơ/chứng từ cho yêu cầu bồi thường${claim.orders?.order_code ? ` đơn ${claim.orders.order_code}` : ''}.`,
          created_time: now
        }))
      });
    }
    if (actorId) {
      await prisma.activity_logs
        .create({
          data: {
            actor_id: BigInt(actorId),
            actor_type: 'DISPATCHER',
            action: 'SUPPLEMENT_CLAIM_DOCUMENTS',
            target_type: 'CLAIM',
            target_id: claim.id,
            changes: { added_files: uploadedUrls.length, status_transition: wasNeedInfo ? 'NEED_INFO -> PENDING' : statusUpper },
            reason: note.slice(0, 255) || 'Bổ sung chứng từ bồi thường',
            created_time: now
          }
        })
        .catch(() => {});
    }
  } catch (nErr) {
    console.warn('[claimService] supplementDispatcherClaim notify warning:', nErr.message);
  }

  return getClaimById(claim.id);
};

module.exports = {
  createDispatcherClaim,
  getOrderClaimsForTracking,
  createGuestClaimByToken,
  supplementGuestClaimByToken,
  supplementDispatcherClaim,
  getAllClaimsForPortal,
  getClaimById
};
