const crypto = require("crypto");
const driverModel = require("../../models/driverModel");
const prisma = require("../../config/prisma");
const { serializePrisma } = require("../../utils/prismaHelper");
const cloudinaryService = require("../cloudinaryService");
const { getMyProfile, isPickupStop } = require("./driverHelper");

// Đơn đã giao / đóng / huỷ thì tài xế không báo chưa thông quan được nữa
const CUSTOMS_REPORT_BLOCKED_STATUSES = ["DELIVERED", "DELIVERED_EXCEPTION", "COMPLETED", "CLOSED", "CANCELLED"];
const { parseExtraFeeAmount, assertFeePhoto } = require("../../utils/extraFeeRules");

// ==========================================
// 6. REPORT INCIDENT
// ==========================================

const reportIncident = async (userId, incidentData) => {
  const {
    trip_id,
    trip_stop_id,
    type = "Other",
    description,
    photos = null,
    incident_lat = null,
    incident_lng = null,
  } = incidentData;

  if (!description || !description.trim()) {
    const error = new Error("Vui lòng nhập mô tả chi tiết tình trạng sự cố");
    error.statusCode = 400;
    throw error;
  }

  const profile = await getMyProfile(userId);

  // 1. Luôn xác định và gắn trực tiếp với chuyến xe hiện tại đang hoạt động của tài xế
  let realTripId = null;
  let realTripStopId = trip_stop_id ? parseInt(trip_stop_id, 10) : null;
  let currentTrip = null;

  // Lấy chuyến xe đang chạy hoặc đang được phân công của tài xế (In Progress, Accepted, Dispatched, Assigned)
  const activeTripRes = await driverModel.getActiveTrip(profile.id);
  currentTrip =
    activeTripRes?.activeTrip ||
    (activeTripRes?.id ? activeTripRes : null) ||
    activeTripRes?.upcomingTrips?.[0] ||
    null;

  if (currentTrip && currentTrip.id) {
    // Ưu tiên cao nhất: Gắn vào chuyến xe đang chạy thực tế của chính tài xế này
    realTripId = currentTrip.id;
    if (!realTripStopId && currentTrip.stops && currentTrip.stops.length > 0) {
      const activeStop =
        currentTrip.stops.find((s) => s.status !== "Done") ||
        currentTrip.stops[0];
      if (activeStop?.id) realTripStopId = activeStop.id;
    }
  } else if (
    trip_id &&
    !isNaN(parseInt(trip_id, 10)) &&
    parseInt(trip_id, 10) > 0
  ) {
    const parsedTripId = parseInt(trip_id, 10);
    const targetTrip = await prisma.trips.findUnique({
      where: { id: BigInt(parsedTripId) },
      select: { id: true, trip_code: true, status: true },
    });
    if (!targetTrip) {
      const error = new Error("Không tìm thấy chuyến xe.");
      error.statusCode = 404;
      throw error;
    }
    const assigned = await prisma.trip_drivers.findFirst({
      where: {
        trip_id: BigInt(parsedTripId),
        driver_id: BigInt(profile.id),
      },
      select: { id: true },
    });
    if (!assigned) {
      const error = new Error("Bạn không được phân công trên chuyến xe này.");
      error.statusCode = 403;
      throw error;
    }
    realTripId = parsedTripId;
    currentTrip = serializePrisma(targetTrip) || null;
  } else {
    // Fallback: Tìm chuyến được gán gần đây nhất của chính tài xế trong bảng trip_drivers (ưu tiên chuyến chưa release)
    const latestAssignment = await prisma.trip_drivers.findFirst({
      where: { driver_id: BigInt(profile.id) },
      select: {
        trip_id: true,
        released_time: true,
        trips: { select: { id: true, trip_code: true, status: true } },
      },
      orderBy: [{ released_time: "asc" }, { id: "desc" }],
    });

    if (latestAssignment && latestAssignment.trip_id) {
      realTripId = Number(latestAssignment.trip_id);
      currentTrip = serializePrisma(latestAssignment.trips) || null;
    } else {
      const error = new Error(
        "Bạn chưa được phân công chuyến xe nào để báo cáo sự cố.",
      );
      error.statusCode = 400;
      throw error;
    }
  }

  let resolvedLat =
    incident_lat !== null &&
    incident_lat !== undefined &&
    !isNaN(Number(incident_lat))
      ? Number(incident_lat)
      : null;
  let resolvedLng =
    incident_lng !== null &&
    incident_lng !== undefined &&
    !isNaN(Number(incident_lng))
      ? Number(incident_lng)
      : null;

  if (
    (resolvedLat === null || resolvedLng === null) &&
    currentTrip?.stops?.length > 0
  ) {
    const targetStop =
      currentTrip.stops.find((s) => Number(s.id) === Number(realTripStopId)) ||
      currentTrip.stops[0];
    if (targetStop?.location?.latitude && targetStop?.location?.longitude) {
      resolvedLat = Number(targetStop.location.latitude);
      resolvedLng = Number(targetStop.location.longitude);
    }
  }

  if ((resolvedLat === null || resolvedLng === null) && realTripId) {
    const stopGeo = await prisma.trip_stops.findFirst({
      where: { trip_id: BigInt(realTripId) },
      select: {
        id: true,
        locations: { select: { latitude: true, longitude: true } },
      },
      orderBy: { sequence: "asc" },
    });
    const loc = stopGeo?.locations;
    if (loc?.latitude && loc?.longitude) {
      resolvedLat = Number(loc.latitude);
      resolvedLng = Number(loc.longitude);
    }
  }

  let resolvedPhotos = photos;
  if (Array.isArray(photos)) {
    resolvedPhotos = await Promise.all(
      photos.map((p) =>
        cloudinaryService.uploadDataUriIfNeeded(p, "nexlog/incidents"),
      ),
    );
  } else if (typeof photos === "string" && photos.trim()) {
    resolvedPhotos = await cloudinaryService.uploadDataUriIfNeeded(
      photos,
      "nexlog/incidents",
    );
  }

  const newIncident = await driverModel.createIncident({
    tripId: realTripId,
    tripStopId: realTripStopId,
    reportedBy: profile.id,
    type,
    description: description.trim(),
    photos: resolvedPhotos,
    incidentLat: resolvedLat,
    incidentLng: resolvedLng,
  });

  const tripCodeDisplay = currentTrip?.trip_code || `TRIP-${realTripId}`;

  await driverModel.logDriverActivity({
    actorId: userId,
    actorType: "DRIVER",
    action: "REPORT_INCIDENT",
    targetType: "INCIDENT",
    targetId: newIncident?.id || 0,
    reason: `Tài xế báo cáo sự cố [${type}] trên chuyến xe [${tripCodeDisplay}]: ${description.trim()}`,
  });

  // Bắn thông báo thời gian thực tới điều phối viên và quản trị viên
  try {
    const dispatchers = await prisma.users.findMany({
      where: { role_id: { in: [1n, 3n] } },
      select: { id: true },
    });

    if (dispatchers && dispatchers.length > 0) {
      await prisma.notifications.createMany({
        data: dispatchers.map((d) => ({
          user_account_id: d.id,
          target_type: "INCIDENT",
          target_id: newIncident?.id ? BigInt(newIncident.id) : 0n,
          message: `Cảnh báo sự cố: Tài xế báo cáo sự cố [${type}] trên chuyến xe [${tripCodeDisplay}]. Cần kiểm tra ngay!`,
          created_time: new Date(),
        })),
      });
    }
  } catch (notifyErr) {
    console.warn(
      "Could not notify dispatchers about incident:",
      notifyErr.message,
    );
  }

  return {
    success: true,
    message: `Đã báo sự cố trên chuyến ${tripCodeDisplay}. Điều phối viên đã được thông báo!`,
    incident: {
      ...newIncident,
      trip_id: realTripId,
      trip_code: tripCodeDisplay,
    },
  };
};

