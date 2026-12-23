const prisma = require("../../../config/prisma");
const { serializePrisma } = require("../../../utils/prismaHelper");
const { parseExtraFeeAmount, assertFeePhoto } = require("../../../utils/extraFeeRules");
const { saveOrderMeta } = require("../../../services/orderHelperService");
const { assertOrderFeesEditable } = require("../../../services/oversight/accountingConfirmationService");
const {
  buildOrderWhere,
  serializeOrderRow,
} = require("./orderLifecycleController");

const normalizeExtraFeeType = (rawType) => {
  const raw = String(rawType || "").trim();
  const upper = raw.toUpperCase();
  if (["SURCHARGE", "WAITING", "COLLECTION_ON_BEHALF"].includes(upper)) {
    return upper;
  }
  const lower = raw.toLowerCase();
  if (lower.includes("chờ") || lower.includes("wait")) return "WAITING";
  if (lower.includes("chi hộ") || lower.includes("thu hộ") || lower.includes("trả kho thay") || lower.includes("collection")) {
    return "COLLECTION_ON_BEHALF";
  }
  return "SURCHARGE";
};

// 10. ĐIỀU TÀI XẾ CHỞ HÀNG BỊ TỪ CHỐI VỀ KHO ALS
const redirectOrderToAlsWarehouse = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      location_id,
      warehouse_name,
      close_immediately = false,
      note = "",
    } = req.body || {};

    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
    });
    if (!currentOrder) {
      return res.status(404).json({ message: "Không tìm thấy đơn hàng" });
    }

    // 1. Tìm kho ALS đích trong bảng locations
    let targetLoc = null;
    if (location_id && !isNaN(Number(location_id))) {
      targetLoc = await prisma.locations.findUnique({
        where: { id: BigInt(Number(location_id)) },
      });
    }
    if (!targetLoc && warehouse_name && String(warehouse_name).trim()) {
      targetLoc = await prisma.locations.findFirst({
        where: {
          OR: [
            {
              name: {
                contains: String(warehouse_name).trim(),
                mode: "insensitive",
              },
            },
            {
              address: {
                contains: String(warehouse_name).trim(),
                mode: "insensitive",
              },
            },
          ],
        },
      });
    }
    if (!targetLoc) {
      targetLoc = await prisma.locations.findFirst({
        where: { customer_id: null },
        orderBy: { id: "asc" },
      });
    }

    const resolvedLocId = targetLoc ? targetLoc.id : 1n;
    const resolvedWarehouseName =
      (warehouse_name && String(warehouse_name).trim()) ||
      targetLoc?.name ||
      targetLoc?.address ||
      "Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)";
    const resolvedWarehouseAddress =
      targetLoc?.address || resolvedWarehouseName;

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const actorId = Number(req.user?.id || 3);

    // 2. Tìm chuyến xe đang gắn với đơn hàng này
    const orderStops = await prisma.trip_stops.findMany({
      where: { order_id: currentOrder.id },
      orderBy: { sequence: "desc" },
    });
    const activeTripId = orderStops[0]?.trip_id || null;

    let createdReturnStop = null;
    let tripCompleted = false;

    if (close_immediately) {
      // Trường hợp xác nhận hàng đã hạ tại kho ALS (hoặc đơn Xuất khẩu đã ở sẵn tại kho ALS) -> Đóng đơn & giải phóng chuyến ngay
      await prisma.orders.update({
        where: { id: currentOrder.id },
        data: {
          status: "DELIVERED_EXCEPTION",
          is_closed: true,
          warehouse_name: resolvedWarehouseName,
          updated_at: nowDate,
        },
      });

      if (activeTripId) {
        await prisma.trip_stops.updateMany({
          where: { trip_id: activeTripId, order_id: currentOrder.id },
          data: { status: "Done" },
        });
        const remainingStops = await prisma.trip_stops.count({
          where: { trip_id: activeTripId, status: { not: "Done" } },
        });
        if (remainingStops === 0) {
          tripCompleted = true;
          await prisma.trips.update({
            where: { id: activeTripId },
            data: { status: "Completed", updated_at: nowDate },
          });
          const tTrucks = await prisma.trip_trucks.findMany({
            where: { trip_id: activeTripId, released_time: null },
            select: { truck_id: true },
          });
          const truckIds = tTrucks.map((t) => t.truck_id).filter(Boolean);
          if (truckIds.length > 0) {
            await prisma.trucks.updateMany({
              where: { id: { in: truckIds } },
              data: { status: "Available", updated_at: nowDate },
            });
          }
          const tDrivers = await prisma.trip_drivers.findMany({
            where: { trip_id: activeTripId, released_time: null },
            select: { driver_id: true },
          });
          const driverIds = tDrivers.map((d) => d.driver_id).filter(Boolean);
          if (driverIds.length > 0) {
            await prisma.driver_profiles.updateMany({
              where: { id: { in: driverIds } },
              data: {
                status: "Active",
                last_trip_ended_at: nowDate,
                updated_at: nowDate,
              },
            });
          }
        }
      }
    } else {
      // Thêm 1 điểm dừng mới (Return to ALS Warehouse) vào cuối chuyến xe để tài xế chở hàng về kho ALS
      await prisma.orders.update({
        where: { id: currentOrder.id },
        data: {
          status: "DELIVERED_EXCEPTION",
          is_closed: false,
          warehouse_name: resolvedWarehouseName,
          updated_at: nowDate,
        },
      });

      if (activeTripId) {
        const allTripStops = await prisma.trip_stops.findMany({
          where: { trip_id: activeTripId },
          orderBy: { sequence: "asc" },
        });

        // Đánh dấu các điểm giao hàng cũ của đơn này đã Done để tài xế chuyển sang điểm dừng Kho ALS mới
        await prisma.trip_stops.updateMany({
          where: {
            trip_id: activeTripId,
            order_id: currentOrder.id,
            stop_type: { not: "Return" },
          },
          data: { status: "Done" },
        });

        const existingReturnStop = allTripStops.find(
          (s) =>
            s.order_id === currentOrder.id &&
            String(s.stop_type || "").toUpperCase() === "RETURN",
        );

        if (existingReturnStop) {
          const updStop = await prisma.trip_stops.update({
            where: { id: existingReturnStop.id },
            data: {
              location_id: resolvedLocId,
              status:
                existingReturnStop.status === "Done"
                  ? "Pending"
                  : existingReturnStop.status,
            },
          });
          createdReturnStop = serializePrisma(updStop);
        } else {
          const maxSeq = allTripStops.reduce(
            (max, s) => Math.max(max, Number(s.sequence) || 0),
            0,
          );
          const newStop = await prisma.trip_stops.create({
            data: {
              trip_id: activeTripId,
              order_id: currentOrder.id,
              sequence: maxSeq + 1,
              stop_type: "Return",
              location_id: resolvedLocId,
              planned_arrival: new Date(Date.now() + 30 * 60000),
              status: "Pending",
            },
          });
          createdReturnStop = serializePrisma(newStop);
        }

        // Đảm bảo chuyến xe đang ở trạng thái In Progress
        await prisma.trips.update({
          where: { id: activeTripId },
          data: { status: "In Progress", updated_at: nowDate },
        });

        // BR-18: Vô hiệu hóa vận đơn cũ và cấp vận đơn phiên bản mới V(n+1)
        try {
          await prisma.waybills.updateMany({
            where: { trip_id: activeTripId, status: "Valid" },
            data: { status: "Superseded" },
          });
          const existingWbCount = await prisma.waybills.count({
            where: { trip_id: activeTripId },
          });
          const nextVersion = existingWbCount + 1;
          const wbCode = `WB-${activeTripId}-V${nextVersion}`.slice(0, 20);
          await prisma.waybills.create({
            data: {
              trip_id: activeTripId,
              waybill_number: wbCode,
              issued_by: BigInt(actorId),
              status: "Valid",
              trip_data_snapshot: {
                trip_id: Number(activeTripId),
                order_id: Number(currentOrder.id),
                order_code: currentOrder.order_code,
                version: nextVersion,
                return_warehouse: resolvedWarehouseName,
                return_address: resolvedWarehouseAddress,
                redirected_at: nowIso,
              },
            },
          });
        } catch (wbErr) {
          console.warn("redirectOrderToAlsWarehouse waybill warning:", wbErr.message);
        }

        // Gửi thông báo cho tài xế trên chuyến xe
        try {
          const driverModel = require("../../../models/driverModel");
          const tripDrivers = await prisma.trip_drivers.findMany({
            where: { trip_id: activeTripId, released_time: null },
            include: { driver_profiles: true },
          });
          for (const td of tripDrivers) {
            const driverUserId = td.driver_profiles?.user_account_id;
            if (driverUserId) {
              await driverModel.createSystemNotification({
                userAccountId: Number(driverUserId),
                targetType: "TRIP",
                targetId: Number(activeTripId),
                message: `Điều phối viên đã điều chuyến chở hàng hoàn đơn ${currentOrder.order_code} về ${resolvedWarehouseName}. Hãy di chuyển tới kho ALS để hạ hàng!`,
              });
            }
          }
        } catch (notifErr) {
          console.warn(
            "redirectOrderToAlsWarehouse notify driver warning:",
            notifErr.message,
          );
        }
      }
    }

    // Lưu ghi chú & metadata
    try {
      await prisma.order_notes.create({
        data: {
          order_id: currentOrder.id,
          content: close_immediately
            ? `[XÁC NHẬN LƯU KHO ALS & ĐÓNG ĐƠN] Hàng ngoại lệ đã được lưu giữ tại ${resolvedWarehouseName}. ${note ? `Ghi chú: ${note}` : ""}`
            : `[ĐIỀU VỀ KHO ALS] Đã thêm điểm dừng điều tài xế chở hàng bị từ chối về ${resolvedWarehouseName} (${resolvedWarehouseAddress}). ${note ? `Ghi chú: ${note}` : ""}`,
          created_by: BigInt(actorId),
        },
      });
    } catch (nErr) {
      console.warn(
        "redirectOrderToAlsWarehouse order_notes warning:",
        nErr.message,
      );
    }

    await saveOrderMeta(
      Number(currentOrder.id),
      {
        warehouse_name: resolvedWarehouseName,
        redirected_to_warehouse: true,
        redirected_at: nowIso,
        ...(close_immediately ? { closed_at: nowIso } : {}),
      },
      actorId,
    );

    const freshRow = await prisma.orders.findUnique({
      where: { id: currentOrder.id },
    });
    const updatedOrder = serializeOrderRow(freshRow);

    return res.json({
      success: true,
      message: close_immediately
        ? `Đã xác nhận hạ hàng lưu giữ tại ${resolvedWarehouseName} và đóng đơn ${currentOrder.order_code} thành công!`
        : `Đã điều tài xế chở hàng đơn ${currentOrder.order_code} về ${resolvedWarehouseName}. Điểm dừng mới đã được thêm vào lộ trình tài xế!`,
      order: {
        ...updatedOrder,
        status: close_immediately ? "CLOSED" : "DELIVERED_EXCEPTION",
        raw_status: "DELIVERED_EXCEPTION",
        is_closed: Boolean(close_immediately),
        warehouse_name: resolvedWarehouseName,
        redirected_to_warehouse: true,
      },
      return_stop: createdReturnStop,
      trip_completed: tripCompleted,
    });
  } catch (err) {
    console.error("redirectOrderToAlsWarehouse Exception:", err);
    return res.status(500).json({
      message: "Lỗi khi điều hướng đơn hàng về kho ALS",
      error: err.message,
    });
  }
};

