const prisma = require('../../config/prisma');
const { serializePrisma, formatDateOnly } = require('../../utils/prismaHelper');
const { saveOrderMeta } = require('../../services/orderHelperService');

const buildOrderWhere = (idParam) => {
  const clean = String(idParam || '').trim();
  return /^\d+$/.test(clean) ? { id: BigInt(clean) } : { order_code: clean };
};

const serializeOrderRow = (row) => {
  if (!row) return null;
  const serialized = serializePrisma(row);
  if (row.requested_pickup_date) {
    serialized.requested_pickup_date = formatDateOnly(row.requested_pickup_date);
  }
  return serialized;
};

// 10. ĐIỀU TÀI XẾ CHỞ HÀNG BỊ TỪ CHỐI VỀ KHO ALS
const redirectOrderToAlsWarehouse = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      location_id,
      warehouse_name,
      close_immediately = false,
      note = ''
    } = req.body || {};

    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id)
    });
    if (!currentOrder) {
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    }

    // 1. Tìm hoặc tạo kho lưu giữ bất kỳ (kho ALS hoặc địa chỉ kho do khách hàng chủ động cung cấp)
    const customWhInput = String(req.body?.warehouse_address || warehouse_name || '').trim();
    let targetLoc = null;
    if (location_id && !isNaN(Number(location_id))) {
      targetLoc = await prisma.locations.findUnique({
        where: { id: BigInt(Number(location_id)) }
      });
    }
    if (!targetLoc && customWhInput) {
      targetLoc = await prisma.locations.findFirst({
        where: {
          OR: [
            { name: { contains: customWhInput, mode: 'insensitive' } },
            { address: { contains: customWhInput, mode: 'insensitive' } }
          ]
        }
      });
      if (!targetLoc) {
        targetLoc = await prisma.locations.create({
          data: {
            name: String(warehouse_name || customWhInput).slice(0, 150),
            address: customWhInput.slice(0, 255),
            customer_id: currentOrder.customer_id || null
          }
        });
      }
    }
    if (!targetLoc) {
      targetLoc = await prisma.locations.findFirst({
        where: { customer_id: null },
        orderBy: { id: 'asc' }
      });
    }

    const resolvedLocId = targetLoc ? targetLoc.id : 1n;
    const resolvedWarehouseName =
      (warehouse_name && String(warehouse_name).trim()) ||
      targetLoc?.name ||
      targetLoc?.address ||
      'Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)';
    const resolvedWarehouseAddress =
      targetLoc?.address || resolvedWarehouseName;

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const actorId = Number(req.user?.id || 3);

    // 2. Tìm chuyến xe đang gắn với đơn hàng này
    const orderStops = await prisma.trip_stops.findMany({
      where: { order_id: currentOrder.id },
      orderBy: { sequence: 'desc' }
    });
    const activeTripId = orderStops[0]?.trip_id || null;

    let createdReturnStop = null;
    let tripCompleted = false;

    if (close_immediately) {
      // Trường hợp xác nhận hàng đã hạ tại kho ALS (hoặc đơn Xuất khẩu đã ở sẵn tại kho ALS) -> Đóng đơn & giải phóng chuyến ngay
      await prisma.orders.update({
        where: { id: currentOrder.id },
        data: {
          status: 'DELIVERED_EXCEPTION',
          is_closed: true,
          warehouse_name: resolvedWarehouseName,
          updated_at: nowDate
        }
      });

      if (activeTripId) {
        await prisma.trip_stops.updateMany({
          where: { trip_id: activeTripId, order_id: currentOrder.id },
          data: { status: 'Done' }
        });
        const remainingStops = await prisma.trip_stops.count({
          where: { trip_id: activeTripId, status: { not: 'Done' } }
        });
        if (remainingStops === 0) {
          tripCompleted = true;
          await prisma.trips.update({
            where: { id: activeTripId },
            data: { status: 'Completed', updated_at: nowDate }
          });
          const tTrucks = await prisma.trip_trucks.findMany({
            where: { trip_id: activeTripId, released_time: null },
            select: { truck_id: true }
          });
          const truckIds = tTrucks.map((t) => t.truck_id).filter(Boolean);
          if (truckIds.length > 0) {
            await prisma.trucks.updateMany({
              where: { id: { in: truckIds } },
              data: { status: 'Available', updated_at: nowDate }
            });
          }
          const tDrivers = await prisma.trip_drivers.findMany({
            where: { trip_id: activeTripId, released_time: null },
            select: { driver_id: true }
          });
          const driverIds = tDrivers.map((d) => d.driver_id).filter(Boolean);
          if (driverIds.length > 0) {
            await prisma.driver_profiles.updateMany({
              where: { id: { in: driverIds } },
              data: { status: 'Active', last_trip_ended_at: nowDate, updated_at: nowDate }
            });
          }
        }
      }
    } else {
      // Thêm 1 điểm dừng mới (Return to ALS Warehouse) vào cuối chuyến xe để tài xế chở hàng về kho ALS
      await prisma.orders.update({
        where: { id: currentOrder.id },
        data: {
          status: 'DELIVERED_EXCEPTION',
          is_closed: false,
          warehouse_name: resolvedWarehouseName,
          updated_at: nowDate
        }
      });

      if (activeTripId) {
        const allTripStops = await prisma.trip_stops.findMany({
          where: { trip_id: activeTripId },
          orderBy: { sequence: 'asc' }
        });

        // Đánh dấu các điểm giao hàng cũ của đơn này đã Done để tài xế chuyển sang điểm dừng Kho ALS mới
        await prisma.trip_stops.updateMany({
          where: {
            trip_id: activeTripId,
            order_id: currentOrder.id,
            stop_type: { not: 'Return' }
          },
          data: { status: 'Done' }
        });

        const existingReturnStop = allTripStops.find(
          (s) =>
            s.order_id === currentOrder.id &&
            String(s.stop_type || '').toUpperCase() === 'RETURN'
        );

        if (existingReturnStop) {
          const updStop = await prisma.trip_stops.update({
            where: { id: existingReturnStop.id },
            data: {
              location_id: resolvedLocId,
              status: existingReturnStop.status === 'Done' ? 'Pending' : existingReturnStop.status
            }
          });
          createdReturnStop = serializePrisma(updStop);
        } else {
          const maxSeq = allTripStops.reduce(
            (max, s) => Math.max(max, Number(s.sequence) || 0),
            0
          );
          const newStop = await prisma.trip_stops.create({
            data: {
              trip_id: activeTripId,
              order_id: currentOrder.id,
              sequence: maxSeq + 1,
              stop_type: 'Return',
              location_id: resolvedLocId,
              planned_arrival: new Date(Date.now() + 30 * 60000),
              status: 'Pending'
            }
          });
          createdReturnStop = serializePrisma(newStop);
        }

        // Đảm bảo chuyến xe đang ở trạng thái In Progress
        await prisma.trips.update({
          where: { id: activeTripId },
          data: { status: 'In Progress', updated_at: nowDate }
        });

        // Gửi thông báo cho tài xế trên chuyến xe
        try {
          const driverModel = require('../../models/driverModel');
          const tripDrivers = await prisma.trip_drivers.findMany({
            where: { trip_id: activeTripId, released_time: null },
            include: { driver_profiles: true }
          });
          for (const td of tripDrivers) {
            const driverUserId = td.driver_profiles?.user_account_id;
            if (driverUserId) {
              await driverModel.createSystemNotification({
                userAccountId: Number(driverUserId),
                targetType: 'TRIP',
                targetId: Number(activeTripId),
                message: `Điều phối viên đã điều chuyến chở hàng hoàn đơn ${currentOrder.order_code} về ${resolvedWarehouseName}. Hãy di chuyển tới kho ALS để hạ hàng!`
              });
            }
          }
        } catch (notifErr) {
          console.warn('redirectOrderToAlsWarehouse notify driver warning:', notifErr.message);
        }
      }
    }

    // Lưu ghi chú & metadata
    try {
      await prisma.order_notes.create({
        data: {
          order_id: currentOrder.id,
          content: close_immediately
            ? `[XÁC NHẬN LƯU KHO ALS & ĐÓNG ĐƠN] Hàng ngoại lệ đã được lưu giữ tại ${resolvedWarehouseName}. ${note ? `Ghi chú: ${note}` : ''}`
            : `[ĐIỀU VỀ KHO ALS] Đã thêm điểm dừng điều tài xế chở hàng bị từ chối về ${resolvedWarehouseName} (${resolvedWarehouseAddress}). ${note ? `Ghi chú: ${note}` : ''}`,
          created_by: BigInt(actorId)
        }
      });
    } catch (nErr) {
      console.warn('redirectOrderToAlsWarehouse order_notes warning:', nErr.message);
    }

    await saveOrderMeta(Number(currentOrder.id), {
      warehouse_name: resolvedWarehouseName,
      redirected_to_warehouse: true,
      redirected_at: nowIso,
      ...(close_immediately ? { closed_at: nowIso } : {})
    }, actorId);

    const freshRow = await prisma.orders.findUnique({ where: { id: currentOrder.id } });
    const updatedOrder = serializeOrderRow(freshRow);

    return res.json({
      success: true,
      message: close_immediately
        ? `Đã xác nhận hạ hàng lưu giữ tại ${resolvedWarehouseName} và đóng đơn ${currentOrder.order_code} thành công!`
        : `Đã điều tài xế chở hàng đơn ${currentOrder.order_code} về ${resolvedWarehouseName}. Điểm dừng mới đã được thêm vào lộ trình tài xế!`,
      order: {
        ...updatedOrder,
        status: close_immediately ? 'CLOSED' : 'DELIVERED_EXCEPTION',
        raw_status: 'DELIVERED_EXCEPTION',
        is_closed: Boolean(close_immediately),
        warehouse_name: resolvedWarehouseName,
        redirected_to_warehouse: true
      },
      return_stop: createdReturnStop,
      trip_completed: tripCompleted
    });
  } catch (err) {
    console.error('redirectOrderToAlsWarehouse Exception:', err);
    return res.status(500).json({ message: 'Lỗi khi điều hướng đơn hàng về kho ALS', error: err.message });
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
            customers: { select: { company_name: true } }
          }
        },
        trips: {
          select: {
            id: true,
            trip_code: true
          }
        },
        users_extra_fees_recorded_byTousers: {
          select: {
            id: true,
            full_name: true,
            username: true
          }
        }
      },
      orderBy: { created_at: 'desc' }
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
      reason: f.reason || '',
      photo_url: f.photo_url || null,
      status: f.status || 'Proposed',
      source: f.source || 'Driver',
      recorded_by: f.recorded_by ? Number(f.recorded_by) : null,
      driver_name: f.users_extra_fees_recorded_byTousers?.full_name || f.users_extra_fees_recorded_byTousers?.username || null,
      created_at: f.created_at ? new Date(f.created_at).toISOString() : null
    }));

    return res.json({ extra_fees: formatted });
  } catch (err) {
    console.error('getExtraFeesForDispatcher Exception:', err);
    return res.status(500).json({ message: 'Lỗi khi tải danh sách phụ phí', error: err.message });
  }
};