// ==========================================
// 8. CUSTOMER REFUSAL
// ==========================================

const reportCustomerRefusal = async (userId, tripId, stopId, refusalData) => {
  const {
    reason,
    cargo_photo,
    note = null,
    phoneLat = null,
    phoneLng = null,
    phoneTime = null,
    clientActionId = null,
  } = refusalData;

  const actionId = clientActionId || crypto.randomUUID();
  if (await driverModel.checkIdempotency(actionId)) {
    return { success: true, message: "Hành động đã được ghi nhận trước đó" };
  }

  if (!reason || !reason.trim()) {
    const error = new Error("Vui lòng nhập lý do khách chưa nhận được hàng");
    error.statusCode = 400;
    throw error;
  }

  if (!cargo_photo || !cargo_photo.trim()) {
    const error = new Error(
      "Vui lòng chụp ảnh hiện trường xe/hàng đang chờ tại kho khách",
    );
    error.statusCode = 400;
    throw error;
  }

  const profile = await getMyProfile(userId);
  const trip = await driverModel.getTripDetail(tripId, profile.id, { requireActive: true });
  if (!trip) {
    const error = new Error("Chuyến xe không tồn tại");
    error.statusCode = 404;
    throw error;
  }

  const stop = await driverModel.getTripStopById(stopId, tripId);
  if (!stop) {
    const error = new Error("Điểm dừng không tồn tại");
    error.statusCode = 404;
    throw error;
  }

  if (!stop.order_id) {
    const error = new Error("Điểm dừng này không gắn với đơn hàng nào");
    error.statusCode = 400;
    throw error;
  }

  const resolvedCargoPhoto = await cloudinaryService.uploadDataUriIfNeeded(
    cargo_photo.trim(),
    `nexlog/trips/${tripId}/refusal`,
  );

  // 1. Ghi nhận lý do & ảnh hiện trường, chuyển đơn sang DELIVERY_WAITING (xe chờ tại kho khách cho tới khi giao xong)
  const fullReason =
    note && note.trim()
      ? `${reason.trim()} - Ghi chú: ${note.trim()}`
      : reason.trim();
  await driverModel.updateOrderRefusal(stop.order_id, {
    reason: fullReason,
    photoUrl: resolvedCargoPhoto,
    changedBy: userId,
  });

  const nowIso = new Date().toISOString();
  const { saveOrderMeta } = require("../orderHelperService");
  await saveOrderMeta(
    Number(stop.order_id),
    {
      delivery_waiting_reason: fullReason,
      delivery_waiting_photo: resolvedCargoPhoto,
      delivery_waiting_at: nowIso,
      delivery_waiting_reported_by_driver: true,
    },
    userId,
  ).catch(() => {});

  await prisma.order_notes
    .create({
      data: {
        order_id: BigInt(stop.order_id),
        content: `[CHỜ GIAO TẠI KHO KHÁCH] ${fullReason}`.slice(0, 480),
        created_by: BigInt(userId),
      },
    })
    .catch(() => {});

  // 2. KHÔNG đánh dấu điểm dừng Done — giữ nguyên trạng thái Arrived để khi khách sẵn sàng nhận hàng,
  // tài xế tiếp tục bấm Bắt đầu dỡ hàng & hoàn tất giao hàng ngay trên đúng chuyến xe này.

  // 3. Ghi nhận sự kiện trip_events (kèm result: 'DeliveryWaiting')
  await driverModel.recordTripEvent({
    clientActionId: actionId,
    tripId,
    tripStopId: stopId,
    driverId: profile.id,
    eventType: "Customer Refusal",
    phoneTime: phoneTime || nowIso,
    latitude: phoneLat,
    longitude: phoneLng,
    payload: {
      orderId: stop.order_id,
      result: "DeliveryWaiting",
      reason: fullReason,
      cargo_photo: resolvedCargoPhoto,
    },
  });

  // 4. Tạo thông báo cho Điều phối viên phụ trách và các Điều phối viên đang hoạt động
  const orderCode = stop.order?.order_code || stop.order_id;
  const activeDispatchers = prisma.users?.findMany
    ? await prisma.users
        .findMany({
          // users không có cột deleted_at; trạng thái lưu "ACTIVE" (dữ liệu cũ có thể là "Active")
          where: { role_id: 3n, status: { in: ["ACTIVE", "Active"] } },
          select: { id: true },
        })
        .catch(() => [])
    : [];
  const targetDispatcherIds = [
    ...new Set(
      [
        trip.created_by,
        stop.order?.responsible_dispatcher_id,
        ...(activeDispatchers || []).map((u) => u.id),
      ]
        .map((id) => (id ? Number(id) : null))
        .filter(Boolean),
    ),
  ];
  for (const dispId of targetDispatcherIds) {
    await driverModel
      .createSystemNotification({
        userAccountId: dispId,
        targetType: "ORDER",
        targetId: stop.order_id,
        message: `[CHỜ GIAO TẠI KHO KHÁCH] Đơn ${orderCode}: Khách chưa nhận được hàng (${fullReason}). Xe đang chờ tại kho khách — hãy liên hệ lịch nhận hàng và cập nhật phụ phí chờ / phụ cấp tài xế.`,
      })
      .catch(() => {});
  }

  await driverModel.logDriverActivity({
    actorId: userId,
    actorType: "DRIVER",
    action: "DELIVERY_WAITING",
    targetType: "ORDER",
    targetId: stop.order_id,
    reason: `Tài xế báo khách chưa nhận được hàng, lưu xe chờ tại kho khách: ${fullReason}`,
    clientActionId: actionId,
  });

  return {
    success: true,
    code: "MSG47",
    order_status: "DELIVERY_WAITING",
    message:
      "Đã ghi nhận xe chờ giao tại kho khách và thông báo cho Điều phối viên. Miễn phí chờ đến 17:00; khi khách sẵn sàng nhận hàng, bạn bấm Bắt đầu dỡ hàng để hoàn tất.",
  };
};

