const prisma = require("../../../config/prisma");
const { saveOrderMeta } = require("../../../services/orderHelperService");
const {
  buildOrderWhere,
  serializeOrderRow,
} = require("./orderLifecycleController");

const normalizeVendorTargetStatus = (rawStatus) => {
  const s = String(rawStatus || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_");
  const aliases = {
    PICKED_UP: "PICKED_UP",
    IN_TRANSIT: "IN_TRANSIT",
    DELIVERED: "DELIVERED",
    DELIVERED_EXCEPTION: "DELIVERED_EXCEPTION",
    REFUSED: "DELIVERED_EXCEPTION",
    EXCEPTION: "DELIVERED_EXCEPTION",
  };
  return aliases[s] || null;
};

// Thứ tự trạng thái đơn giao nhà xe: chỉ đi tới, không lùi. Đã giao / không nhận là kết thúc.
const VENDOR_FLOW_RANK = {
  HANDED_OVER_VENDOR: 0,
  PICKED_UP: 1,
  IN_TRANSIT: 2,
  DELIVERED: 3,
  DELIVERED_EXCEPTION: 3,
};
const VENDOR_FINAL_RANK = 3;
const VENDOR_STATUS_LABELS = {
  HANDED_OVER_VENDOR: "Đã bàn giao nhà xe",
  PICKED_UP: "Đã lấy hàng",
  IN_TRANSIT: "Đang vận chuyển",
  DELIVERED: "Đã giao",
  DELIVERED_EXCEPTION: "Không nhận hàng",
};
const statusKey = (status) => String(status || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");

// POD / biên bản của nhà xe: link https (có thể nằm ở kho tệp của nhà xe)
const isHttpsFileUrl = (value) => {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    return new URL(value.trim()).protocol === "https:";
  } catch {
    return false;
  }
};

const vendorError = (statusCode, message) => ({ statusCode, message });

/**
 * Kiểm tra chuyển trạng thái đơn nhà xe (dùng chung cho cập nhật tay và webhook).
 * @returns {{ statusCode, message }|null} lỗi, hoặc null nếu hợp lệ
 */
const checkVendorTransition = (order, targetStatus, { podFile, refusalFile, refusalReason }) => {
  const current = statusKey(order.status);
  if (order.is_closed || current === "CANCELLED" || current === "CLOSED") {
    return vendorError(409, "Đơn hàng đã đóng hoặc đã huỷ, không thể cập nhật trạng thái nhà xe.");
  }
  const currentRank = VENDOR_FLOW_RANK[current];
  if (currentRank === undefined) {
    return vendorError(409, `Đơn hàng đang ở trạng thái ${order.status}, không phải đơn đang do nhà xe vận chuyển.`);
  }
  if (currentRank === VENDOR_FINAL_RANK) {
    return vendorError(409, `Đơn hàng đã ở trạng thái "${VENDOR_STATUS_LABELS[current]}", không cập nhật lại được.`);
  }
  if (VENDOR_FLOW_RANK[targetStatus] < currentRank) {
    return vendorError(409, `Không thể lùi trạng thái từ "${VENDOR_STATUS_LABELS[current]}" về "${VENDOR_STATUS_LABELS[targetStatus]}".`);
  }
  if (podFile !== undefined && podFile !== null && podFile !== "" && !isHttpsFileUrl(podFile)) {
    return vendorError(400, "Link POD không hợp lệ (phải là đường dẫn https).");
  }
  if (refusalFile !== undefined && refusalFile !== null && refusalFile !== "" && !isHttpsFileUrl(refusalFile)) {
    return vendorError(400, "Link biên bản không nhận hàng không hợp lệ (phải là đường dẫn https).");
  }
  if (targetStatus === "DELIVERED" && !isHttpsFileUrl(podFile) && !isHttpsFileUrl(order.vendor_pod_file)) {
    return vendorError(400, "Cần có POD (biên bản giao hàng có chữ ký) khi chuyển đơn sang Đã giao.");
  }
  if (targetStatus === "DELIVERED_EXCEPTION" && !refusalReason) {
    return vendorError(400, "Vui lòng nhập lý do khách không nhận hàng.");
  }
  return null;
};

// Lỗi khi trạng thái đơn đổi giữa lúc đọc và lúc ghi
const isStaleWrite = (err) => err?.code === "P2025";
const STALE_MESSAGE = "Trạng thái đơn vừa thay đổi, vui lòng tải lại đơn hàng.";

// 11. CẬP NHẬT TRẠNG THÁI ĐƠN THUÊ NGOÀI VENDOR THỦ CÔNG (Điều phối viên - BF-02/BF-03)
const updateVendorOrderStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, pod_file, refusal_file, refusal_reason, note } = req.body || {};

    const targetStatus = normalizeVendorTargetStatus(status);
    if (!targetStatus) {
      return res.status(400).json({
        message: "Trạng thái Vendor không hợp lệ. Chỉ chấp nhận PICKED_UP, IN_TRANSIT, DELIVERED, DELIVERED_EXCEPTION.",
      });
    }

    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
    });
    if (!currentOrder) {
      return res.status(404).json({ message: "Không tìm thấy đơn hàng" });
    }
    const upperCur = statusKey(currentOrder.status);
    if (!currentOrder.vendor_id && upperCur !== "HANDED_OVER_VENDOR") {
      return res.status(400).json({ message: "Đơn hàng chưa được bàn giao cho Vendor vận chuyển." });
    }

    const actorId = Number(req.user?.id || 1);
    const nowDate = new Date();
    const cleanNote = typeof note === "string" ? note.trim() : "";
    const cleanRefusalReason = (typeof refusal_reason === "string" ? refusal_reason.trim() : "") || cleanNote;
    const transitionError = checkVendorTransition(currentOrder, targetStatus, {
      podFile: pod_file,
      refusalFile: refusal_file,
      refusalReason: cleanRefusalReason,
    });
    if (transitionError) {
      return res.status(transitionError.statusCode).json({ message: transitionError.message });
    }

    // Chỉ ghi khi trạng thái vẫn như lúc đọc (webhook và Điều phối không ghi đè nhau)
    const updated = await prisma.orders.update({
      where: { id: currentOrder.id, status: currentOrder.status },
      data: {
        status: targetStatus,
        ...(pod_file ? { vendor_pod_file: String(pod_file).trim() } : {}),
        ...(refusal_file ? { vendor_refusal_file: String(refusal_file).trim() } : {}),
        ...(targetStatus === "DELIVERED_EXCEPTION" && cleanRefusalReason
          ? { refusal_reason: cleanRefusalReason }
          : {}),
        updated_at: nowDate,
      },
    });

    await prisma.order_status_history.create({
      data: {
        order_id: currentOrder.id,
        status: targetStatus,
        changed_by: BigInt(actorId),
      },
    });

    await prisma.order_notes.create({
      data: {
        order_id: currentOrder.id,
        content: `[CẬP NHẬT VENDOR THỦ CÔNG -> ${targetStatus}]${cleanNote ? ` Ghi chú: ${cleanNote}` : ""}`,
        created_by: BigInt(actorId),
      },
    });

    await saveOrderMeta(
      Number(currentOrder.id),
      {
        vendor_last_status: targetStatus,
        vendor_status_updated_at: nowDate.toISOString(),
        ...(pod_file ? { vendor_pod_file: String(pod_file).trim() } : {}),
      },
      actorId,
    );

    return res.json({
      success: true,
      message: `Đã cập nhật trạng thái đơn Vendor ${currentOrder.order_code} sang ${targetStatus}`,
      order: serializeOrderRow(updated),
    });
  } catch (err) {
    if (isStaleWrite(err)) return res.status(409).json({ message: STALE_MESSAGE });
    console.error("updateVendorOrderStatus Exception:", err);
    return res.status(500).json({ message: "Lỗi khi cập nhật trạng thái đơn Vendor", error: err.message });
  }
};