// 11. DISPATCHER XÁC NHẬN HOẶC TỪ CHỐI PHỤ PHÍ ĐỀ XUẤT (BUG-ITD-07)
const reviewExtraFee = async (req, res) => {
  try {
    const { id } = req.params;
    const feeIdStr = String(id || '').trim();
    if (!/^\d+$/.test(feeIdStr)) {
      return res.status(400).json({ message: 'Mã phụ phí không hợp lệ' });
    }
    const feeId = BigInt(feeIdStr);

    const { action, status: requestedStatus, note } = req.body || {};
    const decisionRaw = String(action || requestedStatus || '').trim().toUpperCase();
    let targetStatus = null;
    if (['CONFIRM', 'CONFIRMED', 'APPROVE', 'APPROVED'].includes(decisionRaw)) {
      targetStatus = 'CONFIRMED';
    } else if (['REJECT', 'REJECTED', 'DENY'].includes(decisionRaw)) {
      targetStatus = 'REJECTED';
    } else {
      return res.status(400).json({ message: 'Hành động duyệt phụ phí không hợp lệ (CONFIRM hoặc REJECT)' });
    }

    const existing = await prisma.extra_fees.findUnique({ where: { id: feeId } });
    if (!existing) {
      return res.status(404).json({ message: 'Không tìm thấy khoản phụ phí cần duyệt' });
    }

    const actorId = BigInt(Number(req.user?.id || 22));
    const updated = await prisma.extra_fees.update({
      where: { id: feeId },
      data: {
        status: targetStatus,
        confirmed_by: actorId,
        confirmed_time: new Date(),
        ...(targetStatus === 'REJECTED' && note && String(note).trim()
          ? { reject_reason: String(note).trim() }
          : {}),
        ...(note && String(note).trim()
          ? { reason: `${existing.reason || ''} [Điều phối ghi chú: ${String(note).trim()}]`.trim() }
          : {})
      }
    });

    // Nếu xác nhận phụ phí -> tự động gửi email thông báo cho khách hàng
    let emailSent = false;
    if (targetStatus === 'CONFIRMED' && updated.order_id) {
      try {
        const { sendExtraFeeNotificationEmail } = require('../../services/emailService');
        const { parseOrderMeta } = require('../../services/orderHelperService');
        const orderRow = await prisma.orders.findUnique({
          where: { id: updated.order_id },
          include: { customers: true, order_notes: true, extra_fees: true }
        });
        if (orderRow) {
          const meta = parseOrderMeta(orderRow);
          const customerEmail = meta.customer_email || orderRow.customers?.email || meta.accounting_email || null;
          const totalConfirmedExtras = (orderRow.extra_fees || [])
            .filter((f) => String(f.status || '').toUpperCase() === 'CONFIRMED')
            .reduce((s, f) => s + Number(f.amount || 0), 0);
          if (customerEmail) {
            const mailRes = await sendExtraFeeNotificationEmail({
              customerEmail,
              customerName: orderRow.customers?.company_name || orderRow.receiver_name || 'Quý khách',
              orderCode: orderRow.order_code,
              fees: [{
                fee_type: updated.fee_type,
                label: updated.fee_type,
                amount: Number(updated.amount || 0),
                reason: updated.reason || 'Phụ phí phát sinh thực tế'
              }],
              baseAgreedPrice: Number(orderRow.agreed_price || 0),
              totalExtraFees: totalConfirmedExtras,
              note: note ? String(note).trim() : ''
            });
            emailSent = Boolean(mailRes?.success);
          }
        }
      } catch (mailErr) {
        console.warn('reviewExtraFee email warning:', mailErr.message);
      }
    }

    // Thông báo cho tài xế đề xuất phụ phí khi Điều phối viên duyệt / từ chối
    if (existing.recorded_by && existing.recorded_by !== actorId) {
      try {
        const amountText = Number(updated.amount || 0).toLocaleString('vi-VN');
        const reasonNote = note && String(note).trim() ? ` Lý do: ${String(note).trim()}` : '';
        await prisma.notifications.create({
          data: {
            user_account_id: existing.recorded_by,
            target_type: 'EXTRA_FEE',
            target_id: updated.trip_id || updated.id,
            message:
              targetStatus === 'CONFIRMED'
                ? `Đề xuất phụ phí (${updated.fee_type} - ${amountText} VNĐ) của bạn đã được Điều phối viên duyệt.`
                : `Đề xuất phụ phí (${updated.fee_type} - ${amountText} VNĐ) của bạn đã bị từ chối.${reasonNote}`,
            created_time: new Date()
          }
        });
      } catch (notifyErr) {
        console.warn('reviewExtraFee driver notification warning:', notifyErr.message);
      }
    }

    return res.json({
      message: targetStatus === 'CONFIRMED'
        ? (emailSent
            ? 'Đã xác nhận khoản phụ phí, cộng vào đơn hàng và gửi email thông báo tới khách hàng!'
            : 'Đã xác nhận khoản phụ phí và cộng vào tổng phụ phí đơn hàng!')
        : 'Đã từ chối khoản phụ phí đề xuất.',
      email_sent: emailSent,
      extra_fee: {
        id: Number(updated.id),
        order_id: updated.order_id ? Number(updated.order_id) : null,
        trip_id: updated.trip_id ? Number(updated.trip_id) : null,
        fee_type: updated.fee_type,
        amount: Number(updated.amount || 0),
        reason: updated.reason,
        photo_url: updated.photo_url,
        status: updated.status
      }
    });
  } catch (err) {
    console.error('reviewExtraFee Exception:', err);
    return res.status(500).json({ message: 'Lỗi khi xử lý duyệt phụ phí', error: err.message });
  }
};

