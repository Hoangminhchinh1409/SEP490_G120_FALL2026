const prisma = require('../../config/prisma');
const { saveOrderMeta } = require('../../services/orderHelperService');
const { parseOptionalFeeAmount } = require('../../utils/extraFeeRules');

const buildOrderWhere = (idParam) => {
  const clean = String(idParam || '').trim();
  return /^\d+$/.test(clean) ? { id: BigInt(clean) } : { order_code: clean };
};

const statusKey = (status) => String(status || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');

// Không chuyển tắc thông quan / lưu kho cho đơn chưa chốt (nháp, báo giá) hoặc đã kết thúc (huỷ, giao, đóng)
const HOLD_BLOCKED_STATUSES = ['DRAFT', 'PENDING', 'QUOTED', 'CANCELLED', 'CLOSED', 'DELIVERED', 'COMPLETED'];
// "Tiếp tục đơn": đơn đang tắc / lưu kho; hàng bị từ chối nhận đã chở về kho chỉ được giao lại
const RESUME_ALLOWED = {
  CUSTOMS_CLEARED: ['CUSTOMS_HOLD', 'STORED_IN_WAREHOUSE'],
  REDELIVERY: ['CUSTOMS_HOLD', 'STORED_IN_WAREHOUSE', 'DELIVERED_EXCEPTION']
};
const HOLD_REASON_MAX_LENGTH = 500;

// Lỗi khi trạng thái đơn đổi giữa lúc đọc và lúc ghi (VD bấm 2 lần cùng lúc)
const STATE_CHANGED = 'ORDER_STATE_CHANGED';

/** Ngày hẹn giao lại: trống, "DD/MM/YYYY[ HH:mm]" hoặc "YYYY-MM-DD[ HH:mm]", phải là ngày giờ có thật. */
const isValidScheduleText = (value) => {
  const text = String(value).trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?$/.exec(text);
  let y; let mo; let d; let hh; let mm;
  if (m) [, d, mo, y, hh, mm] = m;
  else {
    m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(text);
    if (!m) return false;
    [, y, mo, d, hh, mm] = m;
  }
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  const dayOk = date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(mo) - 1 && date.getUTCDate() === Number(d);
  const timeOk = hh === undefined || (Number(hh) <= 23 && Number(mm) <= 59);
  return dayOk && timeOk;
};

const putOrderOnCustomsHold = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      reason,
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
    if (currentOrder.is_closed || HOLD_BLOCKED_STATUSES.includes(statusKey(currentOrder.status))) {
      return res.status(400).json({
        message: `Đơn hàng đang ở trạng thái ${currentOrder.status}${currentOrder.is_closed ? ' (đã đóng)' : ''}, không thể chuyển sang tắc thông quan / lưu kho.`
      });
    }
    if (typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập lý do tạm giữ đơn (tắc thông quan / lưu kho).' });
    }
    if (reason.trim().length > HOLD_REASON_MAX_LENGTH) {
      return res.status(400).json({ message: `Lý do tạm giữ tối đa ${HOLD_REASON_MAX_LENGTH} ký tự.` });
    }
    let parsedWaiting;
    let parsedStorage;
    try {
      parsedWaiting = parseOptionalFeeAmount(waiting_fee, 'Phí chờ xe');
      parsedStorage = parseOptionalFeeAmount(storage_fee, 'Phí lưu kho');
    } catch (feeErr) {
      return res.status(400).json({ message: feeErr.message });
    }
    const cleanReason = reason.trim();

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

    await prisma.$transaction(async (tx) => {
      // Chỉ ghi khi trạng thái vẫn như lúc đọc (chống bấm trùng / đổi trạng thái giữa chừng)
      const moved = await tx.orders.updateMany({
        where: { id: currentOrder.id, status: currentOrder.status },
        data: {
          status: targetStatus,
          document_status: 'Pending Documents',
          ...(stored_in_warehouse ? { warehouse_name: resolvedWarehouse } : {}),
          updated_at: nowDate
        }
      });
      if (moved.count === 0) throw Object.assign(new Error(STATE_CHANGED), { code: STATE_CHANGED });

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
            reason: `Phí chờ xe do trục trặc thông quan: ${String(cleanReason).slice(0, 180)}`,
            source: 'Dispatcher',
            status: 'Confirmed',
            recorded_by: actorId,
            confirmed_by: actorId,
            confirmed_time: nowDate
          }
        });
        addedFees.push({ fee_type: 'Waiting', label: 'Phí chờ xe / chờ thông quan', amount: parsedWaiting, reason: cleanReason });
      }

      if (parsedStorage > 0) {
        await tx.extra_fees.create({
          data: {
            order_id: currentOrder.id,
            trip_id: activeTripId,
            fee_type: 'Storage',
            amount: BigInt(parsedStorage),
            reason: `Phí lưu kho tạm (${resolvedWarehouse}): ${String(cleanReason).slice(0, 160)}`,
            source: 'Dispatcher',
            status: 'Confirmed',
            recorded_by: actorId,
            confirmed_by: actorId,
            confirmed_time: nowDate
          }
        });
        addedFees.push({ fee_type: 'Storage', label: `Phí lưu kho (${resolvedWarehouse})`, amount: parsedStorage, reason: cleanReason });
      }

      await tx.order_notes.create({
        data: {
          order_id: currentOrder.id,
          content: `[${stored_in_warehouse ? 'LƯU KHO CHỜ THÔNG QUAN' : 'TẮC THÔNG QUAN'}] ${cleanReason}${return_driver ? ' | Đã cho tài xế rút xe về bãi giải phóng phương tiện.' : ''}`,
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
      customs_hold_reason: cleanReason,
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

    const zaloOpsMessage = `[NEXLOG OPS] Đơn #${currentOrder.order_code} (${currentOrder.customers?.company_name || 'Khách hàng'}) bị trục trặc thông quan: ${cleanReason}. Link bộ chứng từ cập nhật từ khách: ${reuploadUrl}`;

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
    if (err?.code === STATE_CHANGED) {
      return res.status(409).json({ message: 'Trạng thái đơn vừa thay đổi, vui lòng tải lại đơn hàng.' });
    }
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
    if (!Object.prototype.hasOwnProperty.call(RESUME_ALLOWED, mode)) {
      return res.status(400).json({ message: 'Cách xử lý không hợp lệ (chỉ nhận "Thông quan xong" hoặc "Giao lại").' });
    }
    const currentKey = statusKey(currentOrder.status);
    if (!RESUME_ALLOWED[mode].includes(currentKey)) {
      return res.status(400).json({
        message: currentKey === 'DELIVERED_EXCEPTION'
          ? 'Hàng bị từ chối nhận chỉ có thể lên chuyến giao lại, không xác nhận thông quan.'
          : `Đơn hàng đang ở trạng thái ${currentOrder.status}, chỉ tiếp tục được đơn đang tắc thông quan hoặc lưu kho.`
      });
    }
    let pWaiting;
    let pStorage;
    let pSeal;
    let pRedelivery;
    try {
      pWaiting = parseOptionalFeeAmount(waiting_fee, 'Phí chờ xe');
      pStorage = parseOptionalFeeAmount(storage_fee, 'Phí lưu kho');
      pSeal = parseOptionalFeeAmount(new_seal_fee, 'Phí kẹp chì mới');
      pRedelivery = parseOptionalFeeAmount(redelivery_fee, 'Phí giao lại');
    } catch (feeErr) {
      return res.status(400).json({ message: feeErr.message });
    }
    if (scheduled_redelivery_date !== undefined && scheduled_redelivery_date !== null && String(scheduled_redelivery_date).trim() !== '') {
      if (typeof scheduled_redelivery_date !== 'string' || !isValidScheduleText(scheduled_redelivery_date)) {
        return res.status(400).json({ message: 'Ngày hẹn giao lại không hợp lệ (định dạng DD/MM/YYYY HH:mm).' });
      }
    }
    const hasLocationId = warehouse_location_id !== undefined && warehouse_location_id !== null && String(warehouse_location_id).trim() !== '';
    if (hasLocationId && !/^\d+$/.test(String(warehouse_location_id).trim())) {
      return res.status(400).json({ message: 'Mã kho không hợp lệ.' });
    }

    const { parseOrderMeta } = require('../../services/orderHelperService');
    const meta = parseOrderMeta(currentOrder);
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const actorId = BigInt(Number(req.user?.id || 3));

    const addedFees = [];

    let nextStatus = 'READY_FOR_PLANNING';
    let nextPickupLocId = currentOrder.pickup_location_id;

    if (mode === 'CUSTOMS_CLEARED' && !meta.driver_returned_from_hold) {
      // Tài xế vẫn đang chờ tại điểm lấy -> trả về ACCEPTED để tiếp tục bốc hàng & sang IN_TRANSIT
      nextStatus = 'ACCEPTED';
    } else if (mode === 'REDELIVERY') {
      // Giao lại từ kho lưu giữ bất kỳ do khách chỉ định (kho ALS hoặc địa chỉ kho khách cung cấp)
      let whLoc = null;
      const customAddr = String(warehouse_address || warehouse_name || currentOrder.warehouse_name || '').trim();
      if (hasLocationId) {
        whLoc = await prisma.locations.findUnique({ where: { id: BigInt(String(warehouse_location_id).trim()) } });
        if (!whLoc) {
          return res.status(404).json({ message: 'Không tìm thấy kho đã chọn.' });
        }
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
      // Chỉ ghi khi đơn vẫn đang ở trạng thái lúc đọc → bấm "Tiếp tục" lần 2 không cộng phí lần nữa
      const moved = await tx.orders.updateMany({
        where: { id: currentOrder.id, status: currentOrder.status },
        data: {
          status: nextStatus,
          document_status: 'APPROVED',
          is_closed: false,
          pickup_location_id: nextPickupLocId,
          ready_for_planning_at: nextStatus === 'READY_FOR_PLANNING' ? nowDate : currentOrder.ready_for_planning_at,
          updated_at: nowDate
        }
      });
      if (moved.count === 0) throw Object.assign(new Error(STATE_CHANGED), { code: STATE_CHANGED });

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
    if (err?.code === STATE_CHANGED) {
      return res.status(409).json({ message: 'Đơn hàng vừa được xử lý, vui lòng tải lại đơn hàng.' });
    }
    console.error('resumeOrderFromHoldOrWarehouse Exception:', err);
    return res.status(500).json({ message: 'Lỗi khi mở lại đơn hàng', error: err.message });
  }
};

module.exports = {
  putOrderOnCustomsHold,
  resumeOrderFromHoldOrWarehouse
};
