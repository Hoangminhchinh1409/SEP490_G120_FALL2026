const prisma = require('../../config/prisma');
const driverModel = require('../../models/driverModel');
const fleetModel = require('../../models/fleetModel');
const leaveModel = require('../../models/leaveModel');

const getAllDrivers = async () => {
  const vnNow = new Date(Date.now() + 7 * 3600 * 1000);
  const todayStr = vnNow.toISOString().split('T')[0];
  const dayStart = new Date(`${todayStr}T00:00:00.000Z`);
  const dayOfWeek = dayStart.getUTCDay() === 0 ? 7 : dayStart.getUTCDay();
  const weekMonday = new Date(dayStart.getTime() - (dayOfWeek - 1) * 86400000);
  const weekMondayStr = weekMonday.toISOString().split('T')[0];
  const weekSundayStr = new Date(weekMonday.getTime() + 6 * 86400000).toISOString().split('T')[0];
  const weekStartUtc = new Date(`${weekMondayStr}T00:00:00+07:00`);
  const weekEndUtc = new Date(`${weekSundayStr}T23:59:59.999+07:00`);

  const [profiles, openAssignments, weekTripRows, approvedLeaves, leaveShiftsToday] = await Promise.all([
    fleetModel.findAllDrivers(),
    prisma.trip_drivers.findMany({
      where: {
        released_time: null,
        trips: {
          status: { in: ['Assigned', 'Accepted', 'In Progress', 'In Transit', 'Loading Started', 'Loading Done'] }
        }
      },
      select: {
        driver_id: true,
        trips: { select: { trip_code: true, status: true, planned_start: true, planned_duration: true } }
      }
    }).catch(() => []),
    prisma.trip_drivers.findMany({
      where: {
        released_time: null,
        trips: {
          status: { notIn: ['Cancelled', 'CANCELLED'] },
          planned_start: { gte: weekStartUtc, lte: weekEndUtc }
        }
      },
      select: {
        driver_id: true,
        trips: { select: { planned_start: true, planned_duration: true } }
      }
    }).catch(() => []),
    leaveModel.getLeaveRequests({ status: 'APPROVED' }).catch(() => []),
    prisma.driver_shifts.findMany({
      where: {
        date: new Date(`${todayStr}T00:00:00.000Z`),
        status: { in: ['ON_LEAVE', 'On Leave'] }
      },
      select: { driver_id: true }
    }).catch(() => [])
  ]);

  const activeTripByDriver = new Map();
  const activeTripWindowsByDriver = new Map();
  for (const row of openAssignments || []) {
    const key = String(row.driver_id);
    const tr = row.trips;
    if (!activeTripByDriver.has(key)) {
      activeTripByDriver.set(key, tr?.trip_code || 'ACTIVE');
    }
    if (tr?.planned_start) {
      const startMs = new Date(tr.planned_start).getTime();
      const durMins = Number(tr.planned_duration) > 0 ? Number(tr.planned_duration) : 60;
      const endMs = startMs + durMins * 60000;
      if (!activeTripWindowsByDriver.has(key)) activeTripWindowsByDriver.set(key, []);
      activeTripWindowsByDriver.get(key).push({
        trip_code: tr.trip_code || 'ACTIVE',
        status: tr.status || 'Assigned',
        planned_start: tr.planned_start,
        planned_end: new Date(endMs).toISOString()
      });
    }
  }

  const dailyMinsMap = new Map();
  const weeklyMinsMap = new Map();
  for (const row of weekTripRows || []) {
    const tr = row.trips;
    if (!tr || !tr.planned_start) continue;
    const key = String(row.driver_id);
    const mins = Number(tr.planned_duration) > 0 ? Number(tr.planned_duration) : 60;
    weeklyMinsMap.set(key, (weeklyMinsMap.get(key) || 0) + mins);
    const trVnStr = new Date(new Date(tr.planned_start).getTime() + 7 * 3600 * 1000).toISOString().split('T')[0];
    if (trVnStr === todayStr) {
      dailyMinsMap.set(key, (dailyMinsMap.get(key) || 0) + mins);
    }
  }

  const onLeaveTodaySet = new Set((leaveShiftsToday || []).map((s) => String(s.driver_id)));
  for (const lv of approvedLeaves || []) {
    if (Array.isArray(lv.leave_dates) && lv.leave_dates.includes(todayStr)) {
      onLeaveTodaySet.add(String(lv.driver_id));
    }
  }

  return (profiles || []).map((d) => {
    const u = d.user || {};
    const driverKey = String(d.id);
    const rawSt = String(d.status || '').trim().toUpperCase().replace(/\s+/g, '_');
    const activeTripCode = activeTripByDriver.get(driverKey) || null;
    const hasActiveTrip = Boolean(activeTripCode);
    const isOnLeaveToday = onLeaveTodaySet.has(driverKey);

    let status = 'AVAILABLE';
    if (hasActiveTrip || rawSt === 'ON_TRIP' || rawSt === 'ON_DUTY') status = 'ON_DUTY';
    else if (isOnLeaveToday || rawSt === 'LEAVE' || rawSt === 'ON_LEAVE') status = 'LEAVE';
    else if (rawSt === 'AVAILABLE' || rawSt === 'ACTIVE') status = 'AVAILABLE';
    else if (rawSt === 'RESTING' || rawSt === 'INACTIVE') status = 'RESTING';
    else if (rawSt === 'SUSPENDED') status = 'SUSPENDED';
    else status = rawSt || 'AVAILABLE';

    const dailyHours = Math.round(((dailyMinsMap.get(driverKey) || 0) / 60) * 10) / 10;
    const weeklyHours = Math.round(((weeklyMinsMap.get(driverKey) || 0) / 60) * 10) / 10;
    const maxDailyHours = 10;
    const maxWeeklyHours = 48;
    const remainingDailyHours = Math.max(0, Math.round((maxDailyHours - dailyHours) * 10) / 10);
    const remainingWeeklyHours = Math.max(0, Math.round((maxWeeklyHours - weeklyHours) * 10) / 10);

    let hourLimitStatus = 'OK';
    if (dailyHours >= maxDailyHours || weeklyHours >= maxWeeklyHours) {
      hourLimitStatus = 'LIMIT_REACHED';
    } else if (dailyHours >= 6.5 || weeklyHours >= 38.5) {
      hourLimitStatus = 'WARNING';
    }

    const expYears = d.experience_years !== undefined && d.experience_years !== null
      ? `${d.experience_years} năm kinh nghiệm`
      : null;

    return {
      key: `D${d.id}`,
      id: d.id,
      user_id: d.user_account_id,
      name: u.full_name || (u.username ? `Tài xế ${u.username}` : `Tài xế ${d.id}`),
      phone: u.phone || null,
      email: u.email || null,
      id_card: null,
      license_type: d.license_class ? `Hạng ${d.license_class}` : null,
      license_class: d.license_class || null,
      license_number: d.license_number || null,
      expiry: d.license_expiry || null,
      license_expiry: d.license_expiry || null,
      experience_years: expYears,
      shift_hours_today: dailyHours,
      max_shift_hours: maxDailyHours,
      daily_hours: dailyHours,
      weekly_hours: weeklyHours,
      max_daily_hours: maxDailyHours,
      max_weekly_hours: maxWeeklyHours,
      remaining_daily_hours: remainingDailyHours,
      remaining_weekly_hours: remainingWeeklyHours,
      hour_limit_status: hourLimitStatus,
      is_on_leave_today: isOnLeaveToday,
      assigned_truck: d.assigned_truck || null,
      current_trip: activeTripCode,
      active_trip_windows: activeTripWindowsByDriver.get(driverKey) || [],
      has_active_trip: hasActiveTrip,
      status: status,
      raw_status: d.status
    };
  });
};

