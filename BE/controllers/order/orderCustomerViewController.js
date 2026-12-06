const prisma = require("../../config/prisma");
const { serializePrisma } = require("../../utils/prismaHelper");
const { parseOrderMeta } = require("../../services/orderHelperService");
const claimService = require("../../services/claimService");
const {
  verifyPublicCaptcha,
  signPublicToken,
  verifyPublicToken,
} = require("./orderPublicCaptchaController");
// Gọi qua object module (không destructure) để test stub được hàm gửi mail
const emailService = require("../../services/emailService");

// Vé gửi link theo dõi: cấp sau khi tra cứu nhanh qua captcha + 2FA, chỉ chứa id đơn, hết hạn sau 10 phút
const TRACKING_LINK_PURPOSE = "PUBLIC_TRACKING_LINK";
const TRACKING_LINK_TTL_MS = 10 * 60 * 1000;
const TRACKING_LINK_COOLDOWN_MS = 2 * 60 * 1000;
const trackingLinkLastSentAt = new Map(); // orderId -> thời điểm gửi gần nhất (chặn spam hộp thư khách)

// Email đã lưu của khách trong đơn — link chỉ gửi tới địa chỉ này, không gửi tới địa chỉ người tra cứu nhập
const getRegisteredOrderEmail = (order, meta = {}) => {
  const email = String(order?.customers?.email || meta.customer_email || "").trim();
  return email.includes("@") ? email : null;
};

// "vuxtrung@gmail.com" -> "vu*****g@gmail.com"
const maskEmail = (email) => {
  const [local, domain] = String(email || "").split("@");
  if (!local || !domain) return null;
  const head = local.slice(0, Math.min(2, local.length - 1));
  const tail = local.length > 3 ? local.slice(-1) : "";
  return `${head}${"*".repeat(Math.max(3, local.length - head.length - tail.length))}${tail}@${domain}`;
};
const {
  orderRelationInclude,
  mapOrderWithRelations,
  INCIDENT_TYPE_LABELS,
  formatDisplayDateTime,
} = require("./orderQueryFormatter");

// Tổng giá trị khai báo các dòng hàng; null khi không dòng nào khai báo
const sumDeclaredValue = (cargosList = []) => {
  const values = cargosList
    .map((c) => c?.declared_value)
    .filter((v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)))
    .map(Number);
  const total = values.reduce((sum, v) => sum + v, 0);
  return values.length > 0 && total > 0 ? total : null;
};

const resolveOrderIdFromIncidentToken = async (cleanToken) => {
  const incMatch = /^INC-(\d+)$/i.exec(cleanToken);
  if (!incMatch) return null;
  const incidentId = Number(incMatch[1]);
  if (!Number.isFinite(incidentId) || incidentId <= 0) return null;

  const claim = await prisma.compensation_claims.findFirst({
    where: {
      incident_id: BigInt(incidentId),
      order_id: { not: null },
    },
    orderBy: { id: "desc" },
    select: { order_id: true },
  });

  if (claim?.order_id) return Number(claim.order_id);

  const inc = await prisma.incidents.findUnique({
    where: { id: BigInt(incidentId) },
    select: { trip_id: true },
  });

  if (!inc?.trip_id) return null;

  const stop = await prisma.trip_stops.findFirst({
    where: {
      trip_id: inc.trip_id,
      order_id: { not: null },
    },
    select: { order_id: true },
  });

  return stop?.order_id ? Number(stop.order_id) : null;
};