// 10. LẤY DANH SÁCH PHỤ PHÍ TÀI XẾ ĐỀ XUẤT CHO DISPATCHER (BUG-ITD-07)
const getExtraFeesForDispatcher = async (req, res) => {
  try {
    const { status } = req.query || {};
    const whereClause = {};
    if (status) {
      whereClause.status = String(status);
    }

    const fees = await prisma.extra_fees.findMany({
      where: whereClause,
      include: {
        orders: {
          select: {
            id: true,
            order_code: true,
            customers: { select: { company_name: true } },
          },
        },
        trips: {
          select: {
            id: true,
            trip_code: true,
          },
        },
        users_extra_fees_recorded_byTousers: {
          select: {
            id: true,
            full_name: true,
            username: true,
          },
        },
      },
      orderBy: { created_at: "desc" },
    });

    const formatted = (fees || []).map((f) => ({
      id: Number(f.id),
      order_id: f.order_id ? Number(f.order_id) : null,
      order_code: f.orders?.order_code || null,
      customer_name: f.orders?.customers?.company_name || null,
      trip_id: f.trip_id ? Number(f.trip_id) : null,
      trip_code: f.trips?.trip_code || null,
      fee_type: f.fee_type,
      amount: Number(f.amount || 0),
      reason: f.reason || "",
      photo_url: f.photo_url || null,
      status: f.status || "Proposed",
      source: f.source || "Driver",
      recorded_by: f.recorded_by ? Number(f.recorded_by) : null,
      driver_name:
        f.users_extra_fees_recorded_byTousers?.full_name ||
        f.users_extra_fees_recorded_byTousers?.username ||
        null,
      created_at: f.created_at ? new Date(f.created_at).toISOString() : null,
    }));

    return res.json({ extra_fees: formatted });
  } catch (err) {
    console.error("getExtraFeesForDispatcher Exception:", err);
    return res
      .status(500)
      .json({ message: "Lỗi khi tải danh sách phụ phí", error: err.message });
  }
};