const updateDriver = async (id, payload) => {
  const updateData = {};
  if (payload.status) updateData.status = payload.status;
  if (payload.license_class) updateData.license_class = payload.license_class;
  if (payload.license_expiry) updateData.license_expiry = payload.license_expiry;

  return await fleetModel.updateDriver(id, updateData);
};

const getAllVendors = async () => {
  const vendors = await fleetModel.findAllVendors();
  return (vendors || []).map(v => {
    const rawStatus = String(v.approval_status || '').toUpperCase();
    let status = 'PENDING';
    if (rawStatus === 'APPROVED') status = 'APPROVED';
    else if (rawStatus === 'REJECTED') status = 'REJECTED';
    else if (rawStatus === 'SUSPENDED') status = 'SUSPENDED';
    else status = 'PENDING';

    return {
      id: v.id.toString(),
      key: v.id.toString(),
      name: v.company_name,
      contact_person: v.contact_person,
      phone: v.phone,
      truck_types: v.truck_types,
      status: status,
      rating: v.rating !== undefined && v.rating !== null ? Number(v.rating) : null
    };
  });
};

const getLeaveRequests = async ({ status = null } = {}) => {
  return await leaveModel.getLeaveRequests({ status });
};

const decideLeaveRequest = async ({ id, decision, comment = '', reviewerId = null, force_release = false }) => {
  const cleanId = String(id ?? '').trim();
  if (!/^\d+$/.test(cleanId) || Number(cleanId) <= 0) {
    const err = new Error('Mã đơn xin nghỉ không hợp lệ.');
    err.statusCode = 400;
    throw err;
  }

  const shouldForceRelease =
    force_release === true || String(force_release ?? '').trim().toLowerCase() === 'true';

  const normDecision = String(decision || '').trim().toUpperCase();
  if (!['APPROVED', 'REJECTED'].includes(normDecision)) {
    const err = new Error('Quyết định không hợp lệ (chỉ chấp nhận APPROVED hoặc REJECTED).');
    err.statusCode = 400;
    throw err;
  }

  const found = await leaveModel.getLeaveRequestById(cleanId);
  if (!found || !found.raw) {
    const err = new Error('Không tìm thấy đơn báo nghỉ đột xuất này.');
    err.statusCode = 404;
    throw err;
  }

  const current = found.formatted;
  if (current.status !== 'PENDING') {
    const err = new Error(`Đơn xin nghỉ này đã được xử lý trước đó (${current.status}).`);
    err.statusCode = 400;
    throw err;
  }

  const cleanComment = String(comment || '').trim();
  if (normDecision === 'REJECTED' && !cleanComment) {
    const err = new Error('Vui lòng nhập lý do từ chối đơn xin nghỉ.');
    err.statusCode = 400;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const reviewerName = (await leaveModel.getUserDisplayName(reviewerId)) || 'Quản lý';
  const rawChanges =
    typeof found.raw.changes === 'object' && found.raw.changes
      ? { ...found.raw.changes }
      : JSON.parse(found.raw.changes || '{}');

  const dateDisplay = (current.leave_dates || []).map((d) => d.split('-').reverse().join('/')).join(', ');

  if (normDecision === 'REJECTED') {
    const nextChanges = {
      ...rawChanges,
      status: 'REJECTED',
      manager_comment: cleanComment,
      reviewed_by: reviewerId ? Number(reviewerId) : null,
      reviewed_by_name: reviewerName,
      reviewed_at: nowIso,
    };
    await leaveModel.updateLeaveRequestChanges(current.id, nextChanges);
    if (typeof leaveModel.restoreDriverShiftsOnDatesOnRejection === 'function') {
      await leaveModel.restoreDriverShiftsOnDatesOnRejection(current.driver_id, current.leave_dates);
    }

    if (current.driver_user_id) {
      await driverModel.createSystemNotification({
        userAccountId: current.driver_user_id,
        targetType: 'SHIFT',
        targetId: current.id,
        message: `Đơn báo nghỉ đột xuất các ngày ${dateDisplay} của bạn đã bị Quản lý từ chối. Lý do: ${cleanComment}`,
      });
    }

    const updated = await leaveModel.getLeaveRequestById(current.id);
    return {
      leaveRequest: updated?.formatted || { ...current, status: 'REJECTED', manager_comment: cleanComment },
      cancelledShiftsCount: 0,
      releasedTripIds: [],
      message: 'Đã từ chối đơn báo nghỉ đột xuất và thông báo cho tài xế.',
    };
  }

  // Trường hợp APPROVED:
  const liveAffectedTrips = await leaveModel.getDriverAffectedTripsByDates(current.driver_id, current.leave_dates);
  const storedMap = new Map((current.affected_trips || []).map((t) => [Number(t.trip_id), t]));
  liveAffectedTrips.forEach((t) => {
    if (!storedMap.has(Number(t.trip_id))) {
      storedMap.set(Number(t.trip_id), t);
    }
  });
  const mergedAffectedTrips = [...storedMap.values()];
  const affectedTripIds = mergedAffectedTrips.map((t) => Number(t.trip_id)).filter(Boolean);

  // BR-33 / MSG64: Chặn duyệt nghỉ phép nếu tài xế vẫn còn chuyến chưa chạy trừ khi có chỉ thị giải phóng chuyến (force_release)
  if (affectedTripIds.length > 0 && !shouldForceRelease) {
    const tripCodes = mergedAffectedTrips.map((t) => t.trip_code || `#${t.trip_id}`).join(', ');
    const err = new Error(
      `Không thể duyệt đơn nghỉ vì tài xế đang được gán ${affectedTripIds.length} chuyến chưa hoàn thành (${tripCodes}). Vui lòng điều chuyển tài xế khác trước.`,
    );
    err.statusCode = 409;
    err.code = 'MSG64';
    throw err;
  }

  const releasedTripIds = await leaveModel.releaseDriverFromTripsOnApproval(
    current.driver_id,
    affectedTripIds,
    current.reason
  );

  const cancelledShiftsCount = await leaveModel.markDriverShiftsOnDatesAsLeaveApproved(
    current.driver_id,
    current.leave_dates,
    current.reason,
    reviewerId
  );

  const nextChanges = {
    ...rawChanges,
    status: 'APPROVED',
    affected_trips: mergedAffectedTrips,
    manager_comment: cleanComment || 'Đã duyệt cho nghỉ đột xuất',
    reviewed_by: reviewerId ? Number(reviewerId) : null,
    reviewed_by_name: reviewerName,
    reviewed_at: nowIso,
  };
  await leaveModel.updateLeaveRequestChanges(current.id, nextChanges);

  if (current.driver_user_id) {
    await driverModel.createSystemNotification({
      userAccountId: current.driver_user_id,
      targetType: 'SHIFT',
      targetId: current.id,
      message: `Đơn báo nghỉ đột xuất các ngày ${dateDisplay} đã được Quản lý duyệt.${
        releasedTripIds.length > 0
          ? ` ${releasedTripIds.length} chuyến xe bị ảnh hưởng sẽ được Điều phối viên bàn giao cho tài xế khác.`
          : ''
      }`,
    });
  }

  try {
    const dispatchers = await leaveModel.getActiveUsersByRoles([3]);
    const tripCodesText = mergedAffectedTrips.map((t) => t.trip_code).join(', ');
    for (const disp of dispatchers) {
      await driverModel.createSystemNotification({
        userAccountId: disp.id,
        targetType: 'TRIP',
        targetId: releasedTripIds[0] || current.id,
        message:
          releasedTripIds.length > 0
            ? `[Cần đổi tài xế] Tài xế ${current.driver_name} được Quản lý duyệt nghỉ đột xuất ngày ${dateDisplay}. Cần Re-assign ${releasedTripIds.length} chuyến: ${tripCodesText}.`
            : `[Thông báo nghỉ đột xuất] Tài xế ${current.driver_name} được duyệt nghỉ ngày ${dateDisplay}. Lưu ý không điều phối chuyến vào ngày này.`,
      });
    }
  } catch (dispNotifErr) {
    console.warn('Notify dispatchers on approved leave warning:', dispNotifErr.message);
  }

  const updated = await leaveModel.getLeaveRequestById(current.id);
  return {
    leaveRequest: updated?.formatted || { ...current, status: 'APPROVED', affected_trips: mergedAffectedTrips },
    cancelledShiftsCount,
    releasedTripIds,
    message:
      releasedTripIds.length > 0
        ? `Đã duyệt nghỉ đột xuất cho ${current.driver_name}. Đã chuyển ${releasedTripIds.length} chuyến xe sang Điều phối viên để Re-assign tài xế mới.`
        : `Đã duyệt đơn nghỉ đột xuất cho ${current.driver_name} và cập nhật ${cancelledShiftsCount} ngày ca trực.`,
  };
};

const getWeeklyTripMatrix = async ({ from, to, driver_id } = {}) => {
  const vnNow = new Date(Date.now() + 7 * 3600 * 1000);
  const todayStr = vnNow.toISOString().split('T')[0];
  const dayStart = new Date(`${todayStr}T00:00:00.000Z`);
  const dayOfWeek = dayStart.getUTCDay() === 0 ? 7 : dayStart.getUTCDay();
  const weekMonday = new Date(dayStart.getTime() - (dayOfWeek - 1) * 86400000);
  const defaultFrom = weekMonday.toISOString().split('T')[0];
  const defaultTo = new Date(weekMonday.getTime() + 6 * 86400000).toISOString().split('T')[0];

  const fromStr = from ? String(from).split('T')[0] : defaultFrom;
  const toStr = to ? String(to).split('T')[0] : defaultTo;
  const startUtc = new Date(`${fromStr}T00:00:00+07:00`);
  const endUtc = new Date(`${toStr}T23:59:59.999+07:00`);

  const whereClause = {
    released_time: null,
    trips: {
      status: { notIn: ['Cancelled', 'CANCELLED'] },
      planned_start: { gte: startUtc, lte: endUtc }
    }
  };
  if (driver_id && !isNaN(Number(driver_id))) {
    whereClause.driver_id = BigInt(Number(driver_id));
  }

  const rows = await prisma.trip_drivers.findMany({
    where: whereClause,
    select: {
      driver_id: true,
      trips: {
        select: {
          id: true,
          trip_code: true,
          status: true,
          planned_start: true,
          planned_duration: true,
          planned_distance: true,
          trip_stops: {
            orderBy: { sequence: 'asc' },
            select: {
              stop_type: true,
              locations: { select: { name: true, province: true } }
            }
          }
        }
      }
    }
  }).catch(() => []);

  const trips = [];
  const driverMinsMap = {};

  for (const row of rows || []) {
    const tr = row.trips;
    if (!tr || !tr.planned_start) continue;
    const dId = Number(row.driver_id);
    const vnStart = new Date(new Date(tr.planned_start).getTime() + 7 * 3600 * 1000);
    const dateStr = vnStart.toISOString().split('T')[0];
    const startTimeStr = vnStart.toISOString().slice(11, 16);
    const durationMins = Number(tr.planned_duration) > 0 ? Number(tr.planned_duration) : 60;
    const distanceKm = Math.round(Number(tr.planned_distance || 0) * 10) / 10;

    const stops = tr.trip_stops || [];
    const firstLoc = stops[0]?.locations?.name || stops[0]?.locations?.province || '';
    const lastLoc = stops.length > 1
      ? (stops[stops.length - 1]?.locations?.name || stops[stops.length - 1]?.locations?.province || '')
      : '';
    const routeSummary = firstLoc && lastLoc ? `${firstLoc} → ${lastLoc}` : (firstLoc || '');

    trips.push({
      trip_id: Number(tr.id),
      trip_code: tr.trip_code || `TRIP-${tr.id}`,
      driver_id: dId,
      date: dateStr,
      start_time_vn: startTimeStr,
      planned_start: tr.planned_start,
      planned_duration: durationMins,
      planned_distance: distanceKm,
      status: tr.status,
      route_summary: routeSummary
    });

    if (!driverMinsMap[dId]) {
      driverMinsMap[dId] = { weekly_mins: 0, daily_mins: {} };
    }
    driverMinsMap[dId].weekly_mins += durationMins;
    driverMinsMap[dId].daily_mins[dateStr] = (driverMinsMap[dId].daily_mins[dateStr] || 0) + durationMins;
  }

  trips.sort((a, b) => new Date(a.planned_start) - new Date(b.planned_start));

  const driver_hour_stats = {};
  for (const [dId, info] of Object.entries(driverMinsMap)) {
    const weeklyHours = Math.round((info.weekly_mins / 60) * 10) / 10;
    const dailyHoursByDate = {};
    let maxDailyHours = 0;
    for (const [dt, mins] of Object.entries(info.daily_mins)) {
      const h = Math.round((mins / 60) * 10) / 10;
      dailyHoursByDate[dt] = h;
      if (h > maxDailyHours) maxDailyHours = h;
    }
    let hourLimitStatus = 'OK';
    if (maxDailyHours >= 10 || weeklyHours >= 48) {
      hourLimitStatus = 'LIMIT_REACHED';
    } else if (maxDailyHours >= 6.5 || weeklyHours >= 38.5) {
      hourLimitStatus = 'WARNING';
    }
    driver_hour_stats[dId] = {
      weekly_hours: weeklyHours,
      daily_hours_by_date: dailyHoursByDate,
      max_daily_hours: 10,
      max_weekly_hours: 48,
      hour_limit_status: hourLimitStatus
    };
  }

  return { trips, driver_hour_stats };
};

module.exports = {
  getAllDrivers,
  updateDriver,
  getAllVendors,
  getLeaveRequests,
  decideLeaveRequest,
  getWeeklyTripMatrix
};