const resolveOrderIncidentAndEvidences = async (order, extraMeta) => {
  let incidentInfo = null;
  let sealImage = null;
  let podImage = null;
  let eta = extraMeta?.eta || null;

  try {
    const orderIdBigInt = BigInt(order.id);
    const [stopsRaw, claimsRaw, evidencesRaw] = await Promise.all([
      prisma.trip_stops.findMany({
        where: { order_id: orderIdBigInt },
        select: {
          id: true,
          trip_id: true,
          stop_type: true,
          planned_arrival: true,
          actual_arrival: true,
        },
      }),
      prisma.compensation_claims.findMany({
        where: { order_id: orderIdBigInt },
        orderBy: { id: "desc" },
        take: 1,
      }),
      prisma.delivery_evidences.findMany({
        where: { order_id: orderIdBigInt },
        orderBy: { id: "desc" },
        select: {
          id: true,
          type: true,
          file_link: true,
          seal_number: true,
          receiver_name: true,
          captured_time: true,
        },
      }),
    ]);

    const stops = serializePrisma(stopsRaw) || [];
    const claimRow = serializePrisma(claimsRaw?.[0]) || null;
    const evidences = serializePrisma(evidencesRaw) || [];

    evidences.forEach((ev) => {
      const evType = String(ev.type || "").toUpperCase();
      if (evType === "SEAL" && !sealImage && ev.file_link) {
        sealImage = ev.file_link;
      }
      if ((evType === "POD" || evType === "DELIVERY") && !podImage && ev.file_link) {
        podImage = ev.file_link;
      }
    });

    if (!eta && stops.length > 0) {
      const deliveryStop =
        stops.find((s) => String(s.stop_type || "").toUpperCase() === "DELIVERY") ||
        stops[stops.length - 1];
      eta = formatDisplayDateTime(
        deliveryStop?.actual_arrival || deliveryStop?.planned_arrival,
      );
    }

    let incidentRow = null;
    if (claimRow?.incident_id) {
      const incByClaim = await prisma.incidents.findUnique({
        where: { id: BigInt(claimRow.incident_id) },
      });
      incidentRow = serializePrisma(incByClaim) || null;
    }

    if (!incidentRow) {
      const tripIds = [...new Set(stops.map((s) => s.trip_id).filter(Boolean))];
      if (tripIds.length > 0) {
        const incByTrip = await prisma.incidents.findMany({
          where: { trip_id: { in: tripIds.map((tId) => BigInt(tId)) } },
          orderBy: { id: "desc" },
          take: 1,
        });
        incidentRow = serializePrisma(incByTrip?.[0]) || null;
      }
    }

    const incidentId = incidentRow?.id || claimRow?.incident_id || null;
    if (incidentRow || claimRow) {
      let incLogs = [];
      if (incidentId) {
        const logsRaw = await prisma.activity_logs.findMany({
          where: {
            target_type: "INCIDENT",
            target_id: BigInt(incidentId),
          },
          select: {
            action: true,
            changes: true,
            reason: true,
            created_time: true,
          },
          orderBy: { id: "desc" },
          take: 10,
        });
        incLogs = serializePrisma(logsRaw) || [];
      }

      const closeLog = incLogs.find(
        (l) =>
          l.action === "CLOSE_INCIDENT_CASE_DONE" ||
          l.action === "RECORD_INCIDENT_PAYMENT",
      );
      const approveLog = incLogs.find((l) => l.action === "APPROVE_INCIDENT_COMPENSATION");
      const rejectLog = incLogs.find((l) => l.action === "REJECT_INCIDENT_COMPENSATION");

      const rawStatusUpper = String(incidentRow?.status || "").toUpperCase();
      const claimStatusUpper = String(claimRow?.status || "").toUpperCase();

      const isRejected =
        claimStatusUpper === "REJECTED" ||
        claimStatusUpper === "CLOSED_REJECTED" ||
        Boolean(claimRow?.rejection_reason) ||
        Boolean(incidentRow?.rejection_reason) ||
        Boolean(rejectLog) ||
        rawStatusUpper === "REJECTED" ||
        Boolean(
          incidentRow?.resolution_note &&
            incidentRow.resolution_note.includes("Từ chối bồi thường"),
        );

      const isPaid =
        !isRejected &&
        (claimStatusUpper === "PAID" || rawStatusUpper === "PAID");

      const isDone =
        !isRejected &&
        !isPaid &&
        (claimStatusUpper === "CLOSED_COMPENSATED" ||
          (["DONE", "RESOLVED", "CLOSED"].includes(rawStatusUpper) &&
            claimStatusUpper !== "APPROVED" &&
            claimStatusUpper !== "PAID" &&
            claimStatusUpper !== "PENDING"));
      const isApproved =
        !isRejected &&
        !isDone &&
        !isPaid &&
        (rawStatusUpper === "APPROVED" ||
          claimStatusUpper === "APPROVED" ||
          Boolean(approveLog));

      const rawPaymentProofUrl =
        isPaid || isDone
          ? claimRow?.payment_proof_url ||
            incidentRow?.payment_proof_url ||
            closeLog?.changes?.payment_proof_url ||
            null
          : null;

      const txSourceText = `${closeLog?.changes?.close_note || ""} ${claimRow?.review_comment || ""} ${incidentRow?.resolution_note || ""}`;
      const txMatch = txSourceText.match(/Mã GD:\s*([A-Za-z0-9_-]+)/i);
      const transactionCode =
        claimRow?.transaction_code ||
        closeLog?.changes?.transaction_code ||
        (txMatch ? txMatch[1] : null);

      const noteAmountMatch =
        typeof incidentRow?.resolution_note === "string"
          ? incidentRow.resolution_note.match(/([\d.,]+)\s*(?:VNĐ|đ)/i)
          : null;
      const parsedNoteAmount = noteAmountMatch
        ? Number(noteAmountMatch[1].replace(/[.,]/g, ""))
        : 0;

      const compensationAmount = isRejected
        ? 0
        : Number(
            claimRow?.approved_amount ||
              incidentRow?.approved_compensation_amount ||
              closeLog?.changes?.approved_amount ||
              approveLog?.changes?.approved_compensation_amount ||
              (claimStatusUpper === "APPROVED" || claimStatusUpper === "PAID" || claimStatusUpper === "CLOSED_COMPENSATED" || isDone
                ? claimRow?.amount
                : 0) ||
              (parsedNoteAmount >= 1000 ? parsedNoteAmount : 0) ||
              0,
          );

      const dateMatch = txSourceText.match(
        /ngày\s*(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})/i,
      );
      const paymentDate = claimRow?.payment_date
        ? new Date(claimRow.payment_date).toISOString().split("T")[0]
        : closeLog?.changes?.payment_date || (dateMatch ? dateMatch[1] : null);

      const publicStatus = isRejected
        ? "REJECTED"
        : isDone
          ? "DONE"
          : isPaid
            ? "PAID"
            : isApproved
              ? "APPROVED"
              : "PENDING_APPROVAL";

      incidentInfo = {
        has_incident: true,
        id: incidentId,
        code: incidentId
          ? `INC-${String(incidentId).padStart(3, "0")}`
          : `CLM-${String(claimRow.id).padStart(4, "0")}`,
        type: incidentRow?.type || "OTHER",
        type_display:
          INCIDENT_TYPE_LABELS[incidentRow?.type] ||
          incidentRow?.type ||
          "Sự cố vận chuyển hàng hóa",
        description: incidentRow?.description || claimRow?.reason || null,
        status: publicStatus,
        compensation_amount: compensationAmount,
        clause_ref:
          incidentRow?.contract_clause_ref ||
          claimRow?.contract_clause_ref ||
          approveLog?.changes?.contract_clause_ref ||
          rejectLog?.changes?.contract_clause_ref ||
          (isRejected
            ? "Điều 4.2 - Miễn trừ trách nhiệm theo Hợp đồng"
            : "Điều 8.2 - Bồi thường thiệt hại hàng hóa (HĐVC)"),
        resolution_note:
          incidentRow?.resolution_note || claimRow?.review_comment || null,
        rejection_reason: isRejected
          ? incidentRow?.rejection_reason ||
            claimRow?.rejection_reason ||
            rejectLog?.reason ||
            claimRow?.review_comment ||
            incidentRow?.resolution_note ||
            "Không đủ điều kiện bồi thường theo hợp đồng vận chuyển."
          : null,
        transaction_code: transactionCode || null,
        payment_date: paymentDate || null,
        payment_proof_url: rawPaymentProofUrl || null,
        hotline: incidentRow?.contact_hotline || claimRow?.contact_hotline || "1900 1234",
      };
    }
  } catch (extraErr) {
    console.warn("resolveOrderIncidentAndEvidences warning:", extraErr.message);
  }

  return {
    incident: incidentInfo,
    seal_image: sealImage,
    pod_image: podImage,
    eta: eta || formatDisplayDateTime(order.created_at),
  };
};

