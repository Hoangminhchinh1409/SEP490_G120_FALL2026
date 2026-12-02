const prisma = require('../../config/prisma');
const { serializePrisma } = require('../../utils/prismaHelper');
const { parsePeriodRange } = require('./managerKpiService');

/**
 * Hiệu suất tài xế / Bảng công chuyến (Manager — UC-41, LI-03).
 *
 * LI-03 (chốt 02/12): hệ thống KHÔNG tính lương, chỉ chốt số liệu đầu vào cho kế toán:
 *  - chuyến hoàn thành theo vai trò (lái chính / lái phụ), chuyến chạy một phần khi thay tài xế
 *  - km theo kế hoạch tuyến, chia theo chặng tài xế thực chạy khi có thay tài xế
 *  - số ngày có chạy, số đêm qua đêm (chuyến kéo qua ngày), giờ chạy chuyến
 *  - chất lượng: thời gian chờ tại điểm (MSG68). Bỏ chỉ số "đúng giờ" (chốt 02/12): giờ kế hoạch từng điểm
 *    không đủ tin cậy để so sánh — xem SRS_PLAN G47
 *  - tuân thủ: số chuyến chạm ngưỡng lái liên tục 4h (MSG44), sự cố theo kết luận lỗi, khiếu nại đã duyệt
 * Không dùng vị trí điện thoại (SRS IV.2.5) và không có GPS hộp đen (API-04 chưa tích hợp).
 */

const DEFAULT_WAIT_LIMIT_MINUTES = 60;
// Chuyến hoàn thành trong kỳ có thể bắt đầu trước kỳ (hoặc chạy sớm hơn giờ kế hoạch):
// nới cửa sổ truy vấn planned_start 7 ngày về hai phía, lọc chính xác trong computeDriverPerformance
const LOOKBACK_DAYS = 7;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// Thao tác của 1 tài xế trên 1 chuyến trải dài quá mức này coi là bất thường (quên bấm / dữ liệu sai):
// không tính vào giờ chạy và số đêm, đánh dấu để Manager kiểm tra
const MAX_TRIP_SPAN_HOURS = 72;

const COMPANY_FAULTS = new Set(['COMPANY', 'CARRIER', 'DRIVER']);
const APPROVED_CLAIM_STATUSES = new Set(['APPROVED', 'PAID', 'CLOSED_COMPENSATED']);
const INACTIVE_DRIVER_STATUSES = new Set(['INACTIVE', 'SUSPENDED', 'LOCKED', 'DISABLED', 'TERMINATED']);
const DELIVERY_STOP_TYPES = new Set(['DELIVERY', 'DROP_OFF', 'DROPOFF']);

const norm = (v) => String(v ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
const toMs = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const ms = new Date(v).getTime();
  return Number.isFinite(ms) ? ms : null;
};
const round1 = (n) => Math.round(n * 10) / 10;
// Ngày theo giờ Việt Nam (số ngày kể từ epoch) — để đếm ngày công / đêm qua đêm
const vnDayIndex = (ms) => Math.floor((ms + VN_OFFSET_MS) / DAY_MS);

const isCompletedStatus = (s) => norm(s) === 'COMPLETED';
const isCancelledStatus = (s) => ['CANCELLED', 'CANCELED'].includes(norm(s));
const isSecondaryRole = (role) => /SECOND|ASSIST|CO_?DRIVER|PHU/.test(norm(role));
const classifyFault = (fault) => {
  const f = norm(fault);
  if (!f) return 'pending';
  return COMPANY_FAULTS.has(f) ? 'company' : 'objective';
};

/** Tài xế đang phụ trách chuyến tại thời điểm ms (theo assigned_time / released_time). */
const isActiveAt = (assignment, ms) => {
  if (ms === null) return !assignment.releasedMs;
  if (assignment.assignedMs !== null && ms < assignment.assignedMs) return false;
  if (assignment.releasedMs !== null && ms >= assignment.releasedMs) return false;
  return true;
};

