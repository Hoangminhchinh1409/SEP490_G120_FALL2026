const prisma = require("../../../config/prisma");
const { serializePrisma, formatDateOnly } = require("../../../utils/prismaHelper");
const {
  parseOrderMeta,
  saveOrderMeta,
  recordOrderStatusHistory,
} = require("../../../services/orderHelperService");
const { sendOrderCancellationEmail } = require("../../../services/emailService");

const buildOrderWhere = (idParam) => {
  const clean = String(idParam || "").trim();
  return /^\d+$/.test(clean) ? { id: BigInt(clean) } : { order_code: clean };
};

const serializeOrderRow = (row) => {
  if (!row) return null;
  const serialized = serializePrisma(row);
  if (row.requested_pickup_date) {
    serialized.requested_pickup_date = formatDateOnly(
      row.requested_pickup_date,
    );
  }
  return serialized;
};

// 5. XÁC NHẬN ĐƠN HÀNG (CHUYỂN SANG READY_FOR_PLANNING)
const confirmOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const { agreed_price } = req.body || {};

    // 1. Kiểm tra đơn hàng hiện tại
    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
      include: {
        order_notes: {
          where: { content: { startsWith: "[META_" } },
        },
      },
    });
    if (!currentOrder) {
      return res.status(404).json({ message: "Không tìm thấy đơn hàng" });
    }

    const upperSt = (currentOrder.status || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_");
    const forbiddenConfirmStatuses = [
      "CANCELLED",
      "CLOSED",
      "ASSIGNED",
      "ACCEPTED",
      "PICKED_UP",
      "IN_TRANSIT",
      "DELIVERED",
      "DELIVERED_EXCEPTION",
      "HANDED_OVER_VENDOR",
      "HANDED_OVER_TO_VENDOR",
    ];
    if (forbiddenConfirmStatuses.includes(upperSt)) {
      return res.status(400).json({
        message: `Không thể xác nhận đơn hàng đang ở trạng thái ${currentOrder.status}`,
      });
    }

    // BUG-SYS-06: Chỉ cho phép chuyển READY_FOR_PLANNING khi đơn ở trạng thái CONFIRMED, giá > 0, chứng từ đã APPROVED và đã có hợp đồng
    if (upperSt !== "CONFIRMED") {
      return res.status(400).json({
        message: `Chỉ có thể xác nhận sẵn sàng xếp xe cho đơn hàng đang ở trạng thái CONFIRMED (trạng thái hiện tại: ${currentOrder.status}).`,
      });
    }
    const effectivePrice = agreed_price ? parseInt(agreed_price, 10) : Number(currentOrder.agreed_price || 0);
    if (!effectivePrice || effectivePrice <= 0) {
      return res.status(400).json({
        message: "Chưa có giá cước thỏa thuận hợp lệ (> 0 VNĐ) để xác nhận đơn hàng.",
      });
    }
    const docStatusUpper = String(currentOrder.document_status || "").trim().toUpperCase();
    const orderMeta = parseOrderMeta(currentOrder);
    const docsApproved = docStatusUpper === "APPROVED" || Boolean(orderMeta?.web_workflow?.docs_approved_at);
    if (!docsApproved) {
      return res.status(400).json({
        message: "Đơn hàng chưa được duyệt hồ sơ chứng từ nên không thể chuyển sang Sẵn sàng xếp xe.",
      });
    }
    const hasContract = Boolean(
      currentOrder.signed_order_contract_file ||
      currentOrder.contract_id ||
      orderMeta?.contract_uploaded ||
      orderMeta?.contract_file ||
      orderMeta?.web_workflow?.signed_contract
    );
    if (!hasContract) {
      return res.status(400).json({
        message: "Đơn hàng chưa có hợp đồng vận chuyển đã ký nên không thể chuyển sang Sẵn sàng xếp xe.",
      });
    }

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const updates = {
      status: "READY_FOR_PLANNING",
      document_status: "APPROVED",
      ready_for_planning_at: nowDate,
      updated_at: nowDate,
      waiting_too_long: false,
    };

    if (agreed_price && parseInt(agreed_price, 10) > 0) {
      updates.agreed_price = parseInt(agreed_price, 10);
    }

    const resUpdate = await prisma.orders.updateMany({
      where: {
        id: currentOrder.id,
        status: { notIn: ["CANCELLED", "CLOSED"] },
      },
      data: updates,
    });

    if (resUpdate.count === 0) {
      return res.status(400).json({
        message: "Không thể xác nhận đơn hàng đã bị hủy hoặc đã đóng",
      });
    }
    await recordOrderStatusHistory(currentOrder.id, "READY_FOR_PLANNING", req.user?.id || null);

    const updatedRow = await prisma.orders.findUnique({
      where: { id: currentOrder.id },
    });
    const updatedOrder = serializeOrderRow(updatedRow);
    if (updatedOrder?.id) {
      await saveOrderMeta(
        updatedOrder.id,
        {
          docs_confirmed_at: nowIso,
          docs_confirmed_by: req.user?.id || 3,
        },
        req.user?.id || 3,
      );
    }

    return res.json({
      message: "Đã xác nhận đơn hàng thành công! Đơn đã sẵn sàng để xếp xe.",
      order: updatedOrder,
    });
  } catch (err) {
    console.error("confirmOrder Exception:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// 6. GÁN XE VÀ TÀI XẾ CHO ĐƠN HÀNG (CHUYỂN SANG ASSIGNED)
const assignTrip = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
      select: { id: true, status: true },
    });

    if (!existing) {
      return res.status(404).json({ message: "Không tìm thấy đơn hàng." });
    }

    const normalizedStatus = String(existing.status || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "_");
    if (normalizedStatus !== "READY_FOR_PLANNING") {
      return res.status(400).json({
        message: `Chỉ có thể gán xe cho đơn hàng đang ở trạng thái READY_FOR_PLANNING (trạng thái hiện tại: ${existing.status}).`,
      });
    }

    const updatedRow = await prisma.orders.update({
      where: { id: existing.id },
      data: {
        status: "ASSIGNED",
        updated_at: new Date(),
      },
    });
    const updatedOrder = serializeOrderRow(updatedRow);

    return res.json({ message: "Đã gán xe thành công!", order: updatedOrder });
  } catch (err) {
    console.error("assignTrip Exception:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// 7. HỦY ĐƠN HÀNG (CHUYỂN SANG CANCELLED, BR-17, BR-43, IT-ORD-008, IT-ORD-009)
const cancelOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const { cancellation_reason, cancellation_fee, cancel_fee } =
      req.body || {};
    const rawCancelFee =
      cancellation_fee !== undefined && cancellation_fee !== null
        ? cancellation_fee
        : cancel_fee;

    if (!cancellation_reason || !String(cancellation_reason).trim()) {
      return res
        .status(400)
        .json({ message: "Lý do hủy đơn hàng là bắt buộc" });
    }

    if (rawCancelFee !== undefined && rawCancelFee !== null) {
      const fee = parseInt(rawCancelFee, 10);
      if (isNaN(fee) || fee < 0) {
        return res
          .status(400)
          .json({ message: "Phí hủy không hợp lệ (phải >= 0)" });
      }
    }

    // 1. Tìm đơn hàng hiện tại để kiểm tra trạng thái hủy
    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
    });
    if (!currentOrder) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy đơn hàng cần hủy" });
    }

    const upperSt = String(currentOrder.status || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "_");

    // BR-17 / Figure 20: Chỉ được hủy đơn trước khi hàng được bốc lên xe (DRAFT, CONFIRMED, READY_FOR_PLANNING, ASSIGNED, ACCEPTED).
    const blockedStatuses = [
      "PICKED_UP",
      "IN_TRANSIT",
      "IN_PROGRESS",
      "HANDED_OVER_VENDOR",
      "HANDED_OVER_TO_VENDOR",
      "DELIVERED",
      "DELIVERED_EXCEPTION",
      "CANCELLED",
      "CLOSED",
    ];
    if (blockedStatuses.includes(upperSt) || currentOrder.is_closed) {
      return res.status(400).json({
        message:
          "Hàng đã được bốc lên xe hoặc đơn đã đóng, không thể sửa hoặc hủy đơn theo quy định!",
        code: "MSG18",
      });
    }

    // Kiểm tra thêm ở bảng trip_stops: chỉ cấm hủy nếu tài xế đã bắt đầu bốc/lấy hàng
    // (Loading Started / Loading Done / Left / Completed). KHÔNG chặn chỉ vì trips.status = In Progress
    // khi tài xế mới nhận chuyến (ACCEPTED) chưa bốc hàng (BR-17 / BUG-SYS-41).
    const orderStops = await prisma.trip_stops.findMany({
      where: { order_id: currentOrder.id },
      include: { trips: { select: { id: true, status: true } } },
    });
    const hasLoadedStop = (orderStops || []).some((s) => {
      const sSt = String(s.status || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_");
      const stopTypeUpper = String(s.stop_type || "").trim().toUpperCase();
      const isPickupStop = stopTypeUpper === "PICKUP" || stopTypeUpper === "LẤY HÀNG";
      return (
        isPickupStop &&
        ["LOADING_STARTED", "LOADING_DONE", "LEFT", "COMPLETED"].includes(sSt)
      );
    });
    if (hasLoadedStop) {
      return res.status(400).json({
        message:
          "Hàng đã được bốc lên xe, không thể sửa hoặc hủy đơn theo quy định!",
        code: "MSG18",
      });
    }

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    // BR-10: DRAFT và CONFIRMED hủy miễn phí (0 VNĐ)
    const isFreeCancelStatus = ["DRAFT", "CONFIRMED"].includes(upperSt);
    const feeVal = isFreeCancelStatus
      ? 0
      : rawCancelFee !== undefined && rawCancelFee !== null
        ? parseInt(rawCancelFee, 10)
        : 0;
    const actorId = Number(req.user?.id || 3);
    const updates = {
      status: "CANCELLED",
      is_closed: true,
      cancellation_reason: cancellation_reason.trim(),
      cancellation_fee: feeVal,
      updated_at: nowDate,
    };

    const updatedOrder = await prisma.$transaction(async (tx) => {
      const updRes = await tx.orders.updateMany({
        where: {
          id: currentOrder.id,
          status: currentOrder.status,
        },
        data: updates,
      });
      const freshOrder =
        updRes.count > 0
          ? await tx.orders.findUnique({ where: { id: currentOrder.id } })
          : currentOrder;
      if (updRes.count > 0) {
        // Ghi lịch sử trạng thái CANCELLED trong cùng transaction (SDS Table 13)
        await recordOrderStatusHistory(currentOrder.id, "CANCELLED", actorId, tx);
      }

      // Ghi order_notes
      await tx.order_notes.create({
        data: {
          order_id: currentOrder.id,
          content: `[ĐƠN HÀNG ĐÃ HỦY] Lý do: ${cancellation_reason.trim()}. Phí hủy: ${feeVal.toLocaleString("vi-VN")} VNĐ.`,
          created_by: actorId,
        },
      });

      // BR-43 / BUG-SYS-39: Nếu đơn đã được gán chuyến -> gỡ điểm dừng của đơn này; chỉ hủy chuyến & giải phóng xe nếu KHÔNG còn đơn hàng nào khác trên chuyến
      const relatedStops = await tx.trip_stops.findMany({
        where: { order_id: currentOrder.id },
        select: { trip_id: true },
      });

      const tripIds = [
        ...new Set((relatedStops || []).map((s) => s.trip_id).filter(Boolean)),
      ];
      for (const tId of tripIds) {
        const otherActiveStops = await tx.trip_stops.count({
          where: {
            trip_id: tId,
            order_id: { not: currentOrder.id },
            orders: {
              status: { notIn: ["CANCELLED", "Cancelled", "CLOSED", "Closed"] },
            },
          },
        });

        if (otherActiveStops > 0) {
          // Chuyến ghép vẫn còn đơn khác: chỉ xóa điểm dừng của đơn bị hủy, giữ nguyên chuyến
          await tx.trip_stops.deleteMany({
            where: { trip_id: tId, order_id: currentOrder.id },
          });
          continue;
        }

        await tx.trips.updateMany({
          where: { id: tId },
          data: { status: "Cancelled", updated_at: nowDate },
        });

        await tx.trip_status_history.create({
          data: {
            trip_id: tId,
            status: "Cancelled",
            changed_by: BigInt(actorId),
          },
        });

        const tripTrucks = await tx.trip_trucks.findMany({
          where: { trip_id: tId },
          select: { truck_id: true },
        });

        const truckIds = (tripTrucks || [])
          .map((tt) => tt.truck_id)
          .filter(Boolean);
        if (truckIds.length > 0) {
          await tx.trucks.updateMany({
            where: { id: { in: truckIds }, deleted_at: null },
            data: { status: "AVAILABLE", updated_at: nowDate },
          });
        }

        // BUG-SYS-37: Đóng phân công tài xế và xe (released_time) & trả trạng thái tài xế về Active khi hủy chuyến
        const activeTripDrivers = await tx.trip_drivers.findMany({
          where: { trip_id: tId, released_time: null },
          select: { driver_id: true },
        });
        const driverProfileIds = (activeTripDrivers || [])
          .map((td) => td.driver_id)
          .filter(Boolean);
        if (driverProfileIds.length > 0) {
          await tx.driver_profiles.updateMany({
            where: { id: { in: driverProfileIds } },
            data: { status: "Active" },
          });
        }
        await tx.trip_drivers.updateMany({
          where: { trip_id: tId, released_time: null },
          data: { released_time: nowDate },
        });
        await tx.trip_trucks.updateMany({
          where: { trip_id: tId, released_time: null },
          data: { released_time: nowDate },
        });
      }

      return serializeOrderRow(freshOrder);
    });

    // Lưu metadata
    await saveOrderMeta(
      Number(currentOrder.id),
      {
        cancel_reason: cancellation_reason.trim(),
        cancel_fee: feeVal,
        cancelled_at: nowIso,
      },
      actorId,
    );

    // BUG-SYS-38: Thông báo cho tài xế phụ trách chuyến & gửi email xác nhận hủy đơn cho khách hàng
    try {
      const notifyTripIds = [
        ...new Set((orderStops || []).map((s) => s.trip_id).filter(Boolean)),
      ];
      if (notifyTripIds.length > 0) {
        const tripDrivers = await prisma.trip_drivers.findMany({
          where: { trip_id: { in: notifyTripIds } },
          select: {
            driver_profiles: { select: { user_account_id: true } },
          },
        });
        const driverUserIds = [
          ...new Set(
            (tripDrivers || [])
              .map((td) => td.driver_profiles?.user_account_id)
              .filter(Boolean)
              .map((uid) => BigInt(uid)),
          ),
        ];
        if (driverUserIds.length > 0) {
          await prisma.notifications.createMany({
            data: driverUserIds.map((uid) => ({
              user_account_id: uid,
              target_type: "ORDER",
              target_id: currentOrder.id,
              message: `[${currentOrder.order_code}] Đơn hàng đã bị hủy. Lý do: ${cancellation_reason.trim()}`,
              created_time: nowDate,
            })),
          });
        }
      }
    } catch (drvNotifErr) {
      console.warn("cancelOrder driver notification warning:", drvNotifErr.message);
    }

    try {
      const customerRow = currentOrder.customer_id
        ? await prisma.customers.findUnique({
            where: { id: BigInt(currentOrder.customer_id) },
            select: { email: true, company_name: true, contact_person: true },
          })
        : null;
      const meta = parseOrderMeta(currentOrder);
      const customerEmail =
        customerRow?.email ||
        meta?.customer_email ||
        meta?.contract_details?.customer_email ||
        null;
      if (customerEmail) {
        await sendOrderCancellationEmail({
          customerEmail,
          customerName:
            customerRow?.company_name ||
            customerRow?.contact_person ||
            currentOrder.receiver_name ||
            "Quý khách",
          orderCode: currentOrder.order_code,
          cancellationReason: cancellation_reason.trim(),
          cancellationFee: feeVal,
        });
      }
    } catch (mailErr) {
      console.warn("cancelOrder customer email warning:", mailErr.message);
    }

    return res.json({
      message: "Đã hủy đơn hàng thành công!",
      order: {
        ...updatedOrder,
        status: "CANCELLED",
        cancellation_reason: cancellation_reason.trim(),
        cancellation_fee: feeVal,
      },
    });
  } catch (err) {
    console.error("cancelOrder Exception:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// 8. ĐÓNG ĐƠN HÀNG (CHUYỂN SANG CLOSED)
const closeOrder = async (req, res) => {
  try {
    const { id } = req.params;

    // 1. Kiểm tra đơn hàng hiện tại
    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
      include: {
        order_notes: {
          where: { content: { startsWith: "[META_" } },
        },
      },
    });
    if (!currentOrder) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy đơn hàng cần đóng" });
    }

    const upperSt = (currentOrder.status || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_");
    if (!["DELIVERED", "DELIVERED_EXCEPTION", "CANCELLED"].includes(upperSt)) {
      return res.status(400).json({
        message:
          "Chỉ có thể đóng đơn hàng từ trạng thái DELIVERED, DELIVERED_EXCEPTION hoặc CANCELLED",
      });
    }

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const { warehouse_name } = req.body || {};

    const updData = {
      status:
        upperSt === "DELIVERED_EXCEPTION" ? "DELIVERED_EXCEPTION" : "CLOSED",
      is_closed: true,
      updated_at: nowDate,
    };
    if (warehouse_name && String(warehouse_name).trim()) {
      updData.warehouse_name = String(warehouse_name).trim();
    } else if (
      upperSt === "DELIVERED_EXCEPTION" &&
      !currentOrder.warehouse_name
    ) {
      updData.warehouse_name = "Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)";
    }

    const updRes = await prisma.orders.updateMany({
      where: { id: currentOrder.id },
      data: updData,
    });
    if (!updRes || updRes.count === 0) {
      return res
        .status(500)
        .json({ message: "Không thể cập nhật trạng thái đóng đơn hàng" });
    }

    // Giải phóng chuyến xe, xe tải và tài xế nếu tất cả các điểm dừng của đơn này cần hoàn tất
    try {
      const relatedStops = await prisma.trip_stops.findMany({
        where: { order_id: currentOrder.id },
        select: { id: true, trip_id: true },
      });
      const tripIds = [
        ...new Set(relatedStops.map((s) => s.trip_id).filter(Boolean)),
      ];
      for (const tId of tripIds) {
        await prisma.trip_stops.updateMany({
          where: { trip_id: tId, order_id: currentOrder.id },
          data: { status: "Done" },
        });
        const remainingStops = await prisma.trip_stops.count({
          where: { trip_id: tId, status: { not: "Done" } },
        });
        if (remainingStops === 0) {
          await prisma.trips.update({
            where: { id: tId },
            data: { status: "Completed", updated_at: nowDate },
          });
          const tTrucks = await prisma.trip_trucks.findMany({
            where: { trip_id: tId, released_time: null },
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
            where: { trip_id: tId, released_time: null },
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
    } catch (tripCloseErr) {
      console.warn("closeOrder trip completion warning:", tripCloseErr.message);
    }

    const updatedRow =
      updRes.count > 0
        ? await prisma.orders.findUnique({ where: { id: currentOrder.id } })
        : null;
    const updatedOrder = serializeOrderRow(updatedRow);

    if (updatedOrder?.id) {
      await saveOrderMeta(
        updatedOrder.id,
        {
          closed_at: nowIso,
          ...(updData.warehouse_name
            ? { warehouse_name: updData.warehouse_name }
            : {}),
        },
        req.user?.id || 3,
      );
    }

    return res.json({
      message: "Đã đóng đơn hàng và giải phóng chuyến xe thành công!",
      order: updatedOrder || { id, status: "CLOSED", is_closed: true },
    });
  } catch (err) {
    console.error("closeOrder Exception:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// BUG-SYS-51: Gợi ý phí hủy đơn (phí điều xe / phí lưu kho) theo trạng thái đơn & hợp đồng khách hàng
const getCancellationFeeSuggestion = async (req, res) => {
  try {
    const { id } = req.params;
    const cleanId = (id || "").toString().trim();
    const order = await prisma.orders.findFirst({
      where: buildOrderWhere(cleanId),
      include: {
        customers: {
          include: {
            transport_contracts: {
              where: { status: { in: ["ACTIVE", "Active"] } },
              orderBy: { id: "desc" },
              take: 1,
            },
          },
        },
        order_notes: true,
      },
    });
    if (!order) {
      return res.status(404).json({ message: "Không tìm thấy đơn hàng" });
    }

    const upperSt = String(order.status || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "_");
    const activeContract = order.customers?.transport_contracts?.[0] || null;
    const defaultCallOutFee = 500000;
    const storagePerDay = 200000;

    let callOutFee = 0;
    let storageFee = 0;
    let feeType = "FREE";
    let reason = "Hủy miễn phí theo quy định (đơn chưa điều xe).";

    if (["DRAFT", "CONFIRMED"].includes(upperSt)) {
      callOutFee = 0;
      storageFee = 0;
      feeType = "FREE";
      reason = "Đơn ở trạng thái Nháp / Đã xác nhận (chưa điều xe) → miễn phí hủy (0 VNĐ).";
    } else if (["READY_FOR_PLANNING", "ASSIGNED", "ACCEPTED"].includes(upperSt)) {
      callOutFee = defaultCallOutFee;
      feeType = "CALL_OUT";
      reason = activeContract
        ? `Gợi ý phí điều xe theo hợp đồng ${activeContract.contract_number || "nguyên tắc"}: ${callOutFee.toLocaleString("vi-VN")} VNĐ.`
        : `Gợi ý phí điều xe & công tài xế: ${callOutFee.toLocaleString("vi-VN")} VNĐ.`;
    } else if (["CUSTOMS_HOLD", "STORED_AT_WAREHOUSE", "PENDING_REDELIVERY"].includes(upperSt)) {
      callOutFee = defaultCallOutFee;
      const meta = parseOrderMeta(order);
      const storedSince = meta?.redirected_at || order.updated_at || order.created_at;
      const days = Math.max(
        1,
        Math.ceil((Date.now() - new Date(storedSince).getTime()) / (24 * 3600 * 1000)),
      );
      storageFee = days * storagePerDay;
      feeType = "CALL_OUT_AND_STORAGE";
      reason = `Gợi ý phí điều xe (${callOutFee.toLocaleString("vi-VN")} VNĐ) + phí lưu kho ${days} ngày (${storageFee.toLocaleString("vi-VN")} VNĐ).`;
    } else {
      feeType = "NOT_CANCELLABLE";
      reason = "Đơn hàng đã bốc hàng hoặc đã đóng, không thể hủy theo quy định.";
    }

    const suggestedFee = callOutFee + storageFee;
    return res.json({
      order_id: Number(order.id),
      order_code: order.order_code,
      status: upperSt,
      fee_type: feeType,
      call_out_fee: callOutFee,
      storage_fee: storageFee,
      suggested_fee: suggestedFee,
      reason,
    });
  } catch (err) {
    console.error("getCancellationFeeSuggestion Exception:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

module.exports = {
  buildOrderWhere,
  serializeOrderRow,
  confirmOrder,
  assignTrip,
  cancelOrder,
  getCancellationFeeSuggestion,
  closeOrder,
};