// 11. DISPATCHER XÁC NHẬN HOẶC TỪ CHỐI PHỤ PHÍ ĐỀ XUẤT (BUG-ITD-07)
const reviewExtraFee = async (req, res) => {
  try {
    const { id } = req.params;
    const feeIdStr = String(id || "").trim();
    if (!/^\d+$/.test(feeIdStr)) {
      return res.status(400).json({ message: "Mã phụ phí không hợp lệ" });
    }
    const feeId = BigInt(feeIdStr);

    const { action, status: requestedStatus, note } = req.body || {};
    const noteText = typeof note === "string" ? note.trim() : "";
    const decisionRaw = String(action || requestedStatus || "")
      .trim()
      .toUpperCase();
    let targetStatus = null;
    if (["CONFIRM", "CONFIRMED", "APPROVE", "APPROVED"].includes(decisionRaw)) {
      targetStatus = "CONFIRMED";
    } else if (["REJECT", "REJECTED", "DENY"].includes(decisionRaw)) {
      targetStatus = "REJECTED";
    } else {
      return res.status(400).json({
        message: "Hành động duyệt phụ phí không hợp lệ (CONFIRM hoặc REJECT)",
      });
    }

    if (targetStatus === "REJECTED" && !noteText) {
      return res.status(400).json({ message: "Vui lòng nhập lý do từ chối phụ phí." });
    }

    const existing = await prisma.extra_fees.findUnique({
      where: { id: feeId },
    });
    if (!existing) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy khoản phụ phí cần duyệt" });
    }
    // Chỉ duyệt khoản đang chờ; đã xác nhận (đã báo khách) hoặc đã từ chối thì không đổi quyết định
    const currentStatus = String(existing.status || "").trim().toUpperCase();
    if (currentStatus !== "PROPOSED") {
      return res.status(409).json({
        message: currentStatus === "CONFIRMED"
          ? "Khoản phụ phí đã được xác nhận trước đó, không thể đổi quyết định."
          : "Khoản phụ phí đã bị từ chối trước đó, không thể đổi quyết định.",
      });
    }
    // Đơn kế toán đã nghiệm thu: số tiền đã chốt, không duyệt thêm phụ phí
    try {
      await assertOrderFeesEditable(existing.order_id);
    } catch (lockErr) {
      if (lockErr.statusCode) return res.status(lockErr.statusCode).json({ message: lockErr.message });
      throw lockErr;
    }

    const actorId = BigInt(Number(req.user?.id || 22));
    const updated = await prisma.extra_fees.update({
      where: { id: feeId },
      data: {
        status: targetStatus,
        confirmed_by: actorId,
        confirmed_time: new Date(),
        ...(targetStatus === "REJECTED" ? { reject_reason: noteText.slice(0, 255) } : {}),
        ...(noteText
          ? {
              reason: `${existing.reason || ""} [Điều phối ghi chú: ${noteText}]`.trim().slice(0, 255),
            }
          : {}),
      },
    });

    // Xác nhận → gửi email báo khách (lỗi gửi email không chặn việc duyệt)
    let emailSent = false;
    if (targetStatus === "CONFIRMED" && updated.order_id) {
      try {
        const emailService = require("../../../services/emailService");
        const { parseOrderMeta } = require("../../../services/orderHelperService");
        const orderRow = await prisma.orders.findUnique({
          where: { id: updated.order_id },
          include: { customers: true, order_notes: true, extra_fees: true },
        });
        if (orderRow) {
          const meta = parseOrderMeta(orderRow);
          const customerEmail = meta.customer_email || orderRow.customers?.email || meta.accounting_email || null;
          const totalConfirmedExtras = (orderRow.extra_fees || [])
            .filter((f) => String(f.status || "").toUpperCase() === "CONFIRMED")
            .reduce((s, f) => s + Number(f.amount || 0), 0);
          if (customerEmail) {
            const mailRes = await emailService.sendExtraFeeNotificationEmail({
              customerEmail,
              customerName: orderRow.customers?.company_name || orderRow.receiver_name || "Quý khách",
              orderCode: orderRow.order_code,
              fees: [{
                fee_type: updated.fee_type,
                label: updated.fee_type,
                amount: Number(updated.amount || 0),
                reason: updated.reason || "Phụ phí phát sinh thực tế",
              }],
              baseAgreedPrice: Number(orderRow.agreed_price || 0),
              totalExtraFees: totalConfirmedExtras,
              note: noteText,
            });
            emailSent = Boolean(mailRes?.success);
          }
        }
      } catch (mailErr) {
        console.warn("reviewExtraFee email warning:", mailErr.message);
      }
    }

    // Báo cho tài xế đã đề xuất biết kết quả (kèm lý do khi từ chối)
    if (existing.recorded_by && existing.recorded_by !== actorId) {
      try {
        const amountText = Number(updated.amount || 0).toLocaleString("vi-VN");
        await prisma.notifications.create({
          data: {
            user_account_id: existing.recorded_by,
            target_type: "EXTRA_FEE",
            target_id: updated.trip_id || updated.id,
            message:
              targetStatus === "CONFIRMED"
                ? `Đề xuất phụ phí (${updated.fee_type} - ${amountText} VNĐ) của bạn đã được Điều phối viên duyệt.`
                : `Đề xuất phụ phí (${updated.fee_type} - ${amountText} VNĐ) của bạn đã bị từ chối. Lý do: ${noteText}`,
            created_time: new Date(),
          },
        });
      } catch (notifyErr) {
        console.warn("reviewExtraFee driver notification warning:", notifyErr.message);
      }
    }

    return res.json({
      message:
        targetStatus === "CONFIRMED"
          ? (emailSent
              ? "Đã xác nhận khoản phụ phí, cộng vào đơn hàng và gửi email thông báo tới khách hàng!"
              : "Đã xác nhận khoản phụ phí và cộng vào tổng phụ phí đơn hàng!")
          : "Đã từ chối khoản phụ phí đề xuất.",
      email_sent: emailSent,
      extra_fee: {
        id: Number(updated.id),
        order_id: updated.order_id ? Number(updated.order_id) : null,
        trip_id: updated.trip_id ? Number(updated.trip_id) : null,
        fee_type: updated.fee_type,
        amount: Number(updated.amount || 0),
        reason: updated.reason,
        photo_url: updated.photo_url,
        status: updated.status,
      },
    });
  } catch (err) {
    console.error("reviewExtraFee Exception:", err);
    return res
      .status(500)
      .json({ message: "Lỗi khi xử lý duyệt phụ phí", error: err.message });
  }
};