// ==========================================
// 9. PROPOSE EXTRA FEE
// ==========================================

const CANONICAL_EXTRA_FEE_MAP = {
  SURCHARGE: "SURCHARGE",
  WAITING: "WAITING",
  COLLECTION_ON_BEHALF: "COLLECTION_ON_BEHALF",
  "Bốc xếp thêm": "SURCHARGE",
  "Nâng hạ": "SURCHARGE",
  "Trả kho thay khách": "COLLECTION_ON_BEHALF",
};

const proposeExtraFee = async (userId, tripId, feeData) => {
  const { order_id = null, fee_type, amount, reason, photo_url } = feeData;

  const trimmedType = String(fee_type || "").trim();
  const normalizedUpper = trimmedType.toUpperCase();
  const canonicalFeeType =
    CANONICAL_EXTRA_FEE_MAP[normalizedUpper] ||
    CANONICAL_EXTRA_FEE_MAP[trimmedType] ||
    null;

  if (!canonicalFeeType) {
    const error = new Error(
      "Loại phụ phí không hợp lệ. Chỉ chấp nhận: SURCHARGE, WAITING, COLLECTION_ON_BEHALF (hoặc Bốc xếp thêm, Nâng hạ, Trả kho thay khách)",
    );
    error.statusCode = 400;
    throw error;
  }

  // parseInt("12abc") = 12 và parseInt("1.500.000") = 1 → đọc nguyên chuỗi, có trần mỗi khoản
  const parsedAmount = parseExtraFeeAmount(amount);

  if (typeof reason !== "string" || !reason.trim()) {
    const error = new Error("Vui lòng nhập lý do phát sinh phụ phí");
    error.statusCode = 400;
    throw error;
  }

  if (typeof photo_url === "string" && !photo_url.trim()) {
    const error = new Error("Vui lòng chụp/tải ảnh chứng từ phụ phí");
    error.statusCode = 400;
    throw error;
  }
  assertFeePhoto(photo_url);

  const profile = await getMyProfile(userId);
  const trip = await driverModel.getTripDetail(tripId, profile.id, { requireActive: true });
  if (!trip) {
    const error = new Error(
      "Chuyến xe không tồn tại hoặc không thuộc quyền phụ trách",
    );
    error.statusCode = 404;
    throw error;
  }

  const resolvedFeePhoto = await cloudinaryService.uploadDataUriIfNeeded(
    photo_url.trim(),
    `nexlog/trips/${tripId}/extra-fees`,
  );

  // Chỉ gắn phụ phí vào đơn thuộc chính chuyến này
  const tripOrderIds = [...new Set((trip.stops || []).map((s) => s.order_id).filter(Boolean).map(String))];
  let resolvedOrderId = tripOrderIds.length > 0 ? Number(tripOrderIds[0]) : null;
  if (order_id !== null && order_id !== undefined && order_id !== "") {
    const requested = String(order_id).trim();
    if (!/^\d+$/.test(requested) || !tripOrderIds.includes(String(Number(requested)))) {
      const error = new Error("Đơn hàng được chọn không thuộc chuyến xe này.");
      error.statusCode = 400;
      throw error;
    }
    resolvedOrderId = Number(requested);
  }

  const newFee = await driverModel.createProposedExtraFee({
    tripId,
    orderId: resolvedOrderId,
    feeType: canonicalFeeType,
    amount: parsedAmount,
    reason: trimmedType !== canonicalFeeType
      ? `[${trimmedType}] ${reason.trim()}`.slice(0, 255)
      : reason.trim().slice(0, 255),
    photoUrl: resolvedFeePhoto,
    recordedBy: userId,
  });

  // Thông báo cho Điều phối viên
  const driverName =
    profile.user?.full_name || profile.user?.username || "Tài xế";
  const orderLabel = order_id ? `đơn #${order_id}` : `chuyến ${trip.trip_code}`;
  const formattedAmount = `${parsedAmount.toLocaleString("vi-VN")} đ`;

  if (trip.created_by) {
    await driverModel.createSystemNotification({
      userAccountId: trip.created_by,
      targetType: "TRIP",
      targetId: tripId,
      message: `Tài xế ${driverName} đề xuất phí ${fee_type} ${formattedAmount} cho ${orderLabel}. Hãy xác nhận hoặc từ chối.`,
    });
  }

  await driverModel.logDriverActivity({
    actorId: userId,
    actorType: "DRIVER",
    action: "PROPOSE_EXTRA_FEE",
    targetType: "TRIP",
    targetId: tripId,
    reason: `Tài xế đề xuất phụ phí: ${fee_type} ${formattedAmount}`,
  });

  return {
    success: true,
    message: `Đã gửi đề xuất phụ phí ${fee_type} ${formattedAmount}. Vui lòng chờ Điều phối viên xác nhận.`,
    extraFee: newFee,
  };
};