// 12. TẮC THÔNG QUAN / LƯU KHO CHỜ BỔ SUNG CHỨNG TỪ (Tùy chọn rút xe về & ghi nhận phí chờ / phí lưu kho + gửi Gmail khách)
const putOrderOnCustomsHold = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      reason = 'Chứng từ thông quan chưa hợp lệ, chờ khách hàng bổ sung cho đội Ops',
      stored_in_warehouse = false,
      warehouse_name = '',
      return_driver = false,
      waiting_fee = 0,
      storage_fee = 0
    } = req.body || {};

    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
      include: { customers: true, order_notes: true, extra_fees: true }
    });
    if (!currentOrder) {
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    }

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const actorId = BigInt(Number(req.user?.id || 3));
    const targetStatus = stored_in_warehouse ? 'STORED_IN_WAREHOUSE' : 'CUSTOMS_HOLD';
    const resolvedWarehouse = String(warehouse_name || currentOrder.warehouse_name || 'Kho lưu giữ ALS Nội Bài').trim();

    const orderStops = await prisma.trip_stops.findMany({
      where: { order_id: currentOrder.id },
      orderBy: { sequence: 'desc' }
    });
    const activeTripId = orderStops[0]?.trip_id || null;

    const addedFees = [];
    const parsedWaiting = Math.round(Number(waiting_fee || 0));
    const parsedStorage = Math.round(Number(storage_fee || 0));

    await prisma.$transaction(async (tx) => {
      await tx.orders.update({
        where: { id: currentOrder.id },
        data: {
          status: targetStatus,
          document_status: 'Pending Documents',
          ...(stored_in_warehouse ? { warehouse_name: resolvedWarehouse } : {}),
          updated_at: nowDate
        }
      });

      // Nếu tài xế chờ quá lâu -> cho phép rút xe về bãi để giải phóng xe & tài xế, tránh kẹt đội xe
      if (return_driver && activeTripId) {
        const otherActiveStops = await tx.trip_stops.count({
          where: {
            trip_id: activeTripId,
            order_id: { not: currentOrder.id },
            orders: { status: { notIn: ['CANCELLED', 'Cancelled', 'CLOSED', 'Closed'] } }
          }
        });
        if (otherActiveStops === 0) {
          await tx.trips.updateMany({
            where: { id: activeTripId },
            data: { status: 'Cancelled', updated_at: nowDate }
          });
          const tTrucks = await tx.trip_trucks.findMany({
            where: { trip_id: activeTripId, released_time: null },
            select: { truck_id: true }
          });
          const truckIds = tTrucks.map((t) => t.truck_id).filter(Boolean);
          if (truckIds.length > 0) {
            await tx.trucks.updateMany({
              where: { id: { in: truckIds }, deleted_at: null },
              data: { status: 'AVAILABLE', updated_at: nowDate }
            });
          }
          await tx.trip_trucks.updateMany({
            where: { trip_id: activeTripId, released_time: null },
            data: { released_time: nowDate }
          });
          await tx.trip_drivers.updateMany({
            where: { trip_id: activeTripId, released_time: null },
            data: { released_time: nowDate }
          });
        }
      }

      if (parsedWaiting > 0) {
        await tx.extra_fees.create({
          data: {
            order_id: currentOrder.id,
            trip_id: activeTripId,
            fee_type: 'Waiting',
            amount: BigInt(parsedWaiting),
            reason: `Phí chờ xe do trục trặc thông quan: ${String(reason).slice(0, 180)}`,
            source: 'Dispatcher',
            status: 'Confirmed',
            recorded_by: actorId,
            confirmed_by: actorId,
            confirmed_time: nowDate
          }
        });
        addedFees.push({ fee_type: 'Waiting', label: 'Phí chờ xe / chờ thông quan', amount: parsedWaiting, reason });
      }

      if (parsedStorage > 0) {
        await tx.extra_fees.create({
          data: {
            order_id: currentOrder.id,
            trip_id: activeTripId,
            fee_type: 'Storage',
            amount: BigInt(parsedStorage),
            reason: `Phí lưu kho tạm (${resolvedWarehouse}): ${String(reason).slice(0, 160)}`,
            source: 'Dispatcher',
            status: 'Confirmed',
            recorded_by: actorId,
            confirmed_by: actorId,
            confirmed_time: nowDate
          }
        });
        addedFees.push({ fee_type: 'Storage', label: `Phí lưu kho (${resolvedWarehouse})`, amount: parsedStorage, reason });
      }

      await tx.order_notes.create({
        data: {
          order_id: currentOrder.id,
          content: `[${stored_in_warehouse ? 'LƯU KHO CHỜ THÔNG QUAN' : 'TẮC THÔNG QUAN'}] ${reason}${return_driver ? ' | Đã cho tài xế rút xe về bãi giải phóng phương tiện.' : ''}`,
          created_by: actorId
        }
      });
    });

    const { parseOrderMeta } = require('../../services/orderHelperService');
    const meta = parseOrderMeta(currentOrder);
    const token = (currentOrder.tracking_token || currentOrder.order_code || '').trim();
    const frontendBase = String(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const reuploadUrl = `${frontendBase}/customer/order-documents/${token}`;

    await saveOrderMeta(Number(currentOrder.id), {
      customs_hold_reason: reason,
      customs_hold_at: nowIso,
      stored_in_warehouse: Boolean(stored_in_warehouse),
      driver_returned_from_hold: Boolean(return_driver),
      warehouse_name: stored_in_warehouse ? resolvedWarehouse : (meta.warehouse_name || null)
    }, Number(actorId));

    // Gửi Gmail thông báo phụ phí (nếu có phát sinh phí chờ / lưu kho)
    let emailSent = false;
    const customerEmail = meta.customer_email || currentOrder.customers?.email || meta.accounting_email || null;
    if (addedFees.length > 0 && customerEmail) {
      try {
        const { sendExtraFeeNotificationEmail } = require('../../services/emailService');
        const allConfirmed = (currentOrder.extra_fees || [])
          .filter((f) => String(f.status || '').toUpperCase() === 'CONFIRMED')
          .reduce((s, f) => s + Number(f.amount || 0), 0) + parsedWaiting + parsedStorage;
        const mailRes = await sendExtraFeeNotificationEmail({
          customerEmail,
          customerName: currentOrder.customers?.company_name || currentOrder.receiver_name || 'Quý khách',
          orderCode: currentOrder.order_code,
          fees: addedFees,
          baseAgreedPrice: Number(currentOrder.agreed_price || 0),
          totalExtraFees: allConfirmed,
          note: `Đơn hàng tạm chuyển trạng thái ${stored_in_warehouse ? 'Lưu kho chờ thông quan' : 'Tắc thông quan'}. Vui lòng bổ sung chứng từ hợp lệ tại: ${reuploadUrl}`
        });
        emailSent = Boolean(mailRes?.success);
      } catch (mailErr) {
        console.warn('putOrderOnCustomsHold email warning:', mailErr.message);
      }
    }

    const zaloOpsMessage = `[NEXLOG OPS] Đơn #${currentOrder.order_code} (${currentOrder.customers?.company_name || 'Khách hàng'}) bị trục trặc thông quan: ${reason}. Link bộ chứng từ cập nhật từ khách: ${reuploadUrl}`;

    return res.json({
      success: true,
      message: return_driver
        ? `Đã chuyển đơn ${currentOrder.order_code} sang ${stored_in_warehouse ? 'Lưu kho chờ thông quan' : 'Tắc thông quan'} và rút xe về giải phóng phương tiện.`
        : `Đã chuyển đơn ${currentOrder.order_code} sang ${stored_in_warehouse ? 'Lưu kho chờ thông quan' : 'Tắc thông quan'}.`,
      status: targetStatus,
      email_sent: emailSent,
      reupload_url: reuploadUrl,
      zalo_ops_message: zaloOpsMessage,
      added_fees: addedFees
    });
  } catch (err) {
    console.error('putOrderOnCustomsHold Exception:', err);
    return res.status(500).json({ message: 'Lỗi khi chuyển trạng thái tắc thông quan / lưu kho', error: err.message });
  }
};

