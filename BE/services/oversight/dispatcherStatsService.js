const prisma = require('../../config/prisma');
const { serializePrisma } = require('../../utils/prismaHelper');
const { parsePeriodRange } = require('./managerKpiService');

/**
 * 2. Lấy dữ liệu Hiệu suất Tài xế (Screen 41: Driver Performance)
 */
async function getDriverPerformance(periodStr) {
  const dateRange = parsePeriodRange(periodStr);

  const [driversRaw, incidentsRaw, eventsRaw, tripDriversRaw, claimsRaw, paySettings] = await Promise.all([
    prisma.driver_profiles.findMany({
      select: {
        id: true,
        license_number: true,
        license_class: true,
        status: true,
        users: { select: { id: true, username: true, full_name: true, phone: true } }
      }
    }),
    prisma.incidents.findMany({
      where: dateRange
        ? { created_at: { gte: new Date(dateRange.start), lt: new Date(dateRange.end) } }
        : {},
      select: { id: true, trip_id: true, reported_by: true, fault: true, type: true, created_at: true }
    }),
    prisma.trip_events.findMany({
      where: dateRange
        ? { phone_time: { gte: new Date(dateRange.start), lt: new Date(dateRange.end) } }
        : {},
      select: { id: true, trip_id: true, driver_id: true, event_type: true, outside_radius_flag: true, phone_time: true }
    }),
    prisma.trip_drivers.findMany({
      select: {
        driver_id: true,
        released_time: true,
        trips: {
          select: {
            id: true,
            trip_code: true,
            status: true,
            planned_distance: true,
            planned_duration: true,
            planned_start: true,
            created_at: true,
            updated_at: true,
            trip_stops: {
              select: {
                id: true,
                order_id: true,
                sequence: true,
                stop_type: true,
                planned_arrival: true,
                actual_arrival: true,
                locations: { select: { name: true } }
              },
              orderBy: { sequence: 'asc' }
            }
          }
        }
      }
    }),
    prisma.compensation_claims.findMany({
      where: dateRange
        ? { created_time: { gte: new Date(dateRange.start), lt: new Date(dateRange.end) } }
        : {},
      select: { id: true, order_id: true, incident_id: true }
    }),
    prisma.system_settings.findMany({
      where: { key: { in: ['driver_pay_per_trip', 'driver_pay_per_km'] } },
      select: { key: true, value: true }
    }).catch(() => [])
  ]);

  let perTripRate = 50000;
  let perKmRate = 5000;
  for (const s of paySettings || []) {
    const num = Number(typeof s.value === 'object' ? (s.value?.value ?? s.value) : s.value);
    if (!Number.isNaN(num) && num >= 0) {
      if (s.key === 'driver_pay_per_trip') perTripRate = num;
      if (s.key === 'driver_pay_per_km') perKmRate = num;
    }
  }

  const drivers = serializePrisma(driversRaw || []).map((d) => ({
    ...d,
    user: d.users || null
  }));
  const incidents = serializePrisma(incidentsRaw || []);
  const events = serializePrisma(eventsRaw || []);
  const claims = serializePrisma(claimsRaw || []);
  const tripDrivers = serializePrisma(tripDriversRaw || []).map((td) => ({
    ...td,
    trip: td.trips || null
  }));

  // Giờ chạy chuyến tính từ THAO TÁC của tài xế (không dùng GPS liên tục — GPS điện thoại mất khi tắt máy):
  // từ lần "Rời" (Left) đầu tiên đến lần "Đến" (Arrived) cuối cùng của chuyến. App lưu thao tác khi mất mạng
  // và gửi lại sau (phone_time giữ đúng giờ bấm), nên số liệu không phụ thuộc sóng/GPS.
  const normEventType = (t) => String(t || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const tripEventSpan = new Map(); // tripId -> { firstLeft, lastArrived }
  events.forEach((e) => {
    const tId = Number(e.trip_id);
    const ts = new Date(e.phone_time).getTime();
    if (!tId || !Number.isFinite(ts)) return;
    const type = normEventType(e.event_type);
    const span = tripEventSpan.get(tId) || { firstLeft: null, lastArrived: null };
    if ((type === 'LEFT' || type === 'DEPARTED') && (span.firstLeft === null || ts < span.firstLeft)) span.firstLeft = ts;
    if (type === 'ARRIVED' && (span.lastArrived === null || ts > span.lastArrived)) span.lastArrived = ts;
    tripEventSpan.set(tId, span);
  });
  const getTripRunMinutes = (tripId) => {
    const span = tripEventSpan.get(Number(tripId));
    if (!span || span.firstLeft === null || span.lastArrived === null || span.lastArrived <= span.firstLeft) return null;
    return (span.lastArrived - span.firstLeft) / 60000;
  };

  // Đếm số tài xế tham gia mỗi chuyến (để chia 50/50 số km nếu chuyến có 2 tài xế)
  const tripDriverCountMap = new Map();
  tripDrivers.forEach((td) => {
    if (!td.trip?.id || td.released_time) return;
    const tId = Number(td.trip.id);
    if (!tripDriverCountMap.has(tId)) tripDriverCountMap.set(tId, new Set());
    tripDriverCountMap.get(tId).add(Number(td.driver_id));
  });

  const ON_TIME_TOLERANCE_MS = 30 * 60 * 1000;

  const performanceList = (drivers || []).map((d) => {
    const driverName = d.user?.full_name || d.user?.username || `Tài xế #${d.id}`;
    const driverPhone = d.user?.phone || 'Chưa cập nhật';

    const driverTrips = (tripDrivers || []).filter((td) => {
      if (Number(td.driver_id) !== Number(d.id) || !td.trip) return false;
      if (dateRange && td.trip.created_at) {
        const tripIso = new Date(td.trip.created_at).toISOString();
        if (tripIso < dateRange.start || tripIso >= dateRange.end) return false;
      }
      return true;
    });

    const completedTripsList = driverTrips.filter(
      (td) => String(td.trip?.status || '').trim().toUpperCase() === 'COMPLETED'
    );
    const completedTrips = completedTripsList.length;

    // Tính tỷ lệ đúng giờ trên các điểm giao (đến trước planned_arrival + 30 phút)
    let totalDeliveryStops = 0;
    let onTimeDeliveryStops = 0;
    const driverTripIds = new Set();
    const driverOrderIds = new Set();

    driverTrips.forEach((td) => {
      if (td.trip?.id) driverTripIds.add(Number(td.trip.id));
      const stops = td.trip?.trip_stops || [];
      stops.forEach((st) => {
        if (st.order_id) driverOrderIds.add(Number(st.order_id));
        const stType = String(st.stop_type || '').trim().toUpperCase();
        if (['DELIVERY', 'DROP-OFF', 'DROPOFF'].includes(stType) && st.planned_arrival && st.actual_arrival) {
          totalDeliveryStops += 1;
          const actualMs = new Date(st.actual_arrival).getTime();
          const deadlineMs = new Date(st.planned_arrival).getTime() + ON_TIME_TOLERANCE_MS;
          if (actualMs <= deadlineMs) {
            onTimeDeliveryStops += 1;
          }
        }
      });
    });

    const onTimeRate = totalDeliveryStops > 0
      ? Number(((onTimeDeliveryStops / totalDeliveryStops) * 100).toFixed(1))
      : null;

    // Giờ chạy chuyến (Rời điểm đầu → Đến điểm cuối) — chỉ trên các chuyến có đủ thao tác
    let runMinutes = 0;
    let runMeasuredTrips = 0;
    completedTripsList.forEach((td) => {
      const mins = getTripRunMinutes(td.trip?.id);
      if (mins !== null) {
        runMinutes += mins;
        runMeasuredTrips += 1;
      }
    });
    const tripRunHours = Math.round((runMinutes / 60) * 10) / 10;

    // Km theo KẾ HOẠCH (VietMap) — không dùng km GPS vì GPS điện thoại không liên tục
    const rawDistanceKm = completedTripsList.reduce((acc, cur) => {
      const dist = Number(cur.trip?.planned_distance || 0);
      const drvCount = Math.max(1, tripDriverCountMap.get(Number(cur.trip?.id))?.size || 1);
      return acc + (dist / drvCount);
    }, 0);
    const totalDistanceKm = Math.round(rawDistanceKm * 10) / 10;
    const estimatedTripPay = Math.round(completedTrips * perTripRate + totalDistanceKm * perKmRate);

    // Ngoài bán kính: thao tác tại điểm dừng (Đến/Rời/Giao...) bấm khi điện thoại ở xa điểm dừng
    // (cờ được gắn lúc ghi event — xem driverStopEventModel.recordTripEvent)
    const driverEvents = (events || []).filter((e) => Number(e.driver_id) === Number(d.id));
    const outsideRadiusCount = driverEvents.filter((e) => Boolean(e.outside_radius_flag)).length;

    const driverIncidents = (incidents || []).filter(
      (i) => Number(i.reported_by) === Number(d.id) || (i.trip_id && driverTripIds.has(Number(i.trip_id)))
    );
    const driverIncidentIds = new Set(driverIncidents.map((i) => Number(i.id)));
    const complaintsCount = (claims || []).filter(
      (c) => (c.incident_id && driverIncidentIds.has(Number(c.incident_id))) || (c.order_id && driverOrderIds.has(Number(c.order_id)))
    ).length;
    const incidentClaimText = `${driverIncidents.length} · ${complaintsCount}`;

    const trips = driverTrips.map((td) => {
      const stops = td.trip?.trip_stops || [];
      const firstLoc = stops[0]?.locations?.name;
      const lastLoc = stops[stops.length - 1]?.locations?.name;
      const route = firstLoc && lastLoc && firstLoc !== lastLoc
        ? `${firstLoc} → ${lastLoc}`
        : (firstLoc || lastLoc || 'Chưa cập nhật');
      return {
        code: td.trip?.trip_code || `TRP-${td.trip?.id}`,
        route,
        time: td.trip?.planned_start ? new Date(td.trip.planned_start).toLocaleString('vi-VN') : 'Đang xử lý',
        status: td.trip?.status || 'Assigned',
        distance: td.trip?.planned_distance ? `${td.trip.planned_distance} km (kế hoạch)` : 'Chưa cập nhật'
      };
    });

    return {
      id: d.id,
      user_id: d.user?.id,
      name: driverName,
      phone: driverPhone,
      license_number: d.license_number || 'N/A',
      license_class: d.license_class || 'C',
      completed_trips: completedTrips,
      total_distance_km: totalDistanceKm, // km kế hoạch
      estimated_trip_pay: estimatedTripPay,
      on_time_rate: onTimeRate,
      trip_run_hours: tripRunHours,
      trip_run_measured: runMeasuredTrips, // số chuyến hoàn thành có đủ thao tác Rời/Đến để tính giờ
      outside_radius_count: outsideRadiusCount,
      incident_claim_text: incidentClaimText,
      trips,
      status: d.status || 'Active'
    };
  });

  performanceList.sort((a, b) => {
    if (b.total_distance_km !== a.total_distance_km) {
      return b.total_distance_km - a.total_distance_km;
    }
    if (b.completed_trips !== a.completed_trips) {
      return b.completed_trips - a.completed_trips;
    }
    return (b.on_time_rate ?? -1) - (a.on_time_rate ?? -1);
  });

  return {
    drivers: performanceList,
    summary: {
      total_drivers: performanceList.length,
      total_completed_trips: performanceList.reduce((acc, cur) => acc + cur.completed_trips, 0),
      total_distance_km: Math.round(performanceList.reduce((acc, cur) => acc + cur.total_distance_km, 0) * 10) / 10,
      total_estimated_pay: performanceList.reduce((acc, cur) => acc + cur.estimated_trip_pay, 0),
      pay_per_trip_rate: perTripRate,
      pay_per_km_rate: perKmRate
    }
  };
}

module.exports = {
  getDriverPerformance
};