/** Thời điểm hoàn thành chuyến: giờ đến điểm cuối (G24: chưa có history Completed), dự phòng updated_at. */
const getCompletedAtMs = (trip, tripEvents) => {
  let max = null;
  (trip.trip_stops || []).forEach((st) => {
    const ms = toMs(st.actual_arrival);
    if (ms !== null && (max === null || ms > max)) max = ms;
  });
  (tripEvents || []).forEach((e) => {
    const ms = toMs(e.phone_time);
    if (ms !== null && (max === null || ms > max)) max = ms;
  });
  return max ?? toMs(trip.updated_at);
};

const inRange = (ms, range) => {
  if (!range) return true;
  if (ms === null) return false;
  return ms >= range.startMs && ms < range.endMs;
};

const buildRoute = (stops) => {
  const first = stops[0]?.locations?.name;
  const last = stops[stops.length - 1]?.locations?.name;
  if (first && last && first !== last) return `${first} → ${last}`;
  return first || last || null;
};

/**
 * Phần tính thuần (không truy vấn DB) — tách riêng để test.
 * @param {object} input
 * @param {Array} input.drivers        driver_profiles (+ users)
 * @param {Array} input.tripDrivers    trip_drivers (+ trips + trip_stops)
 * @param {Array} input.events         trip_events của các chuyến trên
 * @param {Array} input.incidents      incidents của các chuyến trên
 * @param {Array} input.claims         compensation_claims liên quan
 * @param {Array} input.notifications  thông báo MSG44 của các chuyến trên
 * @param {{start:string,end:string}|null} input.dateRange
 * @param {number} [input.waitLimitMinutes]
 */
