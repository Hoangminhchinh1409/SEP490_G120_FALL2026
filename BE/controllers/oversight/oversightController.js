const prisma = require('../../config/prisma');
const { parseOrderMeta } = require('../../services/orderHelperService');
const oversightService = require('../../services/oversightService');
const { serializePrisma, toBigInt, toNum } = require('../../utils/prismaHelper');
const workloadFlags = require('../../services/oversight/orderWorkloadFlags');
const deliveredOrdersReportService = require('../../services/oversight/deliveredOrdersReportService');
const accountingService = require('../../services/oversight/accountingConfirmationService');

const CLOSED_ORDERS_LOOKBACK_DAYS = 30;

/**
 * Oversight Controller — Nhóm chức năng Giám sát Vận hành, Khối lượng Đơn & Báo cáo Hiệu suất
 */

const parsePeriodRange = oversightService.parsePeriodRange;

// ==========================================
// A. DISPATCHER DASHBOARD STATS
// ==========================================

const DISPATCHER_STATS_CACHE_TTL_MS = 10000;
let dispatcherStatsCache = { data: null, expiresAt: 0 };
let dispatcherStatsInflight = null;

const getDispatcherDashboardStats = async (req, res) => {
  try {
    const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    const now = Date.now();
    if (!forceRefresh && dispatcherStatsCache.data && dispatcherStatsCache.expiresAt > now) {
      return res.json(dispatcherStatsCache.data);
    }
    if (!forceRefresh && dispatcherStatsInflight) {
      const payload = await dispatcherStatsInflight;
      return res.json(payload);
    }

    const computePromise = (async () => {
    const [ordersRaw, trucks, trips, incidents] = await Promise.all([
      prisma.orders.findMany({
        select: {
          id: true,
          order_code: true,
          status: true,
          agreed_price: true,
          customer_id: true,
          created_at: true,
          order_cargos: {
            select: {
              actual_weight_kg: true,
              chargeable_weight_kg: true
            }
          },
          order_notes: {
            where: {
              content: { startsWith: '[META_' }
            },
            select: { content: true }
          }
        }
      }),
      prisma.trucks.findMany({
        where: { deleted_at: null },
        select: { status: true }
      }),
      prisma.trips.findMany({ select: { status: true } }),
      prisma.incidents.findMany({ select: { id: true, type: true, status: true } })
    ]);

    const orders = serializePrisma(ordersRaw || []);
    const orderList = orders.map((o) => {
      const meta = parseOrderMeta(o);
      const cargos = Array.isArray(o.order_cargos) ? o.order_cargos : o.order_cargos ? [o.order_cargos] : [];
      const weight = cargos.reduce(
        (s, c) =>
          s +
          Math.max(
            Number(c.chargeable_weight) || Number(c.chargeable_weight_kg) || 0,
            Number(c.weight_kg) || Number(c.actual_weight_kg) || 0
          ),
        0
      );
      return {
        ...o,
        cargos,
        cancel_reason: meta.cancel_reason || null,
        cancel_fee: Number(meta.cancel_fee || 0),
        cancelled_at: meta.cancelled_at || null,
        weight
      };
    });

    const isCancelled = (o) => o.status === 'CANCELLED' || !!o.cancel_reason || !!o.cancelled_at;
    const nonCancelledOrders = orderList.filter((o) => !isCancelled(o));

    const totalOrders = nonCancelledOrders.length;
    const deliveredOrders = nonCancelledOrders.filter((o) => o.status === 'DELIVERED' || o.status === 'CLOSED').length;
    const readyOrders = nonCancelledOrders.filter((o) => o.status === 'READY_FOR_PLANNING').length;
    const assignedOrders = nonCancelledOrders.filter((o) => o.status === 'ASSIGNED').length;
    const inTransitOrders = nonCancelledOrders.filter((o) => o.status === 'IN_TRANSIT').length;
    const confirmedOrders = nonCancelledOrders.filter((o) => o.status === 'CONFIRMED').length;
    const cancelledOrders = orderList.filter((o) => isCancelled(o)).length;

    const availableTrucks = (trucks || []).filter((t) =>
      ['AVAILABLE', 'ACTIVE'].includes(String(t.status || '').trim().toUpperCase())
    ).length;
    const activeTripsCount = (trips || []).filter((t) =>
      ['IN_PROGRESS', 'ASSIGNED', 'IN_TRANSIT', 'ACCEPTED', 'LOADING_STARTED', 'LOADING_DONE'].includes(
        String(t.status || '').trim().toUpperCase().replace(/\s+/g, '_')
      )
    ).length;
    const openIncidents = (incidents || []).filter((i) => !['RESOLVED', 'DONE', 'CLOSED'].includes(String(i.status || '').toUpperCase())).length;

    const totalRevenue = orderList.reduce((sum, o) => {
      if (isCancelled(o)) {
        return sum + (Number(o.cancel_fee) || 0);
      }
      if (String(o.status || '').toUpperCase() === 'DRAFT') {
        return sum;
      }
      return sum + (Number(o.agreed_price) || 0);
    }, 0);

    const totalWeight = nonCancelledOrders.reduce((s, o) => s + o.weight, 0);

    const payload = {
      kpi: {
        total_orders: totalOrders,
        ready_for_planning: readyOrders,
        assigned_orders: assignedOrders,
        confirmed_orders: confirmedOrders,
        in_transit_orders: inTransitOrders,
        delivered_orders: deliveredOrders,
        cancelled_orders: cancelledOrders,
        available_trucks: availableTrucks,
        total_trucks: (trucks || []).length,
        active_trips: activeTripsCount,
        open_incidents: openIncidents,
        total_revenue: totalRevenue,
        total_weight_kg: Math.round(totalWeight)
      },
      incidentsSummary: (incidents || []).map((inc) => ({
        id: inc.id !== undefined && inc.id !== null ? Number(inc.id) : null,
        type: inc.type || 'OTHER',
        status: inc.status || 'Open'
      }))
    };

    dispatcherStatsCache = {
      data: payload,
      expiresAt: Date.now() + DISPATCHER_STATS_CACHE_TTL_MS
    };
    return payload;
    })().finally(() => {
      dispatcherStatsInflight = null;
    });

    dispatcherStatsInflight = computePromise;
    const payload = await computePromise;
    return res.json(payload);
  } catch (err) {
    console.error('getDispatcherDashboardStats error:', err);
    return res.status(500).json({ message: 'Lỗi tải thống kê tổng quan' });
  }
};

