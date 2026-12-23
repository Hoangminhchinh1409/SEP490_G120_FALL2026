const prisma = require("../../config/prisma");
const { serializePrisma, toBigInt } = require("../../utils/prismaHelper");

// ==========================================
// 6. INCIDENTS (BF-04 & UC-32)
// ==========================================

const createIncident = async ({
  tripId,
  tripStopId = null,
  reportedBy,
  type = "Other",
  description,
  photos = null,
  incidentLat = null,
  incidentLng = null,
}) => {
  const now = new Date();
  const normalizedPhotos = Array.isArray(photos)
    ? photos.filter(Boolean)
    : typeof photos === "string" && photos.trim()
      ? [photos.trim()]
      : [];

  const parsedLat =
    incidentLat !== null && incidentLat !== undefined && incidentLat !== "" && Number.isFinite(Number(incidentLat))
      ? Number(incidentLat)
      : null;
  const parsedLng =
    incidentLng !== null && incidentLng !== undefined && incidentLng !== "" && Number.isFinite(Number(incidentLng))
      ? Number(incidentLng)
      : null;

  const created = await prisma.incidents.create({
    data: {
      trip_id: toBigInt(tripId),
      trip_stop_id: toBigInt(tripStopId),
      reported_by: toBigInt(reportedBy),
      type,
      status: "Reported",
      description: String(description || "").slice(0, 500),
      photos: normalizedPhotos,
      incident_lat: parsedLat,
      incident_lng: parsedLng,
      reported_time: now,
      created_at: now,
      updated_at: now,
    },
    select: {
      id: true,
      trip_id: true,
      trip_stop_id: true,
      type: true,
      description: true,
      photos: true,
      fault: true,
      status: true,
      reported_by: true,
      reported_time: true,
      incident_lat: true,
      incident_lng: true,
      created_at: true,
      updated_at: true,
    },
  });
  const serializedCreated = serializePrisma(created);
  return {
    ...serializedCreated,
    incident_lat: serializedCreated.incident_lat !== null && serializedCreated.incident_lat !== undefined ? Number(serializedCreated.incident_lat) : null,
    incident_lng: serializedCreated.incident_lng !== null && serializedCreated.incident_lng !== undefined ? Number(serializedCreated.incident_lng) : null,
  };
};

// ==========================================
// 9. CUSTOMER REFUSAL (BR-57)
// ==========================================

const updateOrderRefusal = async (orderId, { reason, photoUrl, changedBy = null }) => {
  const bigOrderId = toBigInt(orderId);
  // Khách chưa nhận được hàng tại kho khách -> chuyển DELIVERY_WAITING, xe & tài xế chờ tại kho khách tới khi giao xong
  const updated = await prisma.orders.update({
    where: { id: bigOrderId },
    data: {
      status: "DELIVERY_WAITING",
      is_closed: false,
      refusal_reason: reason,
      refusal_photo: photoUrl,
      updated_at: new Date(),
    },
    select: {
      id: true,
      order_code: true,
      status: true,
      is_closed: true,
      refusal_reason: true,
      refusal_photo: true,
    },
  });

  try {
    await prisma.order_status_history.create({
      data: {
        order_id: bigOrderId,
        status: "DELIVERY_WAITING",
        changed_by: toBigInt(changedBy),
      },
    });
  } catch (hErr) {
    console.warn("order_status_history insert warning:", hErr.message);
  }

  return serializePrisma(updated);
};

const closeRefusedOrderAtWarehouse = async (
  orderId,
  { warehouseName = "Kho ALS", changedBy = null } = {}
) => {
  const bigOrderId = toBigInt(orderId);
  const now = new Date();
  const updated = await prisma.orders.update({
    where: { id: bigOrderId },
    data: {
      status: "STORED_IN_WAREHOUSE",
      is_closed: false,
      warehouse_name: warehouseName,
      updated_at: now,
    },
    select: {
      id: true,
      order_code: true,
      status: true,
      is_closed: true,
      warehouse_name: true,
      refusal_reason: true,
      refusal_photo: true,
    },
  });

  try {
    await prisma.order_status_history.create({
      data: {
        order_id: bigOrderId,
        status: "STORED_IN_WAREHOUSE",
        changed_by: changedBy ? toBigInt(changedBy) : null,
      },
    });
  } catch (histErr) {
    console.warn("closeRefusedOrderAtWarehouse history warning:", histErr.message);
  }

  try {
    await prisma.order_notes.create({
      data: {
        order_id: bigOrderId,
        content: `[ĐÃ HẠ HÀNG LƯU KHO ALS] Hàng bị từ chối đã được dỡ xuống lưu giữ tại ${warehouseName} (STORED_IN_WAREHOUSE), sẵn sàng lên lịch giao lại (BF-02).`,
        created_by: toBigInt(changedBy) || 1n,
      },
    });
  } catch (noteErr) {
    console.warn("closeRefusedOrderAtWarehouse order_notes warning:", noteErr.message);
  }

  return serializePrisma(updated);
};

// ==========================================
// 10. EXTRA FEES (BR-30, MSG85)
// ==========================================

const createProposedExtraFee = async ({
  tripId,
  orderId = null,
  feeType,
  amount,
  reason,
  photoUrl,
  recordedBy,
}) => {
  const created = await prisma.extra_fees.create({
    data: {
      trip_id: toBigInt(tripId),
      order_id: toBigInt(orderId),
      fee_type: feeType,
      amount: BigInt(parseInt(amount, 10)),
      reason,
      photo_url: photoUrl,
      status: "Proposed",
      source: "Driver",
      suggested_by_system: false,
      recorded_by: toBigInt(recordedBy),
      created_at: new Date(),
    },
  });
  return serializePrisma(created);
};

module.exports = {
  createIncident,
  updateOrderRefusal,
  closeRefusedOrderAtWarehouse,
  createProposedExtraFee,
};