function computeDriverPerformance({
  drivers = [],
  tripDrivers = [],
  events = [],
  incidents = [],
  claims = [],
  notifications = [],
  dateRange = null,
  waitLimitMinutes = DEFAULT_WAIT_LIMIT_MINUTES
}) {
  const range = dateRange ? { startMs: toMs(dateRange.start), endMs: toMs(dateRange.end) } : null;
  const waitLimit = Number(waitLimitMinutes) > 0 ? Number(waitLimitMinutes) : DEFAULT_WAIT_LIMIT_MINUTES;

  // --- Gom chuyến và phân công ---
  const trips = new Map(); // tripId -> { trip, assignments: [] }
  tripDrivers.forEach((td) => {
    const trip = td.trips || td.trip;
    if (!trip?.id) return;
    const tripId = Number(trip.id);
    if (!trips.has(tripId)) {
      const stops = [...(trip.trip_stops || [])].sort((a, b) => Number(a.sequence) - Number(b.sequence));
      trips.set(tripId, { trip: { ...trip, trip_stops: stops }, assignments: [] });
    }
    trips.get(tripId).assignments.push({
      driverId: Number(td.driver_id),
      secondary: isSecondaryRole(td.driver_role),
      replacement: norm(td.assignment_type) === 'REPLACEMENT',
      assignedMs: toMs(td.assigned_time),
      releasedMs: toMs(td.released_time)
    });
  });

  const eventsByTrip = new Map();
  events.forEach((e) => {
    const tId = Number(e.trip_id);
    if (!eventsByTrip.has(tId)) eventsByTrip.set(tId, []);
    eventsByTrip.get(tId).push({ ...e, ms: toMs(e.phone_time), type: norm(e.event_type) });
  });
  eventsByTrip.forEach((list) => list.sort((a, b) => (a.ms ?? 0) - (b.ms ?? 0)));

  /** Tài xế nhận một thao tác: driver_id ghi trên event, nếu thiếu thì mọi tài xế đang phụ trách lúc đó. */
  const eventOwners = (tripInfo, e) => {
    if (e.driver_id !== null && e.driver_id !== undefined) return [Number(e.driver_id)];
    return tripInfo.assignments.filter((a) => isActiveAt(a, e.ms)).map((a) => a.driverId);
  };

  const blankStats = () => ({
    completed: 0,
    completedPrimary: 0,
    completedSecondary: 0,
    partial: 0,
    unfinished: 0,
    km: 0,
    days: new Set(),
    nights: 0,
    runMinutes: 0,
    runMeasured: 0,
    spanAnomalies: 0,
    tripsWithoutActions: 0,
    waitMinutes: 0,
    waitMeasured: 0,
    waitOverLimit: 0,
    msg44Trips: new Set(),
    incidentsCompany: 0,
    incidentsObjective: 0,
    incidentsPending: 0,
    companyIncidentIds: new Set(),
    deliveredOrderIds: new Set(),
    claimsApproved: 0,
    trips: []
  });
  const stats = new Map();
  const statOf = (driverId) => {
    if (!stats.has(driverId)) stats.set(driverId, blankStats());
    return stats.get(driverId);
  };

  // --- Từng chuyến ---
  trips.forEach((tripInfo, tripId) => {
    const { trip, assignments } = tripInfo;
    const stops = trip.trip_stops;
    const tripEvents = eventsByTrip.get(tripId) || [];
    const completed = isCompletedStatus(trip.status);
    const cancelled = isCancelledStatus(trip.status);
    const completedAtMs = completed ? getCompletedAtMs(trip, tripEvents) : null;
    const plannedStartMs = toMs(trip.planned_start);

    let periodKind = null;
    if (completed && inRange(completedAtMs, range)) periodKind = 'completed';
    else if (!completed && !cancelled && inRange(plannedStartMs, range)) periodKind = 'unfinished';
    else if (cancelled && inRange(plannedStartMs, range)) periodKind = 'cancelled';
    if (!periodKind) return;

    const driverIds = [...new Set(assignments.map((a) => a.driverId))];
    const perDriver = new Map(driverIds.map((id) => [id, {
      km: 0,
      secondary: assignments.some((a) => a.driverId === id && a.secondary) &&
        !assignments.some((a) => a.driverId === id && !a.secondary),
      firstMs: null,
      lastMs: null,
      firstLeftMs: null,
      lastArrivedMs: null,
      // Tài xế đã bắt đầu chạy: có thao tác thực hiện chuyến (Đến / Rời / Bốc hàng…), không tính bước "Nhận chuyến"
      started: false
    }]));

    // Km kế hoạch chia theo chặng: chặng tới điểm i thuộc tài xế đang phụ trách lúc đến điểm i
    if (completed) {
      const plannedKm = Number(trip.planned_distance || 0);
      const legKm = new Map(driverIds.map((id) => [id, 0]));
      let totalLegKm = 0;
      stops.forEach((st, idx) => {
        const km = idx === 0 ? 0 : Number(st.distance_from_previous_stop || 0);
        if (!(km > 0)) return;
        totalLegKm += km;
        const arrMs = toMs(st.actual_arrival);
        assignments.filter((a) => isActiveAt(a, arrMs)).forEach((a) => {
          legKm.set(a.driverId, legKm.get(a.driverId) + km);
        });
      });
      const hasReplacement = assignments.some((a) =>
        a.replacement || (a.releasedMs !== null && (completedAtMs === null || a.releasedMs < completedAtMs)));
      // Tài xế đang phụ trách lúc hoàn thành (không có ai — VD đều nhả đúng lúc kết thúc — thì tính mọi người)
      const activeAtEnd = new Set(assignments.filter((a) => isActiveAt(a, completedAtMs)).map((a) => a.driverId));
      driverIds.forEach((id) => {
        let km;
        if (!hasReplacement) {
          // Không thay tài xế: mỗi tài xế trên xe (chính / phụ) nhận đủ km của chuyến
          km = activeAtEnd.size === 0 || activeAtEnd.has(id) ? plannedKm : 0;
        } else if (totalLegKm > 0) {
          km = plannedKm * (legKm.get(id) / totalLegKm);
        } else {
          // Không có km từng chặng: chuyến tính cho tài xế còn phụ trách lúc hoàn thành
          km = assignments.some((a) => a.driverId === id && isActiveAt(a, completedAtMs)) ? plannedKm : 0;
        }
        perDriver.get(id).km = km;
      });

      // Đơn đã giao: thuộc tài xế đang phụ trách lúc đến điểm giao (để gắn khiếu nại theo đơn)
      stops.forEach((st) => {
        if (!DELIVERY_STOP_TYPES.has(norm(st.stop_type)) || !st.order_id) return;
        const arrMs = toMs(st.actual_arrival);
        if (arrMs === null) return;
        assignments.filter((a) => isActiveAt(a, arrMs)).forEach((a) => {
          statOf(a.driverId).deliveredOrderIds.add(Number(st.order_id));
        });
      });
    }

    // Thao tác của tài xế: ngày có chạy, giờ chạy (Rời đầu → Đến cuối), đêm qua đêm
    tripEvents.forEach((e) => {
      if (e.ms === null) return;
      eventOwners(tripInfo, e).forEach((id) => {
        const pd = perDriver.get(id);
        if (!pd) return;
        if (inRange(e.ms, range)) statOf(id).days.add(vnDayIndex(e.ms));
        if (pd.firstMs === null || e.ms < pd.firstMs) pd.firstMs = e.ms;
        if (pd.lastMs === null || e.ms > pd.lastMs) pd.lastMs = e.ms;
        if ((e.type === 'LEFT' || e.type === 'DEPARTED') && (pd.firstLeftMs === null || e.ms < pd.firstLeftMs)) pd.firstLeftMs = e.ms;
        if (e.type === 'ARRIVED' && (pd.lastArrivedMs === null || e.ms > pd.lastArrivedMs)) pd.lastArrivedMs = e.ms;
        if (e.type !== 'ACCEPTED') pd.started = true;
      });
    });

    // Chờ tại điểm (MSG68): Arrived → Left cùng điểm (điểm cuối không có Left thì lấy thao tác cuối tại điểm)
    if (completed) {
      const byStop = new Map();
      tripEvents.forEach((e) => {
        if (!e.trip_stop_id || e.ms === null) return;
        const sId = Number(e.trip_stop_id);
        if (!byStop.has(sId)) byStop.set(sId, []);
        byStop.get(sId).push(e);
      });
      byStop.forEach((list) => {
        const arrived = list.find((e) => e.type === 'ARRIVED');
        if (!arrived) return;
        const after = list.filter((e) => e.ms > arrived.ms);
        const left = after.find((e) => e.type === 'LEFT' || e.type === 'DEPARTED') || after[after.length - 1];
        if (!left) return;
        const minutes = (left.ms - arrived.ms) / 60000;
        eventOwners(tripInfo, arrived).forEach((id) => {
          if (!perDriver.has(id)) return;
          const s = statOf(id);
          s.waitMinutes += minutes;
          s.waitMeasured += 1;
          if (minutes > waitLimit) s.waitOverLimit += 1;
        });
      });
    }

    driverIds.forEach((id) => {
      const s = statOf(id);
      const pd = perDriver.get(id);
      const partial = completed && pd.km > 0 && pd.km < Number(trip.planned_distance || 0) - 0.05;
      let runMinutes = null;
      const spanAnomaly = pd.firstMs !== null && pd.lastMs !== null &&
        pd.lastMs - pd.firstMs > MAX_TRIP_SPAN_HOURS * 3600000;
      if (completed && !spanAnomaly && pd.firstLeftMs !== null && pd.lastArrivedMs !== null && pd.lastArrivedMs > pd.firstLeftMs) {
        runMinutes = (pd.lastArrivedMs - pd.firstLeftMs) / 60000;
      }
      const tookPart = !completed || pd.km > 0 || pd.firstMs !== null ||
        assignments.some((a) => a.driverId === id && isActiveAt(a, completedAtMs));

      if (periodKind === 'completed' && tookPart) {
        s.completed += 1;
        if (pd.secondary) s.completedSecondary += 1;
        else s.completedPrimary += 1;
        if (partial) s.partial += 1;
        s.km += pd.km;
        if (runMinutes !== null) {
          s.runMinutes += runMinutes;
          s.runMeasured += 1;
        }
        if (spanAnomaly) {
          s.spanAnomalies += 1;
        } else if (pd.firstMs !== null && pd.lastMs !== null) {
          s.nights += Math.max(0, vnDayIndex(pd.lastMs) - vnDayIndex(pd.firstMs));
        }
        // Chuyến được tính công nhưng tài xế không bấm thao tác nào (VD chuyến được đóng từ phía điều phối /
        // hệ thống): vẫn tính ngày chạy theo giờ đến các điểm tài xế phụ trách, không có thì theo ngày hoàn thành.
        if (pd.firstMs === null) {
          s.tripsWithoutActions += 1;
          const stopDays = stops
            .map((st) => toMs(st.actual_arrival))
            .filter((ms) => ms !== null && inRange(ms, range) &&
              assignments.some((a) => a.driverId === id && isActiveAt(a, ms)));
          const fallback = stopDays.length > 0 ? stopDays : (inRange(completedAtMs, range) ? [completedAtMs] : []);
          fallback.forEach((ms) => s.days.add(vnDayIndex(ms)));
        }
      } else if (periodKind === 'unfinished') {
        s.unfinished += 1;
      }

      s.trips.push({
        id: tripId,
        code: trip.trip_code || `TRIP-${tripId}`,
        route: buildRoute(stops),
        planned_start: trip.planned_start || null,
        completed_at: completedAtMs !== null ? new Date(completedAtMs).toISOString() : null,
        status: trip.status || null,
        // Chuyến được tính công trong kỳ (hoàn thành trong kỳ và tài xế có tham gia) — dùng cho bảng lương nháp
        counted: periodKind === 'completed' && tookPart,
        // Chuyến bị huỷ trong kỳ sau khi tài xế đã bắt đầu chạy — bảng lương trả mức cố định
        cancelled_after_start: periodKind === 'cancelled' && pd.started,
        role: pd.secondary ? 'SECONDARY' : 'PRIMARY',
        replaced: completed && assignments.some((a) => a.driverId === id && a.releasedMs !== null && a.releasedMs < (completedAtMs ?? Infinity)),
        replacement: assignments.some((a) => a.driverId === id && a.replacement),
        planned_distance_km: trip.planned_distance !== null && trip.planned_distance !== undefined ? Number(trip.planned_distance) : null,
        km: completed ? round1(pd.km) : null,
        run_minutes: runMinutes !== null ? Math.round(runMinutes) : null,
        span_anomaly: completed && spanAnomaly
      });
    });

    // Sự cố: thuộc tài xế đang phụ trách lúc báo (người báo luôn được tính)
    incidents.filter((i) => Number(i.trip_id) === tripId).forEach((inc) => {
      const atMs = toMs(inc.reported_time) ?? toMs(inc.created_at);
      const owners = new Set(assignments.filter((a) => isActiveAt(a, atMs)).map((a) => a.driverId));
      if (inc.reported_by !== null && inc.reported_by !== undefined && perDriver.has(Number(inc.reported_by))) {
        owners.add(Number(inc.reported_by));
      }
      const kind = classifyFault(inc.fault);
      owners.forEach((id) => {
        const s = statOf(id);
        if (kind === 'company') {
          s.incidentsCompany += 1;
          s.companyIncidentIds.add(Number(inc.id));
        } else if (kind === 'objective') s.incidentsObjective += 1;
        else s.incidentsPending += 1;
      });
    });
  });

  // MSG44: mỗi chuyến JOB-02 gửi tối đa 1 thông báo cho mỗi người nhận
  const userToDriver = new Map();
  drivers.forEach((d) => {
    const uid = d.users?.id ?? d.user_account_id;
    if (uid !== null && uid !== undefined) userToDriver.set(Number(uid), Number(d.id));
  });
  notifications.forEach((n) => {
    const driverId = userToDriver.get(Number(n.user_account_id));
    if (driverId === undefined || !stats.has(driverId)) return;
    const s = stats.get(driverId);
    const tripId = Number(n.target_id);
    if (s.trips.some((t) => t.id === tripId)) s.msg44Trips.add(tripId);
  });

  // Khiếu nại đã duyệt: gắn sự cố lỗi công ty của tài xế, hoặc khiếu nại theo đơn (không có sự cố) tài xế đã giao
  claims.forEach((c) => {
    if (!APPROVED_CLAIM_STATUSES.has(norm(c.status))) return;
    stats.forEach((s) => {
      const byIncident = c.incident_id && s.companyIncidentIds.has(Number(c.incident_id));
      const byOrder = !c.incident_id && c.order_id && s.deliveredOrderIds.has(Number(c.order_id));
      if (byIncident || byOrder) s.claimsApproved += 1;
    });
  });

  const list = drivers.map((d) => {
    const s = stats.get(Number(d.id)) || blankStats();
    const status = d.status || 'Active';
    const hasActivity = s.trips.length > 0;
    return {
      id: d.id,
      user_id: d.users?.id ?? null,
      name: d.users?.full_name || d.users?.username || `Tài xế #${d.id}`,
      phone: d.users?.phone || null,
      license_number: d.license_number || null,
      license_class: d.license_class || null,
      status,
      // Ẩn mặc định trên màn hình: tài xế đã khoá / nghỉ việc ("On Trip" vẫn là đang làm)
      is_inactive: INACTIVE_DRIVER_STATUSES.has(norm(status)),
      has_activity: hasActivity,
      // Sản lượng — đầu vào bảng công
      completed_trips: s.completed,
      completed_as_primary: s.completedPrimary,
      completed_as_secondary: s.completedSecondary,
      partial_trips: s.partial,
      unfinished_trips: s.unfinished,
      total_distance_km: round1(s.km),
      working_days: s.days.size,
      overnight_count: s.nights,
      trip_run_hours: round1(s.runMinutes / 60),
      trip_run_measured: s.runMeasured,
      // Chuyến có thao tác trải dài > MAX_TRIP_SPAN_HOURS: bỏ khỏi giờ chạy / số đêm, cần kiểm tra
      span_anomaly_trips: s.spanAnomalies,
      // Chuyến tính công nhưng tài xế không bấm thao tác nào trên app (ngày chạy lấy theo giờ đến điểm)
      trips_without_actions: s.tripsWithoutActions,
      // Chất lượng
      wait_avg_minutes: s.waitMeasured > 0 ? Math.round(s.waitMinutes / s.waitMeasured) : null,
      wait_measured: s.waitMeasured,
      wait_over_limit: s.waitOverLimit,
      // Tuân thủ / an toàn
      continuous_driving_alerts: s.msg44Trips.size,
      incidents_company_fault: s.incidentsCompany,
      incidents_objective: s.incidentsObjective,
      incidents_pending: s.incidentsPending,
      claims_approved: s.claimsApproved,
      trips: s.trips.sort((a, b) => (toMs(b.planned_start) ?? 0) - (toMs(a.planned_start) ?? 0))
    };
  });

  list.sort((a, b) =>
    b.completed_trips - a.completed_trips ||
    b.total_distance_km - a.total_distance_km ||
    String(a.name).localeCompare(String(b.name), 'vi')
  );

  const sum = (key) => list.reduce((acc, d) => acc + (Number(d[key]) || 0), 0);
  return {
    drivers: list,
    summary: {
      total_drivers: list.length,
      drivers_with_activity: list.filter((d) => d.has_activity).length,
      total_completed_trips: list.reduce((acc, d) => acc + d.completed_trips, 0),
      total_distance_km: round1(sum('total_distance_km')),
      total_working_days: sum('working_days'),
      continuous_driving_alerts: sum('continuous_driving_alerts'),
      incidents_company_fault: sum('incidents_company_fault'),
      claims_approved: sum('claims_approved'),
      wait_over_limit: sum('wait_over_limit'),
      wait_limit_minutes: waitLimit,
      max_trip_span_hours: MAX_TRIP_SPAN_HOURS,
      span_anomaly_trips: sum('span_anomaly_trips')
    }
  };
}