// 13. TIẾP TỤC ĐƠN TỪ TRẠNG THÁI TẮC THÔNG QUAN HOẶC LÊN CHUYẾN GIAO LẠI TỪ KHO ALS (XE MỚI, TÀI XẾ MỚI, CHÌ MỚI)
const resumeOrderFromHoldOrWarehouse = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      mode = 'REDELIVERY', // 'CUSTOMS_CLEARED' | 'REDELIVERY'
      warehouse_location_id = null,
      warehouse_name = '',
      warehouse_address = '',
      scheduled_redelivery_date = '',
      waiting_fee = 0,
      storage_fee = 0,
      new_seal_fee = 0,
      redelivery_fee = 0,
      note = ''
    } = req.body || {};

    const currentOrder = await prisma.orders.findFirst({
      where: buildOrderWhere(id),
      include: { customers: true, order_notes: true, extra_fees: true }
    });
    if (!currentOrder) {
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng' });
    }

    const { parseOrderMeta } = require('../../services/orderHelperService');
    const meta = parseOrderMeta(currentOrder);
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const actorId = BigInt(Number(req.user?.id || 3));

    const addedFees = [];
    const pWaiting = Math.round(Number(waiting_fee || 0));
    const pStorage = Math.round(Number(storage_fee || 0));
    const pSeal = Math.round(Number(new_seal_fee || 0));
    const pRedelivery = Math.round(Number(redelivery_fee || 0));

    let nextStatus = 'READY_FOR_PLANNING';
    let nextPickupLocId = currentOrder.pickup_location_id;

    if (mode === 'CUSTOMS_CLEARED' && !meta.driver_returned_from_hold) {
      // Tài xế vẫn đang chờ tại điểm lấy -> trả về ACCEPTED để tiếp tục bốc hàng & sang IN_TRANSIT
      nextStatus = 'ACCEPTED';
    } else if (mode === 'REDELIVERY') {
      // Giao lại từ kho lưu giữ bất kỳ do khách chỉ định (kho ALS hoặc địa chỉ kho khách cung cấp)
      let whLoc = null;
      const customAddr = String(warehouse_address || warehouse_name || currentOrder.warehouse_name || '').trim();
      if (warehouse_location_id && !isNaN(Number(warehouse_location_id))) {
        whLoc = await prisma.locations.findUnique({ where: { id: BigInt(Number(warehouse_location_id)) } });
      } else if (customAddr) {
        whLoc = await prisma.locations.findFirst({
          where: { OR: [{ name: { contains: customAddr, mode: 'insensitive' } }, { address: { contains: customAddr, mode: 'insensitive' } }] }
        });
        if (!whLoc) {
          whLoc = await prisma.locations.create({
            data: {
              name: String(warehouse_name || customAddr).slice(0, 100),
              address: customAddr.slice(0, 255),
              type: 'CUSTOMER_SITE',
              province: 'Hà Nội',
              customer_id: currentOrder.customer_id || null
            }
          });
        }
      }
      if (whLoc) nextPickupLocId = whLoc.id;
      nextStatus = 'READY_FOR_PLANNING';
    }

    await prisma.$transaction(async (tx) => {
      await tx.orders.update({
        where: { id: currentOrder.id },
        data: {
          status: nextStatus,
          document_status: 'APPROVED',
          is_closed: false,
          pickup_location_id: nextPickupLocId,
          ready_for_planning_at: nextStatus === 'READY_FOR_PLANNING' ? nowDate : currentOrder.ready_for_planning_at,
          updated_at: nowDate
        }
      });

      const feeEntries = [
        { amount: pWaiting, type: 'Waiting', label: 'Phí chờ xe', reason: note || 'Phí chờ xe tại điểm lấy/giao hàng' },
        { amount: pStorage, type: 'Storage', label: 'Phí lưu kho ALS', reason: note || 'Phí lưu kho chờ giao lại / thông quan' },
        { amount: pSeal, type: 'Seal', label: 'Phí kẹp niêm phong chì mới', reason: note || 'Cấp kẹp chì mới cho chuyến giao lại' },
        { amount: pRedelivery, type: 'Redelivery', label: 'Phí điều xe & công tài xế giao lại', reason: note || 'Chi phí điều xe mới và tài xế giao lại từ kho ALS' }
      ];

      for (const fe of feeEntries) {
        if (fe.amount > 0) {
          await tx.extra_fees.create({
            data: {
              order_id: currentOrder.id,
              fee_type: fe.type,
              amount: BigInt(fe.amount),
              reason: String(fe.reason).slice(0, 255),
              source: 'Dispatcher',
              status: 'Confirmed',
              recorded_by: actorId,
              confirmed_by: actorId,
              confirmed_time: nowDate
            }
          });
          addedFees.push(fe);
        }
      }

      await tx.order_notes.create({
        data: {
          order_id: currentOrder.id,
          content: mode === 'REDELIVERY'
            ? `[LÊN CHUYẾN GIAO LẠI TỪ KHO ALS] Chuẩn bị điều xe mới, tài xế mới & kẹp chì mới${scheduled_redelivery_date ? ` (Lịch hẹn: ${scheduled_redelivery_date})` : ''}. ${note || ''}`
            : `[THÔNG QUAN HOÀN TẤT] Chứng từ hợp lệ đã được cập nhật cho đội Ops. Đơn chuyển sang ${nextStatus} để tiếp tục bốc hàng & vận chuyển.`,
          created_by: actorId
        }
      });
    });

    await saveOrderMeta(Number(currentOrder.id), {
      resumed_at: nowIso,
      resume_mode: mode,
      scheduled_redelivery_date: scheduled_redelivery_date || null,
      stored_in_warehouse: false,
      redirected_to_warehouse: false,
      driver_returned_from_hold: false
    }, Number(actorId));

    // Nếu thông quan hoàn tất & tài xế vẫn đang đợi tại điểm lấy -> gửi thông báo mở khóa cho tài xế
    if (mode === 'CUSTOMS_CLEARED' && !meta.driver_returned_from_hold) {
      try {
        const driverModel = require('../../models/driverModel');
        const activeStops = await prisma.trip_stops.findMany({
          where: { order_id: currentOrder.id, status: { not: 'Done' } },
          select: { trip_id: true }
        });
        const tripIds = [...new Set(activeStops.map((s) => s.trip_id).filter(Boolean))];
        if (tripIds.length > 0) {
          const tripDrivers = await prisma.trip_drivers.findMany({
            where: { trip_id: { in: tripIds }, released_time: null },
            include: { driver_profiles: true }
          });
          for (const td of tripDrivers) {
            const driverUserId = td.driver_profiles?.user_account_id;
            if (driverUserId) {
              await driverModel.createSystemNotification({
                userAccountId: Number(driverUserId),
                targetType: 'TRIP',
                targetId: Number(tripIds[0]),
                message: `[THÔNG QUAN HOÀN TẤT] Đơn ${currentOrder.order_code} đã hoàn tất thông quan. Bạn có thể bấm Bắt đầu bốc hàng để tiếp tục hành trình!`
              });
            }
          }
        }
      } catch (notifErr) {
        console.warn('resumeOrderFromHoldOrWarehouse notify driver warning:', notifErr.message);
      }
    }

    // Gửi Gmail xác nhận phụ phí cho khách hàng nếu có phát sinh
    let emailSent = false;
    const customerEmail = meta.customer_email || currentOrder.customers?.email || meta.accounting_email || null;
    if (addedFees.length > 0 && customerEmail) {
      try {
        const { sendExtraFeeNotificationEmail } = require('../../services/emailService');
        const totalConfirmed = (currentOrder.extra_fees || [])
          .filter((f) => String(f.status || '').toUpperCase() === 'CONFIRMED')
          .reduce((s, f) => s + Number(f.amount || 0), 0) + pWaiting + pStorage + pSeal + pRedelivery;
        const mailRes = await sendExtraFeeNotificationEmail({
          customerEmail,
          customerName: currentOrder.customers?.company_name || currentOrder.receiver_name || 'Quý khách',
          orderCode: currentOrder.order_code,
          fees: addedFees,
          baseAgreedPrice: Number(currentOrder.agreed_price || 0),
          totalExtraFees: totalConfirmed,
          note: mode === 'REDELIVERY'
            ? `Đơn hàng đã được xếp lịch giao lại từ kho ALS${scheduled_redelivery_date ? ` vào ${scheduled_redelivery_date}` : ''} bằng xe mới, tài xế mới và số chì mới.`
            : 'Hồ sơ thông quan đã hoàn tất, đơn hàng tiếp tục hành trình vận chuyển.'
        });
        emailSent = Boolean(mailRes?.success);
      } catch (mailErr) {
        console.warn('resumeOrderFromHoldOrWarehouse email warning:', mailErr.message);
      }
    }

    return res.json({
      success: true,
      message: mode === 'REDELIVERY'
        ? `Đã mở lại đơn ${currentOrder.order_code} về Sẵn sàng xếp xe để điều xe mới, tài xế mới và kẹp chì mới từ kho ALS!`
        : `Đã xác nhận thông quan hoàn tất — đơn ${currentOrder.order_code} đã chuyển sang ${nextStatus}.`,
      status: nextStatus,
      email_sent: emailSent,
      added_fees: addedFees
    });
  } catch (err) {
    console.error('resumeOrderFromHoldOrWarehouse Exception:', err);
    return res.status(500).json({ message: 'Lỗi khi mở lại đơn hàng', error: err.message });
  }
};

module.exports = {
  redirectOrderToAlsWarehouse,
  getExtraFeesForDispatcher,
  reviewExtraFee,
  putOrderOnCustomsHold,
  resumeOrderFromHoldOrWarehouse
};