// 13. ĐIỀU PHỐI VIÊN GHI NHẬN PHỤ PHÍ PHÁT SINH ĐƠN HÀNG (BR-11, BR-23)
const recordDispatcherExtraFee = async (req, res) => {
  try {
    const { id } = req.params;
    const { fee_type, amount, reason, photo_url } = req.body || {};

    let parsedAmount;
    try {
      parsedAmount = parseExtraFeeAmount(amount);
      if (photo_url !== undefined && photo_url !== null && photo_url !== "") assertFeePhoto(photo_url);
    } catch (validationErr) {
      return res.status(400).json({ message: validationErr.message });
    }

    const rawType = String(fee_type || "").trim();
    if (!rawType) {
      return res.status(400).json({ message: "Vui lòng chọn loại phụ phí" });
    }

    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
    });
    if (!currentOrder) {
      return res.status(404).json({ message: "Không tìm thấy đơn hàng" });
    }
    if (currentOrder.is_closed || currentOrder.status === "CANCELLED") {
      return res.status(400).json({ message: "Không thể thêm phụ phí cho đơn hàng đã đóng hoặc đã hủy." });
    }
    try {
      await assertOrderFeesEditable(currentOrder.id);
    } catch (lockErr) {
      if (lockErr.statusCode) return res.status(lockErr.statusCode).json({ message: lockErr.message });
      throw lockErr;
    }

    const canonicalType = normalizeExtraFeeType(rawType);
    const reasonText = String(reason || "").trim() || rawType;
    const combinedReason = reasonText === rawType || rawType === canonicalType
      ? reasonText.slice(0, 255)
      : `${rawType} - ${reasonText}`.slice(0, 255);

    const latestStop = await prisma.trip_stops.findFirst({
      where: { order_id: currentOrder.id },
      orderBy: { sequence: "desc" },
      select: { trip_id: true },
    });

    const actorId = BigInt(Number(req.user?.id || 1));
    const nowDate = new Date();

    const created = await prisma.extra_fees.create({
      data: {
        order_id: currentOrder.id,
        trip_id: latestStop?.trip_id || null,
        fee_type: canonicalType,
        amount: BigInt(parsedAmount),
        reason: combinedReason,
        photo_url: photo_url ? String(photo_url).trim() : null,
        source: "Dispatcher",
        status: "Confirmed",
        suggested_by_system: false,
        recorded_by: actorId,
        confirmed_by: actorId,
        confirmed_time: nowDate,
      },
    });

    // Tự động gửi email thông báo phụ phí đã xác nhận tới khách hàng
    let emailResult = null;
    try {
      const { sendExtraFeeNotificationEmail } = require("../../../services/emailService");
      const { parseOrderMeta } = require("../../../services/orderHelperService");
      const orderWithCust = await prisma.orders.findUnique({
        where: { id: currentOrder.id },
        include: { customers: true, order_notes: true, extra_fees: true }
      });
      const meta = parseOrderMeta(orderWithCust || {});
      const customerEmail = meta.customer_email || orderWithCust?.customers?.email || meta.accounting_email || null;
      const totalConfirmedExtras = (orderWithCust?.extra_fees || [])
        .filter((f) => String(f.status || '').toUpperCase() === 'CONFIRMED')
        .reduce((s, f) => s + Number(f.amount || 0), 0);
      if (customerEmail) {
        emailResult = await sendExtraFeeNotificationEmail({
          customerEmail,
          customerName: orderWithCust?.customers?.company_name || currentOrder.receiver_name || "Quý khách",
          orderCode: currentOrder.order_code,
          fees: [{ fee_type: canonicalType, label: rawType, amount: parsedAmount, reason: combinedReason }],
          baseAgreedPrice: Number(currentOrder.agreed_price || 0),
          totalExtraFees: totalConfirmedExtras
        });
      }
    } catch (mailErr) {
      console.warn("recordDispatcherExtraFee email warning:", mailErr.message);
    }

    return res.status(201).json({
      success: true,
      message: emailResult?.success
        ? "Đã xác nhận phụ phí và gửi email thông báo tới khách hàng."
        : "Đã ghi nhận phụ phí vào đơn hàng",
      email_sent: Boolean(emailResult?.success),
      extra_fee: {
        id: Number(created.id),
        order_id: Number(created.order_id),
        trip_id: created.trip_id ? Number(created.trip_id) : null,
        fee_type: created.fee_type,
        amount: Number(created.amount),
        reason: created.reason,
        source: created.source,
        status: created.status,
        created_at: created.created_at,
      },
    });
  } catch (err) {
    console.error("recordDispatcherExtraFee Exception:", err);
    return res.status(500).json({ message: "Lỗi khi lưu phụ phí đơn hàng", error: err.message });
  }
};

module.exports = {
  normalizeExtraFeeType,
  redirectOrderToAlsWarehouse,
  getExtraFeesForDispatcher,
  reviewExtraFee,
  recordDispatcherExtraFee,
};