async function readWaitLimitMinutes() {
  const row = await prisma.system_settings
    .findFirst({ where: { key: 'waiting_too_long_minutes' }, select: { value: true } })
    .catch(() => null);
  const raw = row?.value;
  const num = Number(typeof raw === 'object' && raw !== null ? (raw.value ?? raw) : raw);
  return Number.isFinite(num) && num > 0 ? num : DEFAULT_WAIT_LIMIT_MINUTES;
}

/**
 * Lấy dữ liệu Hiệu suất tài xế (Screen 41). Lọc kỳ trong truy vấn DB.
 */
async function getDriverPerformance(periodStr) {
  const dateRange = parsePeriodRange(periodStr);
  const tripWhere = dateRange
    ? {
        planned_start: {
          gte: new Date(new Date(dateRange.start).getTime() - LOOKBACK_DAYS * DAY_MS),
          lt: new Date(new Date(dateRange.end).getTime() + LOOKBACK_DAYS * DAY_MS)
        }
      }
    : {};

  const [driversRaw, tripDriversRaw, waitLimitMinutes] = await Promise.all([
    prisma.driver_profiles.findMany({
      select: {
        id: true,
        license_number: true,
        license_class: true,
        status: true,
        users: { select: { id: true, username: true, full_name: true, phone: true } }
      }
    }),
    prisma.trip_drivers.findMany({
      where: { trips: tripWhere },
      select: {
        driver_id: true,
        driver_role: true,
        assignment_type: true,
        assigned_time: true,
        released_time: true,
        trips: {
          select: {
            id: true,
            trip_code: true,
            status: true,
            planned_distance: true,
            planned_start: true,
            updated_at: true,
            trip_stops: {
              select: {
                id: true,
                order_id: true,
                sequence: true,
                stop_type: true,
                planned_arrival: true,
                actual_arrival: true,
                distance_from_previous_stop: true,
                locations: { select: { name: true } }
              },
              orderBy: { sequence: 'asc' }
            }
          }
        }
      }
    }),
    readWaitLimitMinutes()
  ]);

  const tripDrivers = serializePrisma(tripDriversRaw || []);
  const tripIds = [...new Set(tripDrivers.map((td) => td.trips?.id).filter(Boolean).map(String))].map((id) => BigInt(id));

  let events = [];
  let incidents = [];
  let notifications = [];
  if (tripIds.length > 0) {
    [events, incidents, notifications] = await Promise.all([
      prisma.trip_events.findMany({
        where: { trip_id: { in: tripIds } },
        select: { trip_id: true, trip_stop_id: true, driver_id: true, event_type: true, phone_time: true }
      }),
      prisma.incidents.findMany({
        where: { trip_id: { in: tripIds } },
        select: { id: true, trip_id: true, reported_by: true, fault: true, reported_time: true, created_at: true }
      }),
      prisma.notifications.findMany({
        where: { target_type: 'TRIP', target_id: { in: tripIds }, message: { contains: '[MSG44]' } },
        select: { user_account_id: true, target_id: true }
      })
    ]);
  }

  const incidentIds = incidents.map((i) => i.id);
  const orderIds = [...new Set(
    tripDrivers.flatMap((td) => (td.trips?.trip_stops || []).map((s) => s.order_id)).filter(Boolean).map(String)
  )].map((id) => BigInt(id));
  const claims = incidentIds.length > 0 || orderIds.length > 0
    ? await prisma.compensation_claims.findMany({
        where: {
          OR: [
            ...(incidentIds.length > 0 ? [{ incident_id: { in: incidentIds } }] : []),
            ...(orderIds.length > 0 ? [{ order_id: { in: orderIds } }] : [])
          ]
        },
        select: { id: true, order_id: true, incident_id: true, status: true }
      })
    : [];

  return computeDriverPerformance({
    drivers: serializePrisma(driversRaw || []),
    tripDrivers,
    events: serializePrisma(events || []),
    incidents: serializePrisma(incidents || []),
    claims: serializePrisma(claims || []),
    notifications: serializePrisma(notifications || []),
    dateRange,
    waitLimitMinutes
  });
}

module.exports = {
  getDriverPerformance,
  computeDriverPerformance
};