// 12. WEBHOOK TỪ VENDOR CẬP NHẬT TRẠNG THÁI TỰ ĐỘNG (API-07)
const handleVendorStatusWebhook = async (req, res) => {
  try {
    const apiKey = String(req.headers["x-api-key"] || req.body?.api_key || "").trim();
    if (!apiKey) {
      return res.status(401).json({ message: "Thiếu API Key xác thực Vendor", code: "MSG_INVALID_API_KEY" });
    }

    const vendor = await prisma.vendors.findFirst({
      where: {
        api_key: apiKey,
        uses_status_api: true,
      },
    });
    if (!vendor) {
      return res.status(401).json({ message: "API Key Vendor không hợp lệ hoặc chưa kích hoạt API", code: "MSG_INVALID_API_KEY" });
    }

    const { order_code, vendor_tracking_code, status, pod_file, refusal_file, refusal_reason, note } = req.body || {};
    const targetStatus = normalizeVendorTargetStatus(status);
    if (!targetStatus) {
      return res.status(400).json({ message: "Trạng thái webhook không hợp lệ" });
    }
    if (!order_code && !vendor_tracking_code) {
      return res.status(400).json({ message: "Vui lòng cung cấp order_code hoặc vendor_tracking_code" });
    }

    const orConditions = [];
    if (order_code) orConditions.push({ order_code: String(order_code).trim() });
    if (vendor_tracking_code) orConditions.push({ vendor_tracking_code: String(vendor_tracking_code).trim() });

    const targetOrder = await prisma.orders.findFirst({
      where: {
        vendor_id: vendor.id,
        OR: orConditions,
      },
    });
    if (!targetOrder) {
      return res.status(404).json({ message: "Không tìm thấy đơn hàng thuộc Vendor này" });
    }

    const nowDate = new Date();
    const cleanNote = typeof note === "string" ? note.trim() : "";
    const cleanRefusalReason = (typeof refusal_reason === "string" ? refusal_reason.trim() : "") || cleanNote;
    const transitionError = checkVendorTransition(targetOrder, targetStatus, {
      podFile: pod_file,
      refusalFile: refusal_file,
      refusalReason: cleanRefusalReason,
    });
    if (transitionError) {
      return res.status(transitionError.statusCode).json({ message: transitionError.message });
    }

    const updated = await prisma.orders.update({
      where: { id: targetOrder.id, status: targetOrder.status },
      data: {
        status: targetStatus,
        ...(pod_file ? { vendor_pod_file: String(pod_file).trim() } : {}),
        ...(refusal_file ? { vendor_refusal_file: String(refusal_file).trim() } : {}),
        ...(targetStatus === "DELIVERED_EXCEPTION" ? { refusal_reason: cleanRefusalReason } : {}),
        updated_at: nowDate,
      },
    });

    await prisma.order_status_history.create({
      data: {
        order_id: targetOrder.id,
        status: targetStatus,
      },
    });

    if (targetOrder.responsible_dispatcher_id) {
      await prisma.notifications.create({
        data: {
          user_account_id: targetOrder.responsible_dispatcher_id,
          target_type: "ORDER",
          target_id: targetOrder.id,
          message: `Vendor ${vendor.company_name} vừa cập nhật đơn ${targetOrder.order_code} sang trạng thái ${targetStatus}.`,
        },
      });
    }

    return res.json({
      success: true,
      order_code: targetOrder.order_code,
      status: targetStatus,
      order: serializeOrderRow(updated),
    });
  } catch (err) {
    if (isStaleWrite(err)) return res.status(409).json({ message: STALE_MESSAGE });
    console.error("handleVendorStatusWebhook Exception:", err);
    return res.status(500).json({ message: "Lỗi xử lý Webhook Vendor" });
  }
};

module.exports = {
  normalizeVendorTargetStatus,
  checkVendorTransition,
  updateVendorOrderStatus,
  handleVendorStatusWebhook,
};