// ==========================================
// 7B. REPORT CUSTOMS HOLD AT PICKUP (BF-03)
// ==========================================

const reportCustomsHold = async (userId, tripId, stopId, holdData = {}) => {
  const { reason = "", photo_url = null } = holdData;
  const cleanReason =
    String(reason || "").trim() ||
    "Hàng hóa chưa hoàn tất thủ tục thông quan tại điểm lấy hàng, kho chưa cho phép xuất bãi.";

  const profile = await getMyProfile(userId);
  const trip = await driverModel.getTripDetail(tripId, profile.id, { requireActive: true });
  if (!trip) {
    const error = new Error("Không tìm thấy chuyến xe hoặc bạn không được phân công.");
    error.statusCode = 404;
    throw error;
  }

  const stop = (trip.stops || []).find((s) => s.id === stopId);
  if (!stop) {
    const error = new Error("Không tìm thấy điểm dừng trên chuyến xe.");
    error.statusCode = 404;
    throw error;
  }

  if (!stop.order_id) {
    const error = new Error("Điểm dừng không gắn với đơn hàng hợp lệ.");
    error.statusCode = 400;
    throw error;
  }

  // Chưa thông quan chỉ xảy ra tại điểm lấy hàng (kho / cảng chưa cho xuất bãi)
  if (!isPickupStop(stop)) {
    const error = new Error("Chỉ báo hàng chưa thông quan tại điểm lấy hàng.");
    error.statusCode = 400;
    throw error;
  }

  const bigOrderId = BigInt(stop.order_id);
  const orderBefore = await prisma.orders.findUnique({
    where: { id: bigOrderId },
    select: { status: true, is_closed: true },
  });
  const orderStatusKey = String(orderBefore?.status || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  if (!orderBefore || orderBefore.is_closed || CUSTOMS_REPORT_BLOCKED_STATUSES.includes(orderStatusKey)) {
    const error = new Error("Đơn hàng đã giao, đã đóng hoặc đã huỷ nên không thể báo chưa thông quan.");
    error.statusCode = 400;
    throw error;
  }

  let resolvedPhoto = null;
  if (photo_url && String(photo_url).trim()) {
    resolvedPhoto = await cloudinaryService.uploadDataUriIfNeeded(
      String(photo_url).trim(),
      `nexlog/trips/${tripId}/customs-hold`,
    );
  }

  const now = new Date();
  // Chỉ ghi khi trạng thái chưa đổi sang đã giao / đóng trong lúc xử lý
  const moved = await prisma.orders.updateMany({
    where: { id: bigOrderId, status: orderBefore.status, is_closed: false },
    data: {
      status: "CUSTOMS_HOLD",
      updated_at: now,
    },
  });
  if (moved.count === 0) {
    const error = new Error("Trạng thái đơn vừa thay đổi, vui lòng tải lại chuyến.");
    error.statusCode = 409;
    throw error;
  }
  const orderRow = await prisma.orders.findUnique({
    where: { id: bigOrderId },
    select: {
      id: true,
      order_code: true,
      responsible_dispatcher_id: true,
    },
  });

  const { saveOrderMeta, recordOrderStatusHistory } = require("../orderHelperService");
  await recordOrderStatusHistory(orderRow.id, "CUSTOMS_HOLD", userId);

  await saveOrderMeta(
    Number(orderRow.id),
    {
      customs_hold_reason: cleanReason,
      customs_hold_photo: resolvedPhoto,
      customs_hold_at: now.toISOString(),
      customs_hold_reported_by_driver: true,
    },
    userId,
  );

  await prisma.order_notes
    .create({
      data: {
        order_id: bigOrderId,
        content: `[TÀI XẾ BÁO CHƯA THÔNG QUAN] ${cleanReason}`.slice(0, 480),
        created_by: BigInt(userId),
      },
    })
    .catch(() => {});

  const driverName =
    profile.user?.full_name || profile.user?.username || "Tài xế";
  const notifyUserIds = new Set();
  if (orderRow.responsible_dispatcher_id) {
    notifyUserIds.add(Number(orderRow.responsible_dispatcher_id));
  }
  if (trip.created_by) {
    notifyUserIds.add(Number(trip.created_by));
  }
  if (notifyUserIds.size === 0) {
    const dispatchers = await prisma.users
      .findMany({
        where: { role_id: 3n, status: { in: ["ACTIVE", "Active"] } },
        select: { id: true },
      })
      .catch(() => []);
    dispatchers.forEach((d) => notifyUserIds.add(Number(d.id)));
  }

  for (const dispId of notifyUserIds) {
    await driverModel
      .createSystemNotification({
        userAccountId: dispId,
        targetType: "ORDER",
        targetId: Number(orderRow.id),
        message: `[CHỜ THÔNG QUAN] Tài xế ${driverName} báo đơn ${orderRow.order_code} (chuyến ${trip.trip_code}) chưa được thông quan tại điểm lấy hàng. Xe & tài xế đang chờ tại điểm lấy (free đến 17:00). Lý do: ${cleanReason}`,
      })
      .catch(() => {});
  }

  await driverModel.logDriverActivity({
    actorId: userId,
    actorType: "DRIVER",
    action: "REPORT_CUSTOMS_HOLD",
    targetType: "ORDER",
    targetId: Number(orderRow.id),
    reason: `Báo hàng chưa thông quan: ${cleanReason}`,
  });

  return {
    success: true,
    message: `Đã ghi nhận đơn ${orderRow.order_code} đang chờ thông quan tại điểm lấy hàng và thông báo cho Điều phối viên. Miễn phí chờ đến 17:00!`,
    order_status: "CUSTOMS_HOLD",
    photo_url: resolvedPhoto,
  };
};

module.exports = {
  reportIncident,
  reportCustomerRefusal,
  reportCustomsHold,
  proposeExtraFee,
};