// ==========================================
// B. MANAGER PERFORMANCE OVERSIGHT (SCREEN 16 & 41)
// ==========================================

const getCurrentPeriodGMT7 = () =>
  new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);

const getPerformanceOverview = async (req, res) => {
  const periodStr = req.query.period || getCurrentPeriodGMT7();
  try {
    const refresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    const result = await oversightService.getPerformanceOverview(periodStr, { refresh });
    return res.json(result);
  } catch (error) {
    if (error?.statusCode >= 400 && error.statusCode < 500) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error('[oversightController] getPerformanceOverview Error:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi tải báo cáo tổng quan.' });
  }
};

const getDriverPerformance = async (req, res) => {
  const periodStr = req.query.period || 'ALL';
  try {
    const refresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    const result = await oversightService.getDriverPerformance(periodStr, { refresh });
    return res.json(result);
  } catch (error) {
    if (error?.statusCode >= 400 && error.statusCode < 500) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error('[oversightController] getDriverPerformance Error:', error);
    return res.status(500).json({ message: 'Lỗi máy chủ khi tải báo cáo hiệu suất tài xế.' });
  }
};

// ==========================================
// C. ORDER WORKLOAD & REASSIGN
// ==========================================

const getOrderWorkload = async (req, res) => {
  try {
    const now = new Date();
    // Đơn đã đóng chỉ lấy 30 ngày gần nhất để danh sách không phình theo thời gian
    const closedSince = new Date(now.getTime() - CLOSED_ORDERS_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

    const [dispatchersRaw, ordersRaw, settingsRaw, accountingOverview] = await Promise.all([
      prisma.users.findMany({
        where: { role_id: 3n },
        select: { id: true, username: true, full_name: true, email: true, phone: true, role_id: true, status: true },
        orderBy: { id: 'asc' }
      }),
      prisma.orders.findMany({
        where: {
          OR: [{ is_closed: false }, { updated_at: { gte: closedSince } }]
        },
        select: {
          id: true,
          order_code: true,
          order_type: true,
          status: true,
          is_closed: true,
          document_status: true,
          responsible_dispatcher_id: true,
          agreed_price: true,
          receiver_name: true,
          receiver_phone: true,
          tracking_token: true,
          vendor_id: true,
          waiting_too_long: true,
          late_risk: true,
          created_at: true,
          ready_for_planning_at: true,
          updated_at: true,
          users_orders_responsible_dispatcher_idTousers: {
            select: { id: true, username: true, full_name: true, status: true }
          },
          order_status_history: {
            select: { status: true, changed_at: true },
            orderBy: { changed_at: 'desc' },
            take: 10
          },
          _count: {
            select: { trip_stops: true }
          }
        },
        orderBy: { id: 'desc' }
      }),
      prisma.system_settings.findMany({
        where: { key: { in: ['waiting_too_long_hours', 'document_deadline_hours'] } },
        select: { key: true, value: true }
      }),
      // Trạng thái kế toán của đơn đã giao — lỗi phần này không làm hỏng màn Khối lượng đơn
      accountingService.getAccountingOverview().catch((err) => {
        console.warn('getOrderWorkload accounting overview warning:', err.message);
        return null;
      })
    ]);

    const settingsMap = {};
    (settingsRaw || []).forEach((s) => {
      settingsMap[s.key] = s.value;
    });
    // Lưu ý: waiting_too_long_minutes là ngưỡng chờ TẠI ĐIỂM DỪNG (BR-22, MSG68), không dùng cho đơn
    const waitingHours = workloadFlags.parseSettingNumber(
      settingsMap.waiting_too_long_hours,
      workloadFlags.DEFAULT_WAITING_HOURS
    );
    const docDeadlineHours = workloadFlags.parseSettingNumber(
      settingsMap.document_deadline_hours,
      workloadFlags.DEFAULT_DOC_DEADLINE_HOURS
    );

    const dispatchersData = serializePrisma(dispatchersRaw || []);
    const dispatcherStatusById = new Map(
      dispatchersData.map((d) => [Number(d.id), String(d.status || 'ACTIVE').toUpperCase()])
    );

    const processedOrders = (ordersRaw || []).map((o) => {
      const flags = workloadFlags.evaluateOrderFlags(o, {
        now,
        waitingHours,
        docDeadlineHours,
        hasTrip: Number(o._count?.trip_stops || 0) > 0
      });

      const dispatcher = o.users_orders_responsible_dispatcher_idTousers || null;
      const dispatcherId = toNum(o.responsible_dispatcher_id);
      const dispatcherStatus = String(
        dispatcher?.status || dispatcherStatusById.get(Number(dispatcherId)) || 'ACTIVE'
      ).toUpperCase();
      const dispatcherInactive = Boolean(dispatcherId) && dispatcherStatus !== 'ACTIVE';

      const flagTypes = [...flags.flagTypes];
      const reasons = flags.flagReason ? [flags.flagReason] : [];
      if (flags.isActive && dispatcherInactive) {
        flagTypes.unshift(workloadFlags.FLAG_TYPES.DISPATCHER_INACTIVE);
        reasons.unshift('ĐPV phụ trách đã bị khóa');
      }

      const ageHours = flags.ageHours;
      const hoursRounded = Math.floor(ageHours);
      const ageLabel = hoursRounded > 0 ? `${hoursRounded}h` : `${Math.max(1, Math.round(ageHours * 60))}m`;

      return {
        id: toNum(o.id),
        order_code: o.order_code,
        code: o.order_code,
        order_type: o.order_type || 'Export',
        status: o.status,
        status_key: flags.statusUpper,
        is_closed: flags.isClosed,
        is_active: flags.isActive,
        document_status: o.document_status || 'PENDING',
        responsible_dispatcher_id: dispatcherId,
        dispatcher_name: dispatcher?.full_name || dispatcher?.username || 'Chưa phân công',
        dispatcher_status: dispatcherStatus,
        dispatcher_inactive: dispatcherInactive,
        agreed_price: toNum(o.agreed_price),
        created_at: o.created_at,
        status_entered_at: flags.statusEnteredAt,
        age_hours: Math.round(ageHours * 10) / 10,
        age_label: ageLabel,
        threshold_hours: flags.thresholdHours,
        time_in_status: `${o.status || 'Đang xử lý'} ${ageLabel}`,
        waiting_too_long: flagTypes.includes(workloadFlags.FLAG_TYPES.WAITING_TOO_LONG),
        overdue_docs: flagTypes.includes(workloadFlags.FLAG_TYPES.OVERDUE_DOCS),
        late_risk: flagTypes.includes(workloadFlags.FLAG_TYPES.LATE_RISK),
        flag_types: flagTypes,
        is_flagged: flagTypes.length > 0,
        flag_reason: reasons.join(' · '),
        tracking_token: o.tracking_token,
        accounting: accountingOverview?.byId.get(String(o.id)) || null
      };
    });

    const dispatcherWorkload = dispatchersData.map((d) => {
      const assigned = processedOrders.filter((o) => Number(o.responsible_dispatcher_id) === Number(d.id));
      const activeCount = assigned.filter((o) => o.is_active).length;
      const flaggedCount = assigned.filter((o) => o.is_flagged).length;
      const load = workloadFlags.evaluateDispatcherLoad(activeCount);

      return {
        id: toNum(d.id),
        username: d.username,
        full_name: d.full_name || d.username,
        name: d.full_name || d.username,
        email: d.email,
        phone: d.phone,
        status: String(d.status || 'ACTIVE').toUpperCase(),
        total_orders: assigned.length,
        active_orders: activeCount,
        flagged_orders: flaggedCount,
        completed_orders: assigned.filter((o) => o.is_closed).length,
        load_percent: load.loadPercent,
        load_capacity: load.capacity,
        workload_level: load.level,
        workload_badge: load.label
      };
    });

    const flaggedList = processedOrders.filter((o) => o.is_flagged);

    return res.json({
      dispatchers: dispatcherWorkload,
      orders: processedOrders,
      flagged_orders: flaggedList,
      settings: {
        waiting_hours: waitingHours,
        document_deadline_hours: docDeadlineHours,
        load_capacity: workloadFlags.WORKLOAD_CAPACITY,
        overload_at: workloadFlags.WORKLOAD_OVERLOAD_AT,
        busy_at: workloadFlags.WORKLOAD_BUSY_AT,
        closed_lookback_days: CLOSED_ORDERS_LOOKBACK_DAYS
      },
      summary: {
        total_orders: processedOrders.length,
        active_count: processedOrders.filter((o) => o.is_active).length,
        flagged_count: flaggedList.length,
        dispatcher_inactive_count: processedOrders.filter((o) => o.is_active && o.dispatcher_inactive).length,
        completed_count: processedOrders.filter((o) => o.is_closed).length,
        total_dispatchers: dispatcherWorkload.length,
        active_dispatchers: dispatcherWorkload.filter((d) => d.status === 'ACTIVE').length,
        overloaded_dispatchers: dispatcherWorkload.filter((d) => d.workload_level === 'OVERLOADED').length,
        accounting: accountingOverview?.summary || null
      },
      generated_at: now,
      is_read_only: true
    });
  } catch (error) {
    console.error('getOrderWorkload Error:', error);
    return res.status(500).json({ message: 'Lỗi tải khối lượng công việc đơn hàng' });
  }
};

const REASSIGN_REASON_MIN_LENGTH = 5;

const reassignOrder = async (req, res) => {
  try {
    const bigOrderId = toBigInt(req.params.id);
    if (bigOrderId === null) {
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng cần điều chuyển.' });
    }
    const { newDispatcherId } = req.body || {};
    const reason = String(req.body?.reason || '').trim();
    const managerId = req.user?.id ? toBigInt(req.user.id) : null;

    const targetDispatcherId = Number(newDispatcherId);
    if (!newDispatcherId || !Number.isInteger(targetDispatcherId) || targetDispatcherId <= 0) {
      return res.status(400).json({ message: 'Vui lòng chọn điều phối viên mới hợp lệ.' });
    }
    if (reason.length < REASSIGN_REASON_MIN_LENGTH) {
      return res.status(400).json({
        message: `Vui lòng nhập lý do điều chuyển (tối thiểu ${REASSIGN_REASON_MIN_LENGTH} ký tự) để ghi nhật ký.`
      });
    }

    const curOrder = await prisma.orders.findUnique({
      where: { id: bigOrderId },
      select: {
        id: true,
        order_code: true,
        responsible_dispatcher_id: true,
        status: true,
        is_closed: true
      }
    });

    if (!curOrder) {
      return res.status(404).json({ message: 'Không tìm thấy đơn hàng cần điều chuyển.' });
    }

    const curStatusUpper = workloadFlags.normalizeStatus(curOrder.status);
    if (curOrder.is_closed || workloadFlags.CLOSED_STATUSES.includes(curStatusUpper)) {
      return res.status(400).json({ message: 'Đơn hàng đã đóng hoặc đã hủy, không thể điều chuyển.' });
    }

    if (Number(curOrder.responsible_dispatcher_id) === targetDispatcherId) {
      return res.status(400).json({ message: 'Đơn hàng hiện đã thuộc phụ trách của điều phối viên này.' });
    }

    const targetDisp = await prisma.users.findUnique({
      where: { id: BigInt(targetDispatcherId) },
      select: { id: true, full_name: true, username: true, role_id: true, status: true }
    });

    if (!targetDisp) {
      return res.status(404).json({ message: 'Không tìm thấy điều phối viên được chọn.' });
    }

    if (Number(targetDisp.role_id) !== 3) {
      return res.status(400).json({ message: 'Người nhận đơn phải là Điều phối viên.' });
    }

    if (String(targetDisp.status || '').toUpperCase() !== 'ACTIVE') {
      return res.status(400).json({ message: 'Không thể điều chuyển đơn cho điều phối viên đang bị khóa.' });
    }

    const dispName = targetDisp.full_name || targetDisp.username || `ID #${targetDispatcherId}`;
    const successMessage = `Đơn ${curOrder.order_code || curOrder.id} đã chuyển cho ${dispName} phụ trách.`;
    const recordedAt = new Date();

    // Đổi người phụ trách và ghi nhật ký kiểm toán trong cùng transaction:
    // không ghi được nhật ký thì không điều chuyển (UC-21 yêu cầu truy vết).
    const updatedOrder = await prisma.$transaction(async (tx) => {
      const updated = await tx.orders.update({
        where: { id: bigOrderId },
        data: {
          responsible_dispatcher_id: BigInt(targetDispatcherId),
          updated_at: recordedAt
        }
      });
      await tx.activity_logs.create({
        data: {
          actor_id: managerId,
          actor_type: 'MANAGER',
          action: 'REASSIGN_ORDER',
          target_type: 'ORDER',
          target_id: bigOrderId,
          changes: {
            old_dispatcher_id: toNum(curOrder.responsible_dispatcher_id),
            new_dispatcher_id: targetDispatcherId
          },
          reason,
          created_time: recordedAt
        }
      });
      return updated;
    });

    // Thông báo là phụ: lỗi gửi không được làm hỏng thao tác đã ghi nhận
    try {
      const notifTargets = [BigInt(targetDispatcherId)];
      if (curOrder.responsible_dispatcher_id) {
        notifTargets.push(BigInt(curOrder.responsible_dispatcher_id));
      }
      await Promise.all(
        notifTargets.map((uid) =>
          prisma.notifications.create({
            data: {
              user_account_id: uid,
              target_type: 'ORDER',
              target_id: bigOrderId,
              message: successMessage,
              created_time: recordedAt,
              read_time: null
            }
          })
        )
      );
    } catch (notifErr) {
      console.warn('notifications insert warning:', notifErr.message);
    }

    return res.json({
      message: successMessage,
      code: 'MSG21',
      order: serializePrisma(updatedOrder)
    });
  } catch (error) {
    console.error('reassignOrder Error:', error);
    return res.status(500).json({ message: 'Lỗi khi điều chuyển đơn hàng' });
  }
};

const getOrderDetailReadOnly = async (req, res) => {
  try {
    const bigId = toBigInt(req.params.id);
    if (bigId === null) {
      return res.status(404).json({ message: 'Không tìm thấy chi tiết đơn hàng.' });
    }

    const orderRaw = await prisma.orders.findUnique({
      where: { id: bigId },
      include: {
        customers: { select: { id: true, company_name: true, tax_code: true, email: true, phone: true, registered_address: true } },
        locations_orders_pickup_location_idTolocations: { select: { id: true, name: true, address: true } },
        locations_orders_delivery_location_idTolocations: { select: { id: true, name: true, address: true } },
        users_orders_responsible_dispatcher_idTousers: { select: { id: true, username: true, full_name: true, phone: true, email: true } },
        order_notes: { select: { id: true, content: true }, orderBy: { id: 'asc' } },
        extra_fees: { select: { fee_type: true, amount: true, status: true } },
        order_status_history: { select: { status: true } }
      }
    });

    if (!orderRaw) {
      return res.status(404).json({ message: 'Không tìm thấy chi tiết đơn hàng.' });
    }

    const serialized = serializePrisma(orderRaw);
    const {
      customers: customer,
      locations_orders_pickup_location_idTolocations: pickup_location,
      locations_orders_delivery_location_idTolocations: delivery_location,
      users_orders_responsible_dispatcher_idTousers: dispatcher,
      ...restOrder
    } = serialized;

    const order = {
      ...restOrder,
      customer: customer || null,
      pickup_location: pickup_location || null,
      delivery_location: delivery_location || null,
      dispatcher: dispatcher || null
    };

    const meta = parseOrderMeta(order);
    const accounting = deliveredOrdersReportService.isSuccessfullyDelivered(orderRaw)
      ? accountingService.describeAccounting(meta.accounting, deliveredOrdersReportService.orderAmounts(orderRaw).revenue_total)
      : null;

    return res.json({
      order: {
        ...order,
        customer_name: order.customer?.company_name || order.receiver_name || 'Chưa cập nhật',
        pickup_address: meta.pickup_address || order.pickup_location?.address || order.pickup_location?.name || 'Chưa cập nhật',
        delivery_address: meta.delivery_address || order.delivery_location?.address || order.delivery_location?.name || 'Chưa cập nhật',
        accounting,
        is_read_only: true
      }
    });
  } catch (error) {
    console.error('getOrderDetailReadOnly Error:', error);
    return res.status(500).json({ message: 'Lỗi tải chi tiết đơn hàng' });
  }
};

// Báo cáo đơn đã giao thành công (xuất Excel gửi kế toán) — ?from=YYYY-MM-DD&to=YYYY-MM-DD&dispatcher_id=
const getDeliveredOrdersReport = async (req, res) => {
  try {
    const dispatcherId = Number(req.query.dispatcher_id);
    const result = await deliveredOrdersReportService.getDeliveredOrdersReport({
      from: req.query.from,
      to: req.query.to,
      dispatcherId: Number.isInteger(dispatcherId) && dispatcherId > 0 ? dispatcherId : null,
      unpaidOnly: ['1', 'true'].includes(String(req.query.unpaid_only || ''))
    });
    return res.json(serializePrisma(result));
  } catch (error) {
    if (error?.statusCode >= 400 && error.statusCode < 500) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error('getDeliveredOrdersReport Error:', error);
    return res.status(500).json({ message: 'Lỗi tải dữ liệu báo cáo đơn đã giao.' });
  }
};

module.exports = {
  parsePeriodRange,
  getDeliveredOrdersReport,
  getDispatcherDashboardStats,
  getPerformanceOverview,
  getDashboardStats: getPerformanceOverview,
  getDriverPerformance,
  getOrderWorkload,
  reassignOrder,
  getOrderDetailReadOnly
};
