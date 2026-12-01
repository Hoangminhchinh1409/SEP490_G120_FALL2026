const prisma = require('../../config/prisma');
const { parseOrderMeta } = require('../orderHelperService');
const { serializePrisma } = require('../../utils/prismaHelper');
const { computeTripDistancesA8 } = require('../../utils/drivingMetricsHelper');
const {
  MAJOR_INCIDENT_GROUPS,
  getIncidentCompensationGroup,
  isManagerMajorIncident
} = require('../../utils/incidentTypeHelper');

/**
 * Oversight KPI Service — Phân hệ Quản lý & Giám sát Vận hành (Screen 16: Performance Dashboard)
 */

function parsePeriodRange(periodStr) {
  if (periodStr === undefined || periodStr === null) return null;
  const clean = String(periodStr).trim();
  if (!clean || clean === 'ALL') return null;

  const makeError = (msg) => {
    const err = new Error(msg);
    err.statusCode = 400;
    return err;
  };

  // 1. Kiểm tra Quý trước (Quý Q/YYYY hoặc Q1/YYYY)
  const qMatch = /^(?:Quý\s*|Q)(\d{1,2})[\/\-](\d{4})$/i.exec(clean);
  if (qMatch) {
    const q = Number(qMatch[1]);
    const y = Number(qMatch[2]);
    if (q < 1 || q > 4 || y < 2000 || y > 2100) {
      throw makeError(`Kỳ báo cáo "${clean}" không hợp lệ (Quý phải từ 1 đến 4).`);
    }
    const startMonth = (q - 1) * 3;
    return {
      start: new Date(Date.UTC(y, startMonth, 1, 0, 0, 0)).toISOString(),
      end: new Date(Date.UTC(y, startMonth + 3, 1, 0, 0, 0)).toISOString(),
      year: y,
      quarter: q
    };
  }

  // 2. Format: YYYY-MM
  const ymMatch = /^(\d{4})-(\d{1,2})$/.exec(clean);
  if (ymMatch) {
    const y = Number(ymMatch[1]);
    const m = Number(ymMatch[2]);
    if (m < 1 || m > 12 || y < 2000 || y > 2100) {
      throw makeError(`Kỳ báo cáo "${clean}" không hợp lệ (Tháng phải từ 01 đến 12).`);
    }
    return {
      start: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0)).toISOString(),
      end: new Date(Date.UTC(y, m, 1, 0, 0, 0)).toISOString(),
      year: y,
      month: m
    };
  }

  // 3. Format: Tháng MM/YYYY hoặc MM/YYYY
  const monthMatch = /^(?:Tháng\s*)?(\d{1,2})[\/\-](\d{4})$/i.exec(clean);
  if (monthMatch) {
    const m = Number(monthMatch[1]);
    const y = Number(monthMatch[2]);
    if (m < 1 || m > 12 || y < 2000 || y > 2100) {
      throw makeError(`Kỳ báo cáo "${clean}" không hợp lệ (Tháng phải từ 01 đến 12).`);
    }
    return {
      start: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0)).toISOString(),
      end: new Date(Date.UTC(y, m, 1, 0, 0, 0)).toISOString(),
      year: y,
      month: m
    };
  }

  // 4. Format: Năm YYYY hoặc YYYY
  const yMatch = /^(?:Năm\s*)?(\d{4})$/i.exec(clean);
  if (yMatch) {
    const y = Number(yMatch[1]);
    if (y < 2000 || y > 2100) {
      throw makeError(`Kỳ báo cáo "${clean}" không hợp lệ.`);
    }
    return {
      start: new Date(Date.UTC(y, 0, 1, 0, 0, 0)).toISOString(),
      end: new Date(Date.UTC(y + 1, 0, 1, 0, 0, 0)).toISOString(),
      year: y
    };
  }

  throw makeError(`Kỳ báo cáo "${clean}" không đúng định dạng.`);
}

const getCurrentPeriodGMT7 = () =>
  new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);

/**
 * Kỳ liền trước của một kỳ THÁNG (dùng cho so sánh "so với tháng trước").
 * Trả về null nếu kỳ không phải dạng tháng (Quý / Năm / ALL).
 */
