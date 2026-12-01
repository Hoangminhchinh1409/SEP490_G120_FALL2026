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
    if (currentOrder.is_closed || currentOrder.status === "CANCELLED") {
      return res.status(400).json({ message: "Đơn hàng đã đóng hoặc đã hủy, không thể cập nhật." });
    }
    const upperCur = String(currentOrder.status || "").toUpperCase().replace(/[^A-Z0-9]+/g, "_");
    if (!currentOrder.vendor_id && upperCur !== "HANDED_OVER_VENDOR") {
      return res.status(400).json({ message: "Đơn hàng chưa được bàn giao cho Vendor vận chuyển." });
    }

    const actorId = Number(req.user?.id || 1);
    const nowDate = new Date();
    const cleanNote = String(note || "").trim();
    const cleanRefusalReason = String(refusal_reason || cleanNote || "").trim();

    const updated = await prisma.orders.update({
      where: { id: currentOrder.id },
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
    const cleanNote = String(note || "").trim();
    const updated = await prisma.orders.update({
      where: { id: targetOrder.id },
      data: {
        status: targetStatus,
        ...(pod_file ? { vendor_pod_file: String(pod_file).trim() } : {}),
        ...(refusal_file ? { vendor_refusal_file: String(refusal_file).trim() } : {}),
        ...(targetStatus === "DELIVERED_EXCEPTION" && (refusal_reason || cleanNote)
          ? { refusal_reason: String(refusal_reason || cleanNote).trim() }
          : {}),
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
    console.error("handleVendorStatusWebhook Exception:", err);
    return res.status(500).json({ message: "Lỗi xử lý Webhook Vendor", error: err.message });
  }
};

module.exports = {
  normalizeVendorTargetStatus,
  updateVendorOrderStatus,
  handleVendorStatusWebhook,
};