// 4.1. API CHO KHÁCH HÀNG: LẤY CHI TIẾT ĐƠN HÀNG QUA TRACKING TOKEN (PUBLIC)
const getOrderByToken = async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) {
      return res.status(400).json({ message: "Thiếu tracking token" });
    }

    const cleanToken = (token || "").trim();
    const viewMode = String(req.query?.view || "tracking").trim().toLowerCase();
    const isPortalView = viewMode === "portal";

    // BR-24: Chỉ truy vấn bằng tracking_token ngẫu nhiên không đoán được
    const rawOrder = await prisma.orders.findFirst({
      where: { tracking_token: cleanToken },
      include: orderRelationInclude,
    });

    if (!rawOrder) {
      return res.status(404).json({
        message: "Không tìm thấy thông tin đơn hàng hoặc đường link đã hết hạn.",
        code: "MSG20",
      });
    }

    const order = mapOrderWithRelations(rawOrder);
    const extraMeta = parseOrderMeta(order);
    let splitIntoOrders = Array.isArray(extraMeta.split_into_orders)
      ? extraMeta.split_into_orders
      : [];
    if (splitIntoOrders.length > 0) {
      const childCodes = splitIntoOrders.map((c) => c?.order_code).filter(Boolean);
      const childRows = childCodes.length > 0
        ? await prisma.orders.findMany({
            where: { order_code: { in: childCodes } },
            select: {
              id: true,
              order_code: true,
              tracking_token: true,
              status: true,
              truck_type_requested: true,
              agreed_price: true,
            },
          })
        : [];
      const childByCode = new Map(
        (serializePrisma(childRows) || []).map((r) => [r.order_code, r]),
      );
      splitIntoOrders = splitIntoOrders.map((item) => {
        const dbChild = childByCode.get(item.order_code);
        return {
          ...item,
          tracking_token: (dbChild?.tracking_token || item.tracking_token || "").trim() || null,
          status: dbChild?.status || item.status || null,
          vehicle_type: item.vehicle_type || dbChild?.truck_type_requested || null,
          agreed_price:
            dbChild?.agreed_price !== undefined && dbChild?.agreed_price !== null
              ? Number(dbChild.agreed_price)
              : item.agreed_price || 0,
        };
      });
    }
    // scope=documents: trang nộp chứng từ poll định kỳ, không cần sự cố / bồi thường → bỏ 6 query phụ
    const isDocumentsScope =
      String(req.query?.scope || "").trim().toLowerCase() === "documents";
    const [{ incident }, claimTracking] = isDocumentsScope
      ? [{ incident: null }, { claims: [], active_claim_id: null, has_open_claim: false, claim_block_reason: null, can_submit_claim: false, claim_window_days: null, claim_window_deadline: null, claim_window_expired: false }]
      : await Promise.all([
          resolveOrderIncidentAndEvidences(order, extraMeta),
          claimService.getOrderClaimsForTracking(order),
        ]);
    const cargosList = Array.isArray(order.order_cargos)
      ? order.order_cargos
      : order.order_cargos
        ? [order.order_cargos]
        : [];
    const cargoObj = cargosList[0] || {};
    const totalPackageCount =
      extraMeta.package_count !== undefined && extraMeta.package_count !== null
        ? Number(extraMeta.package_count)
        : cargosList.length > 0
          ? cargosList.reduce((sum, c) => sum + (parseInt(c.quantity, 10) || 1), 0)
          : order.package_count || 1;
    const totalActualWeight =
      extraMeta.weight !== undefined && extraMeta.weight !== null
        ? parseFloat(extraMeta.weight)
        : cargosList.length > 0
          ? cargosList.reduce((sum, c) => sum + (parseFloat(c.actual_weight_kg) || 0), 0)
          : order.actual_weight_kg || 0;
    const totalChargeableWeight =
      extraMeta.chargeable !== undefined && extraMeta.chargeable !== null
        ? parseFloat(extraMeta.chargeable)
        : cargosList.length > 0
          ? cargosList.reduce(
              (sum, c) =>
                sum +
                (parseFloat(c.chargeable_weight_kg) ||
                  parseFloat(c.actual_weight_kg) ||
                  0),
              0,
            )
          : order.chargeable_weight_kg || totalActualWeight;
    const combinedCargoDesc =
      cargosList.length > 1
        ? cargosList
            .map((c) => c.cargo_name)
            .filter(Boolean)
            .join(", ")
        : cargoObj.cargo_name;

    const isDuplicateAirportDelivery =
      order.pickup_location_id === 1 &&
      order.delivery_location_id === 1 &&
      !extraMeta.delivery_address;

    const resolvedPickupAddr =
      extraMeta.pickup_address ||
      order.pickup_location?.address ||
      "Sân bay Quốc tế Nội Bài, Sóc Sơn, Hà Nội";

    const resolvedDeliveryAddr =
      extraMeta.delivery_address ||
      (isDuplicateAirportDelivery && order.customer?.registered_address
        ? order.customer.registered_address
        : null) ||
      order.delivery_location?.address ||
      "Bắc Ninh";

    const customerRequestedVehicle =
      extraMeta.customer_requested_vehicle ||
      extraMeta.vehicle_type_required ||
      order.truck_type_requested ||
      "TRUCK_2.5T";
    const proposedVehicleType =
      extraMeta.web_workflow?.proposed_vehicle_type ||
      extraMeta.proposed_vehicle_type ||
      order.truck_type_requested ||
      customerRequestedVehicle;

    const rawPickupLat = parseFloat(
      extraMeta.pickup_coords?.lat ?? order.pickup_location?.latitude ?? order.pickup_location?.lat
    );
    const rawPickupLng = parseFloat(
      extraMeta.pickup_coords?.lng ?? order.pickup_location?.longitude ?? order.pickup_location?.lng
    );
    const resolvedPickupCoords =
      Number.isFinite(rawPickupLat) && Number.isFinite(rawPickupLng)
        ? { lat: rawPickupLat, lng: rawPickupLng }
        : null;

    const rawDeliveryLat = parseFloat(
      extraMeta.delivery_coords?.lat ??
        (!isDuplicateAirportDelivery
          ? order.delivery_location?.latitude ?? order.delivery_location?.lat
          : null)
    );
    const rawDeliveryLng = parseFloat(
      extraMeta.delivery_coords?.lng ??
        (!isDuplicateAirportDelivery
          ? order.delivery_location?.longitude ?? order.delivery_location?.lng
          : null)
    );
    const resolvedDeliveryCoords =
      Number.isFinite(rawDeliveryLat) && Number.isFinite(rawDeliveryLng)
        ? { lat: rawDeliveryLat, lng: rawDeliveryLng }
        : null;

    const publicOrderPayload = {
      id: order.id,
      order_code: order.order_code,
      customer_name: order.customer?.company_name || order.receiver_name,
      cargo_description:
        combinedCargoDesc ||
        order.cargo_description ||
        "Hàng bách hóa / Linh kiện",
      package_count: totalPackageCount || 1,
      package_unit: cargoObj.unit || "Kiện",
      length_cm: parseFloat(cargoObj.length_cm) || 0,
      width_cm: parseFloat(cargoObj.width_cm) || 0,
      height_cm: parseFloat(cargoObj.height_cm) || 0,
      actual_weight_kg: totalActualWeight || 0,
      chargeable_weight_kg: totalChargeableWeight || 0,
      pickup_address: resolvedPickupAddr,
      delivery_address: resolvedDeliveryAddr,
      pickup_coords: resolvedPickupCoords,
      delivery_coords: resolvedDeliveryCoords,
      vehicle_type_required: proposedVehicleType,
      customer_requested_vehicle: customerRequestedVehicle,
      proposed_vehicle_type: proposedVehicleType,
      agreed_vehicle_type:
        extraMeta.web_workflow?.agreed_vehicle_type || proposedVehicleType,
      vehicle_analysis_note:
        extraMeta.web_workflow?.vehicle_analysis_note ||
        extraMeta.vehicle_analysis_note ||
        "",
      status: order.status,
      raw_status: order.status,
      is_closed: Boolean(order.is_closed),
      cancellation_reason: order.cancellation_reason || extraMeta.cancel_reason || null,
      cancel_reason: extraMeta.cancel_reason || order.cancellation_reason || null,
      split_into_orders: splitIntoOrders,
      order_type: order.order_type || "Import",
      refusal_reason: order.refusal_reason || extraMeta.refusal_reason || null,
      refusal_photo: order.refusal_photo || extraMeta.refusal_photo || null,
      warehouse_name: order.warehouse_name || extraMeta.warehouse_name || null,
      redirected_to_warehouse: Boolean(extraMeta.redirected_to_warehouse || order.warehouse_name),
      source: order.source,
      dispatcher_phone:
        extraMeta.dispatcher_phone ||
        order.responsible_dispatcher?.phone ||
        "0988 123 456",
      dispatcher_zalo:
        extraMeta.dispatcher_zalo ||
        order.responsible_dispatcher?.zalo_link ||
        (order.responsible_dispatcher?.phone
          ? `https://zalo.me/${order.responsible_dispatcher.phone.replace(/[^0-9]/g, "")}`
          : "https://zalo.me/0988123456"),
      dispatcher_name:
        extraMeta.dispatcher_name ||
        order.responsible_dispatcher?.full_name ||
        order.responsible_dispatcher?.username ||
        "Điều phối viên NEXLOG",
      tracking_token: (order.tracking_token || "").trim(),
      web_workflow: extraMeta.web_workflow || {
        stage: "WAITING_PRICE_CONFIRMATION",
      },
      items: extraMeta.items || null,
      user_note: extraMeta.user_note || null,
      vendor_name: order.vendor?.company_name || null,
      vendor_tracking: order.vendor_tracking_code || null,
      // Không trả file POD / biên bản từ chối của vendor ra trang công khai (BR-24, SRS 5.1 (6): "No photos")
      contract_uploaded: !!(
        extraMeta.contract_uploaded ||
        extraMeta.contract_file ||
        order.signed_order_contract_file ||
        extraMeta.web_workflow?.signed_contract
      ),
      contract_uploaded_at:
        extraMeta.contract_uploaded_at ||
        extraMeta.web_workflow?.signed_contract?.signed_at ||
        null,
      // Không trả ETA cho trang công khai (Report 1 FE-14; SRS 5.1 không có trường ETA)
      incident,
      claims: claimTracking.claims,
      active_claim_id: claimTracking.active_claim_id,
      has_open_claim: claimTracking.has_open_claim,
      claim_block_reason: claimTracking.claim_block_reason,
      can_submit_claim: claimTracking.can_submit_claim,
      claim_window_days: claimTracking.claim_window_days,
      claim_window_deadline: claimTracking.claim_window_deadline,
      claim_window_expired: claimTracking.claim_window_expired,
      // Giá trị hàng do khách tự khai — chỉ trả khi còn được khiếu nại, để form hiện mức bồi thường tối đa.
      // Không trả trần hợp đồng (SRS §3: trang công khai không hiện dữ liệu hợp đồng).
      claim_declared_value: claimTracking.can_submit_claim
        ? sumDeclaredValue(cargosList)
        : null,
    };

    if (isPortalView) {
      publicOrderPayload.agreed_price = order.agreed_price || 0;
      publicOrderPayload.contract_file =
        extraMeta.contract_file ||
        extraMeta.web_workflow?.signed_contract?.contract_file ||
        null;
      publicOrderPayload.contract_custom_terms = extraMeta.contract_custom_terms || [];
      publicOrderPayload.contract_details =
        extraMeta.contract_details || extraMeta.web_workflow?.contract_details || null;
      publicOrderPayload.contract_hardcopy_received = Boolean(extraMeta.contract_hardcopy_received);
      publicOrderPayload.contract_hardcopy_received_at = extraMeta.contract_hardcopy_received_at || null;
      publicOrderPayload.contract_sent_email_at = extraMeta.contract_sent_email_at || null;
      publicOrderPayload.parent_order_code = extraMeta.parent_order_code || null;
    } else {
      // Trang tracking công khai: không lộ giá và không có ảnh (BR-24; SRS 5.1, IV.2.5)
      if (publicOrderPayload.web_workflow && typeof publicOrderPayload.web_workflow === "object") {
        const { agreed_price: _price, adjustment_reason: _reason, ...safeWorkflow } =
          publicOrderPayload.web_workflow;
        publicOrderPayload.web_workflow = safeWorkflow;
      }
      publicOrderPayload.refusal_photo = null;
    }

    return res.json({ order: publicOrderPayload });
  } catch (err) {
    console.error("getOrderByToken Error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

/**
 * 4.2. TRA CỨU NHANH ĐƠN HÀNG TẠI TRANG CHỦ VỚI XÁC THỰC 2 YẾU TỐ (Mã đơn + SĐT/Email - UC-01, BR-24)
 * Chỉ trả trạng thái hiện tại và mốc vận chuyển, tuyệt đối không trả giá cước, MST, ảnh seal/POD.
 */
// Mốc công khai theo SRS 5.1 (2): Đã nhận đơn, Đã gán xe, Đã lấy hàng, Đã giao / Không nhận được.
// Bổ sung ngoài SRS (quyết định 02/12/2026): mốc "Đang giao hàng" khi xe rời điểm lấy hàng (IN_TRANSIT).
// IN_TRANSIT có thể được ghi lại khi xe tới điểm giao — chỉ lấy lần đầu (gộp theo nhãn bên dưới).
const PUBLIC_MILESTONE_LABELS = {
  DRAFT: "Đã nhận đơn",
  CONFIRMED: "Đã nhận đơn",
  READY_FOR_PLANNING: "Đã nhận đơn",
  ASSIGNED: "Đã gán xe",
  ACCEPTED: "Đã gán xe",
  HANDED_OVER_VENDOR: "Đã gán xe",
  PICKED_UP: "Đã lấy hàng",
  IN_TRANSIT: "Đang giao hàng",
  DELIVERED: "Đã giao hàng",
  DELIVERED_EXCEPTION: "Không nhận được",
  CANCELLED: "Đã hủy",
};

// Thứ tự mốc hiển thị cho khách; mốc cuối đổi thành "Không nhận được" khi đơn bị từ chối nhận
const PUBLIC_TIMELINE_STEPS = ["Đã nhận đơn", "Đã gán xe", "Đã lấy hàng", "Đang giao hàng", "Đã giao hàng"];

/** Mốc đã đạt (theo thời gian, mỗi nhãn lấy lần đầu) từ order_status_history */
const buildPublicMilestones = (history = []) => {
  const milestones = [];
  for (const h of history) {
    const label = PUBLIC_MILESTONE_LABELS[String(h.status || "").toUpperCase()];
    if (!label || milestones.some((m) => m.label === label)) continue;
    milestones.push({ label, time: h.changed_at });
  }
  return milestones;
};

/**
 * Đủ 5 mốc kèm cờ done/time, dùng cho email. Mốc nằm trước mốc đã đạt xa nhất coi như đã qua
 * (đơn cũ có thể thiếu một dòng lịch sử ở giữa) — khi đó không có giờ.
 */
const buildPublicTimeline = (milestones = []) => {
  const byLabel = new Map(milestones.map((m) => [m.label, m.time]));
  const steps = PUBLIC_TIMELINE_STEPS.map((label, idx) => {
    const finalLabel =
      idx === PUBLIC_TIMELINE_STEPS.length - 1 && byLabel.has("Không nhận được") ? "Không nhận được" : label;
    return { label: finalLabel, time: byLabel.get(finalLabel) || null, done: byLabel.has(finalLabel) };
  });
  const furthest = steps.reduce((acc, s, i) => (s.done ? i : acc), -1);
  return steps.map((s, i) => ({ ...s, done: s.done || i < furthest }));
};

const PUBLIC_STATUS_LABELS = {
  ...PUBLIC_MILESTONE_LABELS,
  HANDED_OVER_VENDOR: "Đã giao nhà xe đối tác",
};

const publicQuickLookupOrder = async (req, res) => {
  try {
    const rawCode = String(req.body?.order_code || "").trim().toUpperCase();
    const rawContact = String(req.body?.contact || "").trim();
    const { captcha_code, captcha_token } = req.body || {};

    if (!rawCode || !rawContact) {
      return res.status(400).json({
        message: "Vui lòng nhập đầy đủ Mã đơn hàng và SĐT hoặc Email khách hàng.",
        code: "MSG01",
      });
    }

    if (!verifyPublicCaptcha(captcha_code, captcha_token)) {
      return res.status(400).json({
        message:
          "Mã xác thực (Captcha) không chính xác hoặc đã hết hạn. Vui lòng thử lại.",
      });
    }

    const rawOrder = await prisma.orders.findFirst({
      where: { order_code: rawCode },
      select: {
        id: true,
        order_code: true,
        status: true,
        order_type: true,
        is_closed: true,
        receiver_phone: true,
        updated_at: true,
        created_at: true,
        vendor_id: true,
        vendor_tracking_code: true,
        locations_orders_pickup_location_idTolocations: {
          select: { name: true, address: true, latitude: true, longitude: true },
        },
        locations_orders_delivery_location_idTolocations: {
          select: { name: true, address: true, latitude: true, longitude: true },
        },
        customers: { select: { phone: true, email: true } },
        vendors: { select: { company_name: true } },
        order_status_history: {
          orderBy: { changed_at: "asc" },
          select: { status: true, changed_at: true },
        },
        order_notes: {
          orderBy: { id: "asc" },
          select: { content: true, created_at: true },
        },
      },
    });

    if (!rawOrder) {
      return res.status(404).json({
        message: "Không tìm thấy đơn hàng hoặc thông tin liên hệ không khớp.",
        code: "MSG20",
      });
    }

    const meta = parseOrderMeta(rawOrder);
    const contactLower = rawContact.toLowerCase();
    const contactDigits = rawContact.replace(/[^0-9]/g, "");

    const candidateEmails = [
      rawOrder.customers?.email,
      meta.customer_email,
    ]
      .filter(Boolean)
      .map((e) => String(e).trim().toLowerCase());

    const candidatePhones = [
      rawOrder.customers?.phone,
      rawOrder.receiver_phone,
    ]
      .filter(Boolean)
      .map((p) => String(p).replace(/[^0-9]/g, ""));

    const emailMatched = contactLower.includes("@") && candidateEmails.includes(contactLower);
    const phoneMatched = contactDigits.length >= 9 && candidatePhones.includes(contactDigits);

    if (!emailMatched && !phoneMatched) {
      return res.status(404).json({
        message: "Không tìm thấy đơn hàng hoặc thông tin liên hệ không khớp.",
        code: "MSG20",
      });
    }

    // Chỉ trả mốc hành trình dạng chữ thường dùng (BR-24, SRS IV.2.1), gộp các trạng thái cùng mốc
    const milestones = buildPublicMilestones(rawOrder.order_status_history || []);

    // Đơn đã giao, còn hạn khiếu nại → cho phép yêu cầu gửi link trang theo dõi (có ô khiếu nại) về email đã lưu.
    // Không trả link/token ở đây (SRS §3: tra cứu Home không hiện ô khiếu nại).
    let claimLink = null;
    const looksDelivered =
      Boolean(rawOrder.is_closed) || /DELIVER|COMPLET|CLOSED/i.test(String(rawOrder.status || ""));
    const claimWindow = looksDelivered
      ? await claimService.getOrderClaimsForTracking(rawOrder)
      : { can_submit_claim: false };
    // Còn được gửi khiếu nại, hoặc đang có hồ sơ mở (để bổ sung / xác nhận nhận tiền)
    if (claimWindow.can_submit_claim || claimWindow.has_open_claim) {
      const registeredEmail = getRegisteredOrderEmail(rawOrder, meta);
      claimLink = registeredEmail
        ? {
            available: true,
            email_hint: maskEmail(registeredEmail),
            claim_window_deadline: claimWindow.claim_window_deadline,
            ticket: signPublicToken(
              { purpose: TRACKING_LINK_PURPOSE, o: String(rawOrder.id) },
              TRACKING_LINK_TTL_MS,
            ),
          }
        : { available: false, reason: "NO_EMAIL" };
    }

    const pLoc = rawOrder.locations_orders_pickup_location_idTolocations || null;
    const dLoc = rawOrder.locations_orders_delivery_location_idTolocations || null;
    const lookupPickupAddress =
      meta.pickup_address || pLoc?.address || pLoc?.name || "Kho ALS Cảng HKQT Nội Bài";
    const lookupDeliveryAddress =
      meta.delivery_address || dLoc?.address || dLoc?.name || "Điểm giao hàng";
    const pLat = parseFloat(meta.pickup_coords?.lat ?? pLoc?.latitude);
    const pLng = parseFloat(meta.pickup_coords?.lng ?? pLoc?.longitude);
    const dLat = parseFloat(meta.delivery_coords?.lat ?? dLoc?.latitude);
    const dLng = parseFloat(meta.delivery_coords?.lng ?? dLoc?.longitude);

    return res.json({
      order: {
        order_code: rawOrder.order_code,
        status: rawOrder.status,
        status_label:
          PUBLIC_STATUS_LABELS[String(rawOrder.status || "").toUpperCase()] ||
          "Đang xử lý",
        order_type: rawOrder.order_type || "Import",
        is_closed: Boolean(rawOrder.is_closed),
        is_vendor: Boolean(rawOrder.vendor_id),
        vendor_name: rawOrder.vendors?.company_name || null,
        vendor_tracking: rawOrder.vendor_tracking_code || null,
        pickup_address: lookupPickupAddress,
        delivery_address: lookupDeliveryAddress,
        pickup_coords:
          Number.isFinite(pLat) && Number.isFinite(pLng) ? { lat: pLat, lng: pLng } : null,
        delivery_coords:
          Number.isFinite(dLat) && Number.isFinite(dLng) ? { lat: dLat, lng: dLng } : null,
        milestones,
        updated_at: rawOrder.updated_at || rawOrder.created_at,
        claim_link: claimLink,
      },
    });
  } catch (err) {
    console.error("publicQuickLookupOrder Error:", err);
    return res.status(500).json({ message: "Lỗi khi tra cứu đơn hàng" });
  }
};

// POST /orders/public-lookup/tracking-link — gửi link trang theo dõi /t/{token} về email đã lưu của khách.
// Chỉ nhận vé do tra cứu nhanh cấp (đã qua captcha + mã đơn + SĐT/email).
const sendTrackingLinkFromLookup = async (req, res) => {
  try {
    const ticket = verifyPublicToken(String(req.body?.ticket || ""), TRACKING_LINK_PURPOSE);
    if (!ticket || !/^\d+$/.test(String(ticket.o || ""))) {
      return res.status(400).json({
        message: "Phiên tra cứu đã hết hạn. Vui lòng tra cứu lại đơn hàng.",
      });
    }

    const orderId = BigInt(ticket.o);
    const lastSent = trackingLinkLastSentAt.get(String(orderId));
    if (lastSent && Date.now() - lastSent < TRACKING_LINK_COOLDOWN_MS) {
      return res.status(429).json({
        message: "Link vừa được gửi. Vui lòng kiểm tra hộp thư (kể cả thư rác) hoặc thử lại sau 2 phút.",
        code: "MSG28",
      });
    }

    const order = await prisma.orders.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        order_code: true,
        status: true,
        is_closed: true,
        tracking_token: true,
        receiver_name: true,
        updated_at: true,
        created_at: true,
        order_notes: { orderBy: { id: "asc" }, select: { content: true, created_at: true } },
        customers: { select: { email: true, company_name: true, contact_person: true } },
        order_status_history: { orderBy: { changed_at: "asc" }, select: { status: true, changed_at: true } },
      },
    });
    const trackingToken = String(order?.tracking_token || "").trim();
    if (!order || !trackingToken) {
      return res.status(404).json({ message: "Không tìm thấy đơn hàng.", code: "MSG20" });
    }

    const claimWindow = await claimService.getOrderClaimsForTracking(order);
    if (!claimWindow.can_submit_claim && !claimWindow.has_open_claim) {
      return res.status(400).json({
        message: "Đơn hàng không còn trong thời hạn gửi yêu cầu bồi thường.",
      });
    }

    const meta = parseOrderMeta(order);
    const registeredEmail = getRegisteredOrderEmail(order, meta);
    if (!registeredEmail) {
      return res.status(400).json({
        message: "Đơn hàng chưa có email liên hệ. Vui lòng gọi Hotline 1900 3133 để được hỗ trợ.",
      });
    }

    const clientOrigin = process.env.FRONTEND_URL || process.env.CLIENT_URL || "http://localhost:3000";
    const sendRes = await emailService.sendTrackingLinkEmail({
      customerEmail: registeredEmail,
      customerName: order.customers?.company_name || order.receiver_name || "Quý khách hàng",
      contactPerson: order.customers?.contact_person || "",
      orderCode: order.order_code,
      orderStatusLabel:
        PUBLIC_STATUS_LABELS[String(order.status || "").toUpperCase()] || "Đã giao hàng",
      deliveredAt: claimWindow.delivered_at,
      trackingUrl: `${clientOrigin}/t/${trackingToken}`,
      claimWindowDeadline: claimWindow.claim_window_deadline,
      timeline: buildPublicTimeline(buildPublicMilestones(order.order_status_history || [])),
    });
    if (!sendRes?.success) {
      return res.status(502).json({
        message: "Chưa gửi được email. Vui lòng thử lại sau hoặc gọi Hotline 1900 3133.",
        code: "MSG24",
      });
    }
    trackingLinkLastSentAt.set(String(order.id), Date.now());

    try {
      await prisma.activity_logs.create({
        data: {
          actor_id: null,
          actor_type: "GUEST",
          action: "SEND_TRACKING_LINK",
          target_type: "ORDER",
          target_id: order.id,
          changes: { email_hint: maskEmail(registeredEmail), source: "PUBLIC_QUICK_LOOKUP" },
          reason: "Khách yêu cầu gửi link theo dõi / khiếu nại từ Tra cứu nhanh trên Trang chủ",
          created_time: new Date(),
        },
      });
    } catch (logErr) {
      console.warn("sendTrackingLinkFromLookup activity_logs warning:", logErr.message);
    }

    return res.json({
      message: `Đã gửi link theo dõi đơn hàng tới email ${maskEmail(registeredEmail)}.`,
      email_hint: maskEmail(registeredEmail),
    });
  } catch (err) {
    console.error("sendTrackingLinkFromLookup Error:", err);
    return res.status(500).json({ message: "Lỗi khi gửi link theo dõi đơn hàng" });
  }
};

module.exports = {
  getOrderByToken,
  publicQuickLookupOrder,
  sendTrackingLinkFromLookup,
  // Dùng lại trong test
  buildPublicMilestones,
  buildPublicTimeline,
};