function getPreviousMonthPeriod(periodStr) {
  let range;
  try {
    range = parsePeriodRange(periodStr);
  } catch {
    return null;
  }
  if (!range || !range.month) return null;
  const prevYear = range.month === 1 ? range.year - 1 : range.year;
  const prevMonth = range.month === 1 ? 12 : range.month - 1;
  return `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
}

const COMPLETED_ORDER_STATUSES = ['COMPLETED', 'Completed', 'Delivered', 'DELIVERED', 'CLOSED', 'Closed'];


/**
 * 1. Lấy dữ liệu Tổng quan Hiệu suất Vận tải (Screen 16: Performance Dashboard - Hybrid BI)
 */
async function getPerformanceOverview(periodStr = getCurrentPeriodGMT7()) {
  const dateRange = parsePeriodRange(periodStr);

  const createdAtFilter = dateRange
    ? { created_at: { gte: new Date(dateRange.start), lt: new Date(dateRange.end) } }
    : {};

  const [
    ordersRaw,
    extraFeesRaw,
    trucksRaw,
    tripsRaw,
    incidentsRaw
  ] = await Promise.all([
    prisma.orders.findMany({
      where: createdAtFilter,
      select: {
        id: true,
        order_code: true,
        status: true,
        agreed_price: true,
        cancellation_fee: true,
        customer_id: true,
        vendor_id: true,
        document_status: true,
        created_at: true,
        updated_at: true,
        ready_for_planning_at: true,
        late_risk: true,
        waiting_too_long: true,
        order_cargos: { select: { actual_weight_kg: true, chargeable_weight_kg: true } },
        order_notes: { select: { content: true } }
      }
    }),
    prisma.extra_fees.findMany({
      where: { status: { in: ['Confirmed', 'CONFIRMED'] } },
      select: { id: true, order_id: true, fee_type: true, amount: true, status: true }
    }),
    prisma.trucks.findMany({
      where: { deleted_at: null },
      select: { id: true, plate_number: true, allowed_payload: true, status: true }
    }),
    prisma.trips.findMany({
      where: createdAtFilter,
      select: {
        id: true,
        trip_code: true,
        status: true,
        actual_distance: true,
        actual_duration: true,
        planned_distance: true,
        planned_duration: true,
        planned_start: true,
        created_at: true,
        updated_at: true
      }
    }),
    prisma.incidents.findMany({
      where: createdAtFilter,
      select: {
        id: true,
        trip_id: true,
        type: true,
        fault: true,
        status: true,
        description: true,
        created_at: true,
        // cần cho isManagerMajorIncident (khớp điều kiện tab Sự cố của Quản lý)
        cargo_affected: true,
        escalated_time: true,
        resolved_by: true,
        _count: { select: { compensation_claims: true } }
      }
    })
  ]);

  const orders = serializePrisma(ordersRaw || []).map((o) => ({
    ...o,
    cargos: o.order_cargos || null
  }));
  const extraFees = serializePrisma(extraFeesRaw || []);
  const trucks = serializePrisma(trucksRaw || []);
  const trips = serializePrisma(tripsRaw || []);
  const incidents = serializePrisma(incidentsRaw || []);

  // Lấy chi tiết chuyến: trip_stops, trip_drivers, trip_track_points
  const bigTripIds = (tripsRaw || []).map((t) => t.id);
  let tripDrivers = [];
  let tripStops = [];
  let tripTrackPoints = [];

  if (bigTripIds.length > 0) {
    const [tdData, tsData, tpData] = await Promise.all([
      prisma.trip_drivers.findMany({
        where: { trip_id: { in: bigTripIds } },
        select: { trip_id: true, driver_id: true, assigned_time: true }
      }),
      prisma.trip_stops.findMany({
        where: { trip_id: { in: bigTripIds } },
        select: {
          id: true,
          trip_id: true,
          order_id: true,
          sequence: true,
          stop_type: true,
          location_id: true,
          planned_arrival: true,
          actual_arrival: true,
          loaded_weight: true,
          delivered_weight: true,
          loaded_quantity: true,
          delivered_quantity: true,
          status: true
        }
      }),
      prisma.trip_track_points?.findMany
        ? prisma.trip_track_points.findMany({
            where: { trip_id: { in: bigTripIds } },
            select: { trip_id: true, latitude: true, longitude: true, recorded_time: true },
            orderBy: { recorded_time: 'asc' }
          }).catch(() => [])
        : Promise.resolve([])
    ]);
    tripDrivers = serializePrisma(tdData || []);
    tripStops = serializePrisma(tsData || []);
    tripTrackPoints = serializePrisma(tpData || []);
  }

  // =========================================================================
  // TẦNG 1: 6 THẺ KPI CỐT LÕI
  // =========================================================================

  // 1. Doanh thu thuần theo BR-30:
  // agreed_price + SURCHARGE + WAITING (loại trừ COLLECTION_ON_BEHALF)
  const confirmedFeesByOrder = {};
  extraFees.forEach((fee) => {
    const fType = (fee.fee_type || '').toUpperCase();
    if (fType !== 'COLLECTION_ON_BEHALF') {
      const orderId = String(fee.order_id);
      confirmedFeesByOrder[orderId] = (confirmedFeesByOrder[orderId] || 0) + Number(fee.amount || 0);
    }
  });

  const parsedOrders = orders.map((o) => {
    const meta = parseOrderMeta(o);
    const upperSt = String(o.status || '').trim().toUpperCase();
    const isDraft = upperSt === 'DRAFT';
    const isCancelled = upperSt === 'CANCELLED' || !!meta.cancel_reason || !!meta.cancelled_at;
    const cancelFee = Number(o.cancellation_fee || meta.cancel_fee || 0);
    const orderExtra = confirmedFeesByOrder[String(o.id)] || 0;
    const netRevenue = isCancelled ? cancelFee : isDraft ? 0 : (Number(o.agreed_price || 0) + orderExtra);
    return {
      ...o,
      isCancelled,
      cancelFee,
      netRevenue
    };
  });

  const totalRevenue = parsedOrders.reduce((acc, o) => acc + o.netRevenue, 0);

  let revenueFormatted = `${totalRevenue.toLocaleString('vi-VN')} đ`;
  if (totalRevenue >= 1000000000) {
    revenueFormatted = `${(totalRevenue / 1000000000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}B`;
  } else if (totalRevenue >= 1000000) {
    revenueFormatted = `${(totalRevenue / 1000000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`;
  }

  // Loại trừ đơn thuê ngoài Vendor khỏi các chỉ số hiệu suất đội xe nội bộ
  const internalOrders = parsedOrders.filter((o) => !o.vendor_id);

  // 2. Doanh thu / km (chỉ tính trên doanh thu đội xe nội bộ ÷ quãng đường thực tế nội bộ)
  const internalRevenue = internalOrders.reduce((acc, o) => acc + o.netRevenue, 0);
  const totalDistance = trips.reduce((acc, cur) => acc + Number(cur.actual_distance || cur.planned_distance || 0), 0);
  let revenuePerKmVnd = 0;
  let revenuePerKmFormatted = '0 đ';
  if (totalDistance > 0 && internalRevenue > 0) {
    revenuePerKmVnd = Math.round(internalRevenue / totalDistance);
    revenuePerKmFormatted = `${revenuePerKmVnd.toLocaleString('vi-VN')} đ`;
  }

  // 3. SLA Điều phối trung bình = gán xe − Ready for Planning (SRS: Dispatcher SLA; SDS Table 11).
  //    Không lấy created_at làm mốc thay thế (sẽ cộng cả thời gian báo giá / chờ chứng từ);
  //    đơn thiếu ready_for_planning_at bị loại khỏi trung bình. Mỗi chuyến chỉ tính 1 lần.
  let avgDispatcherSlaMinutes = 0;
  let avgSlaDispatchText = '0 phút';
  const assignedDiffs = [];
  const firstAssignedByTrip = new Map();
  tripDrivers.forEach((td) => {
    if (!td.assigned_time) return;
    const key = String(td.trip_id);
    const prev = firstAssignedByTrip.get(key);
    if (!prev || new Date(td.assigned_time) < new Date(prev)) {
      firstAssignedByTrip.set(key, td.assigned_time);
    }
  });
  firstAssignedByTrip.forEach((assignedTime, tripKey) => {
    const relStop = tripStops.find((ts) => String(ts.trip_id) === tripKey);
    const matchOrder = relStop ? internalOrders.find((o) => o.id === relStop.order_id) : null;
    const slaAnchor = matchOrder?.ready_for_planning_at;
    if (slaAnchor) {
      const diffMin = Math.max(0, Math.round((new Date(assignedTime) - new Date(slaAnchor)) / 60000));
      assignedDiffs.push(diffMin);
    }
  });

  if (assignedDiffs.length > 0) {
    avgDispatcherSlaMinutes = Math.round(assignedDiffs.reduce((a, b) => a + b, 0) / assignedDiffs.length);
    avgSlaDispatchText = `${avgDispatcherSlaMinutes} phút`;
  }

  // 4. Giao thành công (nội bộ)
  const completedOrdersList = internalOrders.filter(
    (o) => !o.isCancelled && COMPLETED_ORDER_STATUSES.includes(o.status)
  );
  const successfulDeliveries = completedOrdersList.length;

  // 5. Nhận đơn -> Giao (TB)
  let avgOrderCycleDays = 0;
  let orderCycleTime = 'Chưa có đơn hoàn thành';
  if (completedOrdersList.length > 0) {
    const totalDurationMs = completedOrdersList.reduce((acc, cur) => {
      const end = new Date(cur.updated_at || cur.created_at).getTime();
      const start = new Date(cur.created_at).getTime();
      return acc + Math.max(0, end - start);
    }, 0);
    const avgHours = totalDurationMs / completedOrdersList.length / (1000 * 60 * 60);
    avgOrderCycleDays = Number((avgHours / 24).toFixed(1));
    if (avgHours >= 24) {
      orderCycleTime = `${(avgHours / 24).toFixed(1).replace('.', ',')} ngày`;
    } else {
      orderCycleTime = `${Math.max(1, Math.round(avgHours))} giờ`;
    }
  }

  // 6. Đơn hoàn hảo (loại trừ vendor) — theo Plan §6.2:
  //    Đơn DELIVERED + chứng từ APPROVED + không hư hỏng/khiếu nại + không late_risk ÷ TỔNG SỐ ĐƠN (nội bộ) trong kỳ.
  let perfectOrderRatePercent = 0;
  let perfectOrderCount = 0;
  const totalOrdersCount = internalOrders.length;
  const perfectOrderBase = totalOrdersCount;
  if (perfectOrderBase > 0) {
    const incidentTripIds = new Set(incidents.map((i) => String(i.trip_id || '')));
    const orderTripMap = {};
    tripStops.forEach((ts) => {
      if (ts.order_id && ts.trip_id) orderTripMap[String(ts.order_id)] = String(ts.trip_id);
    });
    perfectOrderCount = completedOrdersList.filter((o) =>
      ['APPROVED', 'Approved'].includes(o.document_status) &&
      !o.late_risk &&
      !incidentTripIds.has(orderTripMap[String(o.id)] || '__NONE__')
    ).length;
    perfectOrderRatePercent = Math.round((perfectOrderCount / perfectOrderBase) * 100);
  }

  // =========================================================================
  // TẦNG 2: HIỆU SUẤT ĐỘI XE (3 GAUGES) — 100% DỮ LIỆU THẬT
  // =========================================================================

  const totalTrucks = trucks.length || 1;
  const totalDurationMinutes = trips.reduce((acc, cur) => {
    return acc + Number(cur.actual_duration || cur.planned_duration || 0);
  }, 0);

  const standardAvailableHours = totalTrucks * 360;
  let truckUsePercent = 0;
  let vehicleFillPercent = 0;
  let emptyRunningPercent = 0;

  if (trips.length > 0) {
    if (totalDurationMinutes > 0 && standardAvailableHours > 0) {
      truckUsePercent = Math.min(100, Math.round(((totalDurationMinutes / 60) / standardAvailableHours) * 100));
    }

    if (tripStops.length > 0 && trucks.length > 0) {
      const validLoads = tripStops.filter((ts) => Number(ts.loaded_weight) > 0);
      const avgPayload = trucks.reduce((acc, t) => acc + Number(t.allowed_payload || 5000), 0) / trucks.length;
      if (validLoads.length > 0 && avgPayload > 0) {
        const avgLoaded = validLoads.reduce((acc, ts) => acc + Number(ts.loaded_weight), 0) / validLoads.length;
        vehicleFillPercent = Math.min(100, Math.round((avgLoaded / avgPayload) * 100));
      }
    }

    // 9. Km chạy rỗng (Công thức A8 từ GPS trip_track_points & trip_stops)
    let sumActualKm = 0;
    let sumEmptyKm = 0;
    for (const tr of trips) {
      const pts = tripTrackPoints.filter((p) => String(p.trip_id) === String(tr.id));
      const stops = tripStops.filter((s) => String(s.trip_id) === String(tr.id));
      if (pts.length >= 2) {
        const a8 = computeTripDistancesA8(pts, stops);
        sumActualKm += a8.actualDistanceKm;
        sumEmptyKm += a8.emptyDistanceKm;
      }
    }
    if (sumActualKm > 0) {
      emptyRunningPercent = Math.min(100, Math.round((sumEmptyKm / sumActualKm) * 100));
    }
  }

  // =========================================================================
  // TẦNG 3: GIÁM SÁT RỦI RO & XU HƯỚNG
  // (Tầng "Phân tích điểm nghẽn & lịch trễ" đã bỏ: ngoài phạm vi UC-25.)
  // =========================================================================

  // 10. Sự cố LỚN theo loại — cùng điều kiện với tab Sự cố của Quản lý
  //     (loại được bồi thường + đã chuyển lên Quản lý), lọc theo kỳ bằng created_at.
  //     Mã nhóm trùng với bộ lọc "Loại sự cố" của tab để bấm lát cắt mở đúng danh sách.
  const incidentCounts = Object.fromEntries(Object.keys(MAJOR_INCIDENT_GROUPS).map((g) => [g, 0]));
  incidents.forEach((inc) => {
    if (!isManagerMajorIncident(inc, inc._count?.compensation_claims || 0)) return;
    incidentCounts[getIncidentCompensationGroup(inc)] += 1;
  });

  const incidentsByTypeChart = Object.entries(MAJOR_INCIDENT_GROUPS).map(([group, def]) => ({
    type: group,
    label: def.label,
    count: incidentCounts[group],
    color: def.color
  }));

  // 11. Xu hướng Doanh thu & Đơn hàng trong kỳ — chia theo TỪNG NGÀY (giờ Việt Nam, GMT+7)
  //     theo ngày tạo đơn (cùng cơ sở với thẻ Doanh thu). Chỉ áp dụng cho kỳ tháng.
  const nowGmt7 = new Date(Date.now() + 7 * 3600 * 1000);
  const targetYear = dateRange?.year || nowGmt7.getUTCFullYear();
  const targetMonth = dateRange?.month || (nowGmt7.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const monthStr = String(targetMonth).padStart(2, '0');

  const dailyBuckets = Array.from({ length: lastDay }, (_, i) => ({
    date: `${String(i + 1).padStart(2, '0')}/${monthStr}`,
    revenue: 0,
    orders: 0
  }));

  parsedOrders.forEach((o) => {
    if (!o.created_at) return;
    const local = new Date(new Date(o.created_at).getTime() + 7 * 3600 * 1000);
    if (local.getUTCFullYear() !== targetYear || local.getUTCMonth() + 1 !== targetMonth) return;
    const bucket = dailyBuckets[local.getUTCDate() - 1];
    bucket.revenue += o.netRevenue;
    if (!o.isCancelled && COMPLETED_ORDER_STATUSES.includes(o.status)) bucket.orders += 1;
  });

  // Tháng hiện tại: cắt các ngày tương lai để biểu đồ không có đuôi bằng 0
  const isCurrentMonth = nowGmt7.getUTCFullYear() === targetYear && nowGmt7.getUTCMonth() + 1 === targetMonth;
  const revenueTrendChart = isCurrentMonth
    ? dailyBuckets.slice(0, nowGmt7.getUTCDate())
    : dailyBuckets;

  // =========================================================================
  // PAYLOAD HOÀN CHỈNH (HỖ TRỢ SONG SONG HYBRID V2 & BACKWARD STATS)
  // =========================================================================
  const incidentSummaryText = incidentsByTypeChart.map((i) => `${i.label}: ${i.count}`).join(' · ');

  return {
    period: periodStr,
    generatedAt: new Date().toISOString(),
    kpiCards: {
      revenueVnd: totalRevenue,
      revenueFormatted,
      revenuePerKmVnd,
      revenuePerKmFormatted,
      avgDispatcherSlaMinutes,
      avgSlaDispatchText,
      successfulDeliveries,
      avgOrderCycleDays,
      orderCycleTime,
      perfectOrderRatePercent,
      perfectOrderCount,
      perfectOrderBase
    },
    fleetGauges: {
      truckUsePercent,
      vehicleFillPercent,
      emptyRunningPercent
    },
    incidentsByTypeChart,
    revenueTrendChart,
    // Cung cấp backward-compatible stats cho các component cũ nếu có
    stats: {
      period: periodStr,
      revenue: totalRevenue,
      revenueFormatted,
      truckUtilization: String(truckUsePercent),
      avgSlaDispatch: avgSlaDispatchText,
      completedOrders: successfulDeliveries,
      totalOrders: totalOrdersCount,
      incidentData: incidentsByTypeChart.map((i) => ({
        type: i.label,
        count: i.count,
        color: i.color
      })),
      incidentSummaryText,
      vehicleFillRate: String(vehicleFillPercent),
      emptyRunningRate: String(emptyRunningPercent),
      revenuePerKm: revenuePerKmFormatted,
      orderCycleTime,
      perfectOrdersRate: String(perfectOrderRatePercent)
    }
  };
}

module.exports = {
  parsePeriodRange,
  getCurrentPeriodGMT7,
  getPreviousMonthPeriod,
  getPerformanceOverview
};
