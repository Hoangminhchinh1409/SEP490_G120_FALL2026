const tripModel = require("../models/tripModel");
const leaveModel = require("../models/leaveModel");
const prisma = require("../config/prisma");
const { getOrCreateLocation } = require("./orderHelperService");
const { formatTrip } = require("./trip/tripFormatter");
const { onModelWrite } = require("../utils/dbWriteEvents");

const TRIPS_CACHE_TTL_MS = 30000;
// Sau một thao tác ghi, tạm không lưu cache: ghi trong transaction phát sự kiện trước khi commit,
// nên một lần đọc ngay sau đó có thể còn thấy dữ liệu cũ.
const TRIPS_CACHE_COOLDOWN_MS = 10000;
let tripsListCache = { data: null, expiresAt: 0 };
let tripsCacheDisabledUntil = 0;

const invalidateTripsCache = () => {
  tripsListCache = { data: null, expiresAt: 0 };
  tripsCacheDisabledUntil = Date.now() + TRIPS_CACHE_COOLDOWN_MS;
};

// Mọi bảng mà danh sách chuyến (tripModel.findAllTrips + formatTrip) đọc tới:
// tài xế nhận/lấy/giao hàng, sự cố, huỷ đơn, đổi xe… đều làm mới cache, không chỉ thao tác của Dispatcher.
const TRIP_LIST_SOURCE_MODELS = new Set([
  "trips", "trip_stops", "trip_events", "trip_trucks", "trip_drivers", "trip_status_history",
  "incidents", "orders", "order_cargos", "customers", "locations", "trucks", "driver_profiles",
  "users", "waybills", "delivery_evidences", "extra_fees",
]);
onModelWrite(({ model }) => {
  if (TRIP_LIST_SOURCE_MODELS.has(model)) invalidateTripsCache();
});

const getAllTrips = async () => {
  const now = Date.now();
  if (tripsListCache.data && tripsListCache.expiresAt > now) {
    return tripsListCache.data;
  }
  const trips = await tripModel.findAllTrips();
  const formatted = (trips || []).map((t) => formatTrip(t));
  if (Date.now() >= tripsCacheDisabledUntil) {
    tripsListCache = { data: formatted, expiresAt: Date.now() + TRIPS_CACHE_TTL_MS };
  }
  return formatted;
};

const validateSingleDriverEligibility = async ({
  targetDriverId,
  label = "Tài xế",
  resolvedPlannedStart,
  parsedDuration,
  truckRow,
  warnings = [],
}) => {
  const tripStart = resolvedPlannedStart;
  const durationMins = Number(parsedDuration) > 0 ? Number(parsedDuration) : 60;
  const tripEnd = new Date(tripStart.getTime() + durationMins * 60000);
  const bigDriverId = BigInt(Number(targetDriverId));

  const driverProfile = await prisma.driver_profiles.findUnique({
    where: { id: bigDriverId },
    select: {
      id: true,
      status: true,
      license_class: true,
      license_expiry: true,
      users: { select: { status: true, full_name: true } },
    },
  });
  if (!driverProfile) {
    const err = new Error(`Không tìm thấy hồ sơ ${label.toLowerCase()} ID ${targetDriverId}.`);
    err.statusCode = 400;
    throw err;
  }

  const driverDisplay = driverProfile.users?.full_name || `#${targetDriverId}`;
  const drvStatusUpper = String(driverProfile.status || "").trim().toUpperCase();
  const userStatusUpper = String(driverProfile.users?.status || "ACTIVE").trim().toUpperCase();
  if (!["ACTIVE", "AVAILABLE"].includes(drvStatusUpper) || userStatusUpper !== "ACTIVE") {
    const err = new Error(
      `${label} ${driverDisplay} hiện không ở trạng thái sẵn sàng (status: ${driverProfile.status}).`,
    );
    err.statusCode = 400;
    throw err;
  }

  // Kiểm tra không trùng khung giờ [planned_start, planned_end] + nghỉ tối thiểu 30 phút giữa 2 chuyến (BR-16 / MSG26)
  const openDriverTrips = await prisma.trip_drivers.findMany({
    where: {
      driver_id: bigDriverId,
      released_time: null,
      trips: {
        status: {
          in: [
            "Assigned",
            "Accepted",
            "In Progress",
            "In Transit",
            "Loading Started",
            "Loading Done",
          ],
        },
      },
    },
    include: {
      trips: {
        select: {
          trip_code: true,
          status: true,
          planned_start: true,
          planned_duration: true,
        },
      },
    },
  });

  const REST_BUFFER_MINS = 30;
  const restBufferMs = REST_BUFFER_MINS * 60000;
  const newStartMs = tripStart.getTime();
  const newEndMs = tripEnd.getTime();
  const nowMs = Date.now();
  const fmtVnTime = (ms) => {
    const vn = new Date(ms + 7 * 3600 * 1000);
    return `${vn.toISOString().slice(11, 16)} ${vn.toISOString().slice(8, 10)}/${vn.toISOString().slice(5, 7)}`;
  };

  for (const row of openDriverTrips || []) {
    const ex = row.trips;
    if (!ex || !ex.planned_start) continue;
    const exStartMs = new Date(ex.planned_start).getTime();
    const exDurMins = Number(ex.planned_duration) > 0 ? Number(ex.planned_duration) : 60;
    const rawExEndMs = exStartMs + exDurMins * 60000;
    const isRunningNow = ["In Progress", "In Transit", "Loading Started", "Loading Done"].includes(ex.status);
    const effectiveExEndMs = isRunningNow ? Math.max(rawExEndMs, nowMs) : rawExEndMs;

    if (newStartMs < effectiveExEndMs + restBufferMs && newEndMs > exStartMs - restBufferMs) {
      const isDirectOverlap = newStartMs < effectiveExEndMs && newEndMs > exStartMs;
      const err = new Error(
        isDirectOverlap
          ? `${label} ${driverDisplay} bị trùng khung giờ với chuyến ${ex.trip_code || ""} (${fmtVnTime(exStartMs)} – ${fmtVnTime(effectiveExEndMs)}), không thể gán chuyến!`
          : `${label} ${driverDisplay} cần tối thiểu ${REST_BUFFER_MINS} phút nghỉ giữa chuyến ${ex.trip_code || ""} (${fmtVnTime(exStartMs)} – ${fmtVnTime(effectiveExEndMs)}) và chuyến mới.`,
      );
      err.statusCode = 400;
      err.code = "MSG26";
      throw err;
    }
  }

  // Hạn GPLX (BR-16 / MSG35)
  if (driverProfile.license_expiry) {
    const tripDayStr = new Date(tripStart.getTime() + 7 * 3600 * 1000).toISOString().split("T")[0];
    const expDayStr = new Date(driverProfile.license_expiry).toISOString().split("T")[0];
    if (expDayStr < tripDayStr) {
      const err = new Error(
        `Giấy phép lái xe của ${label.toLowerCase()} ${driverDisplay} đã hết hạn (${expDayStr}), không thể điều phối chuyến.`,
      );
      err.statusCode = 400;
      err.code = "MSG35";
      throw err;
    }
  }

  // Hạng GPLX phù hợp loại xe (BR-16 / MSG35)
  if (truckRow?.required_license_class) {
    const LICENSE_RANK = { B2: 1, C: 2, D: 3, E: 4, FC: 5 };
    const drvClass = String(driverProfile.license_class || "").trim().toUpperCase();
    const reqClass = String(truckRow.required_license_class || "").trim().toUpperCase();
    const drvRank = LICENSE_RANK[drvClass] || 0;
    const reqRank = LICENSE_RANK[reqClass] || 0;
    if (reqRank > 0 && drvRank < reqRank) {
      const err = new Error(
        `${label} ${driverDisplay} có bằng lái hạng ${drvClass || "N/A"} không đủ điều kiện lái xe ${truckRow.plate_number} (yêu cầu hạng ${reqClass}).`,
      );
      err.statusCode = 400;
      err.code = "MSG35";
      throw err;
    }
  }

  // Kiểm tra nghỉ phép (On Leave) & Giới hạn giờ làm việc BLLĐ 2019 (10h/ngày, 48h/tuần)
  const startVn = new Date(tripStart.getTime() + 7 * 3600 * 1000);
  const tripVnStr = startVn.toISOString().split("T")[0];
  const tripUtcStr = tripStart.toISOString().split("T")[0];
  const targetDates = [...new Set([tripVnStr, tripUtcStr])];
  const targetDateObjs = targetDates.map((d) => new Date(`${d}T00:00:00.000Z`));

  const [shiftsOnDay, approvedLeaves] = await Promise.all([
    prisma.driver_shifts.findMany({
      where: { driver_id: bigDriverId, date: { in: targetDateObjs } },
      select: { id: true, status: true },
    }),
    leaveModel.getLeaveRequests({ driverProfileId: Number(targetDriverId), status: "APPROVED" }),
  ]);

  const hasShiftOnLeave = (shiftsOnDay || []).some((s) =>
    ["ON_LEAVE", "ON LEAVE"].includes(String(s.status || "").trim().toUpperCase()),
  );
  const hasApprovedLeaveOnDate = (approvedLeaves || []).some(
    (lv) => Array.isArray(lv.leave_dates) && lv.leave_dates.includes(tripVnStr),
  );

  if (hasShiftOnLeave || hasApprovedLeaveOnDate) {
    const err = new Error(
      `${label} ${driverDisplay} đã được duyệt nghỉ phép vào ngày ${tripVnStr}, không thể phân công chuyến!`,
    );
    err.statusCode = 400;
    throw err;
  }

  // Tính tổng giờ chạy trong ngày & trong tuần (Thứ 2 - Chủ Nhật giờ VN) từ các chuyến không bị hủy
  const dayStart = new Date(`${tripVnStr}T00:00:00.000Z`);
  const dayOfWeek = dayStart.getUTCDay() === 0 ? 7 : dayStart.getUTCDay();
  const weekMonday = new Date(dayStart.getTime() - (dayOfWeek - 1) * 86400000);
  const weekMondayStr = weekMonday.toISOString().split("T")[0];
  const weekSundayStr = new Date(weekMonday.getTime() + 6 * 86400000).toISOString().split("T")[0];
  const weekStartUtc = new Date(`${weekMondayStr}T00:00:00+07:00`);
  const weekEndUtc = new Date(`${weekSundayStr}T23:59:59.999+07:00`);

  const weekTripRows = await prisma.trip_drivers.findMany({
    where: {
      driver_id: bigDriverId,
      released_time: null,
      trips: {
        status: { notIn: ["Cancelled", "CANCELLED"] },
        planned_start: { gte: weekStartUtc, lte: weekEndUtc },
      },
    },
    select: {
      trips: {
        select: {
          planned_start: true,
          planned_duration: true,
        },
      },
    },
  });

  let dailyMinutes = 0;
  let weeklyMinutes = 0;
  for (const row of weekTripRows || []) {
    const tr = row.trips;
    if (!tr || !tr.planned_start) continue;
    const trMins = Number(tr.planned_duration) > 0 ? Number(tr.planned_duration) : 60;
    weeklyMinutes += trMins;
    const trVnStr = new Date(new Date(tr.planned_start).getTime() + 7 * 3600 * 1000)
      .toISOString()
      .split("T")[0];
    if (trVnStr === tripVnStr) {
      dailyMinutes += trMins;
    }
  }

  if (dailyMinutes + durationMins > 600) {
    const err = new Error(
      `${label} ${driverDisplay} đã có ${Math.round((dailyMinutes / 60) * 10) / 10} giờ chạy trong ngày ${tripVnStr}, cộng thêm chuyến này sẽ vượt giới hạn 10 giờ/ngày (BLLĐ 2019).`,
    );
    err.statusCode = 400;
    err.code = "MSG67";
    throw err;
  }

  if (weeklyMinutes + durationMins > 2880) {
    const err = new Error(
      `${label} ${driverDisplay} đã có ${Math.round((weeklyMinutes / 60) * 10) / 10} giờ chạy trong tuần, cộng thêm chuyến này sẽ vượt giới hạn 48 giờ/tuần (BLLĐ 2019).`,
    );
    err.statusCode = 400;
    err.code = "MSG67";
    throw err;
  }

  if (dailyMinutes + durationMins >= 390) {
    warnings.push({
      code: "MSG67",
      message: `${label} ${driverDisplay} sắp chạm ngưỡng giới hạn giờ lái trong ngày (${Math.round(((dailyMinutes + durationMins) / 60) * 10) / 10}/10 giờ).`,
    });
  } else if (weeklyMinutes + durationMins >= 2310) {
    warnings.push({
      code: "MSG67",
      message: `${label} ${driverDisplay} sắp chạm ngưỡng giới hạn giờ lái trong tuần (${Math.round(((weeklyMinutes + durationMins) / 60) * 10) / 10}/48 giờ).`,
    });
  }
};

// MSG31: trong danh sách điểm dừng, điểm giao của một đơn không được nằm trước điểm lấy của chính đơn đó
const assertDeliveryAfterPickup = (stops = [], defaultOrderId = null) => {
  const firstPickupIdx = new Map();
  const firstDropoffIdx = new Map();
  stops.forEach((s, idx) => {
    const sType = String(s.type || s.stop_type || "").toUpperCase();
    const orderKey = String(s.order_id ?? defaultOrderId ?? "");
    if (!orderKey) return;
    if (sType === "PICKUP" && !firstPickupIdx.has(orderKey)) firstPickupIdx.set(orderKey, idx);
    if ((sType === "DROPOFF" || sType === "DROP-OFF") && !firstDropoffIdx.has(orderKey)) {
      firstDropoffIdx.set(orderKey, idx);
    }
  });
  for (const [orderKey, dropIdx] of firstDropoffIdx) {
    const pickIdx = firstPickupIdx.get(orderKey);
    if (pickIdx !== undefined && dropIdx < pickIdx) {
      const err = new Error("Điểm giao phải nằm sau điểm lấy hàng của đơn.");
      err.statusCode = 400;
      err.code = "MSG31";
      throw err;
    }
  }
};

const createTrip = async (payload, userId = 1) => {
  const {
    order_id,
    order_ids,
    order_code,
    truck_id,
    truck_plate,
    driver_id,
    driver_name,
    driver1_name,
    driver2_id,
    driver2_name,
    stops,
    planned_start,
    planned_distance,
    planned_duration,
    allocation_type,
    transport_mode,
    vendor_id,
    vendor_name,
    vendor_tracking_code,
    vendor_cost,
    vendor_vehicles_count,
  } = payload;

  // Tìm đơn hàng thực tế trong DB & kiểm tra trạng thái hợp lệ (chỉ lập chuyến cho đơn READY_FOR_PLANNING, hỗ trợ ghép nhiều đơn order_ids - BUG-SYS-14)
  const rawOrderIdentifiers = Array.isArray(order_ids) && order_ids.length > 0
    ? order_ids
    : (order_id || order_code ? [order_id || order_code] : []);
  if (rawOrderIdentifiers.length === 0) {
    const err = new Error("Vui lòng chọn đơn hàng hợp lệ để lập chuyến.");
    err.statusCode = 400;
    throw err;
  }

  const matchedOrders = [];
  const seenOrderIds = new Set();
  for (const ident of rawOrderIdentifiers) {
    const o = await tripModel.findOrderByCodeOrId(ident);
    if (!o) {
      const err = new Error(`Không tìm thấy đơn hàng ${ident}.`);
      err.statusCode = 404;
      throw err;
    }
    const normSt = String(o.status || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "_");
    const allowSplitContinuation = Boolean(payload?.allow_multi_truck_split);
    if (normSt !== "READY_FOR_PLANNING" && !(allowSplitContinuation && normSt === "ASSIGNED")) {
      const err = new Error(
        `Chỉ có thể lập chuyến cho đơn hàng đang ở trạng thái READY_FOR_PLANNING (đơn ${o.order_code || o.id} hiện ở trạng thái: ${o.status}).`,
      );
      err.statusCode = 400;
      throw err;
    }
    if (!seenOrderIds.has(String(o.id))) {
      seenOrderIds.add(String(o.id));
      matchedOrders.push(o);
    }
  }

  if (matchedOrders.length > 1) {
    const firstCustId = String(matchedOrders[0].customer_id || "");
    const diffCustomer = matchedOrders.some((o) => String(o.customer_id || "") !== firstCustId);
    if (diffCustomer) {
      const err = new Error("Chỉ được ghép các đơn hàng của cùng một khách hàng vào một chuyến.");
      err.statusCode = 400;
      throw err;
    }
    const notAgreed = matchedOrders.find((o) => !o.customer_agrees_to_grouping);
    if (notAgreed) {
      const err = new Error(
        `Đơn hàng ${notAgreed.order_code || notAgreed.id} chưa được khách hàng đồng ý đi ghép chuyến.`,
      );
      err.statusCode = 400;
      throw err;
    }
  }

  const matchedOrder = matchedOrders[0];
  const resolvedOrderId = matchedOrder.id;

  // TRƯỜNG HỢP 1: BÀN GIAO NHÀ XE ĐỐI TÁC 3PL
  const mode = String(
    allocation_type || transport_mode || "INTERNAL",
  ).toUpperCase();
  if (mode === "VENDOR" || Boolean(vendor_tracking_code)) {
    const cleanTrackingCode = vendor_tracking_code ? String(vendor_tracking_code).trim() : "";
    if (!cleanTrackingCode) {
      const err = new Error(
        "Vui lòng nhập mã vận đơn đối tác (vendor_tracking_code)",
      );
      err.statusCode = 400;
      err.code = "MSG01";
      throw err;
    }
    if (cleanTrackingCode.length > 50) {
      const err = new Error("Mã vận đơn đối tác tối đa 50 ký tự.");
      err.statusCode = 400;
      err.code = "MSG02";
      throw err;
    }
    const matchedVendor = await tripModel.findVendorByNameOrId(
      vendor_id || vendor_name,
    );
    if (!matchedVendor) {
      const err = new Error("Không tìm thấy nhà xe đối tác hợp lệ.");
      err.statusCode = 400;
      throw err;
    }
    if (String(matchedVendor.approval_status || "").trim().toUpperCase() !== "APPROVED") {
      const err = new Error(
        `Nhà xe "${matchedVendor.company_name}" chưa được Quản lý phê duyệt. Chỉ được giao đơn cho nhà xe đã được phê duyệt.`,
      );
      err.statusCode = 400;
      throw err;
    }

    const handoverOrderIds = matchedOrders.map((o) => o.id);
    if (handoverOrderIds.length > 0) {
      await tripModel.assignOrderToVendor({
        orderId: resolvedOrderId,
        orderIds: handoverOrderIds,
        vendorId: matchedVendor.id,
        vendorName:
          matchedVendor.company_name || vendor_name || "Nhà xe đối tác 3PL",
        vendorTrackingCode: cleanTrackingCode,
        vendorCost: vendor_cost,
        vendorVehicleCount: vendor_vehicles_count,
        userId,
      });
    }

    return {
      id: `3PL-${cleanTrackingCode || Date.now().toString().slice(-4)}`,
      raw_id: resolvedOrderId,
      allocation_type: "VENDOR",
      vendor_name:
        matchedVendor.company_name || vendor_name || "Nhà xe đối tác 3PL",
      vendor_tracking_code: cleanTrackingCode,
      status: "HANDED_OVER_VENDOR",
      order_id: resolvedOrderId,
      order_ids: handoverOrderIds,
      order_code: matchedOrder?.order_code || order_code,
    };
  }

  // TRƯỜNG HỢP 2: PHÂN BỔ XE NỘI BỘ & TÀI XẾ
  if (truck_id !== undefined && truck_id !== null && (isNaN(Number(truck_id)) || Number(truck_id) <= 0)) {
    const err = new Error(`Mã xe tải không hợp lệ: ${truck_id}`);
    err.statusCode = 400;
    throw err;
  }
  let truckId = truck_id ? Number(truck_id) : null;
  if (!truckId && truck_plate) {
    truckId = await tripModel.findTruckByPlate(truck_plate);
    if (!truckId) {
      const err = new Error(`Không tìm thấy xe tải với biển số ${truck_plate}`);
      err.statusCode = 400;
      throw err;
    }
  }
  if (!truckId) {
    const err = new Error("Vui lòng chọn xe tải hợp lệ để phân bổ chuyến.");
    err.statusCode = 400;
    throw err;
  }

  const parseFlexiblePlannedStart = (rawVal) => {
    if (!rawVal) return null;
    const str = String(rawVal).trim();
    const hmOnly = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (hmOnly) {
      const vnToday = new Date(Date.now() + 7 * 3600 * 1000).toISOString().split("T")[0];
      const hh = hmOnly[1].padStart(2, "0");
      const mm = hmOnly[2].padStart(2, "0");
      const ss = (hmOnly[3] || "00").padStart(2, "0");
      const dt = new Date(`${vnToday}T${hh}:${mm}:${ss}+07:00`);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    const vnDateHm = str.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (vnDateHm) {
      const [, dd, mo, yyyy, h, m, s] = vnDateHm;
      const dt = new Date(`${yyyy}-${mo}-${dd}T${h.padStart(2, "0")}:${m.padStart(2, "0")}:${(s || "00").padStart(2, "0")}+07:00`);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    const isoSpace = str.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (isoSpace) {
      const [, ymd, h, m, s] = isoSpace;
      const dt = new Date(`${ymd}T${h.padStart(2, "0")}:${m.padStart(2, "0")}:${(s || "00").padStart(2, "0")}+07:00`);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    const direct = new Date(str);
    return Number.isNaN(direct.getTime()) ? null : direct;
  };

  let resolvedPlannedStart = new Date();
  const parsedExplicitStart = parseFlexiblePlannedStart(planned_start);
  if (parsedExplicitStart) {
    resolvedPlannedStart = parsedExplicitStart;
  } else if (matchedOrder?.requested_pickup_date) {
    const parsedReq = parseFlexiblePlannedStart(matchedOrder.requested_pickup_date);
    if (parsedReq) {
      resolvedPlannedStart = parsedReq;
    }
  }

  // Kiểm tra trạng thái xe (chỉ khóa cứng xe bảo trì/ngưng hoạt động; xe đang chạy chuyến khác kiểm tra theo khung giờ + 30p quay đầu)
  let truckRow = null;
  if (truckId && prisma.trucks) {
    truckRow = await prisma.trucks.findUnique({
      where: { id: BigInt(Number(truckId)) },
    });
    if (!truckRow || truckRow.deleted_at) {
      const err = new Error(`Không tìm thấy xe tải với ID ${truckId}`);
      err.statusCode = 400;
      throw err;
    }
    const truckStatusUpper = String(truckRow.status || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "_");
    if (["MAINTENANCE", "INACTIVE"].includes(truckStatusUpper)) {
      const err = new Error(
        `Xe tải ${truckRow.plate_number} hiện đang ở trạng thái ${truckRow.status}, không thể phân bổ chuyến mới!`,
      );
      err.statusCode = 400;
      throw err;
    }

    // Kiểm tra trùng khung giờ [planned_start, planned_end] + 30 phút quay đầu của xe (trip_trucks)
    const openTruckTrips = await prisma.trip_trucks.findMany({
      where: {
        truck_id: BigInt(Number(truckId)),
        trips: {
          status: {
            in: [
              "Assigned",
              "Accepted",
              "In Progress",
              "In Transit",
              "Loading Started",
              "Loading Done",
            ],
          },
        },
      },
      include: {
        trips: { select: { trip_code: true, status: true, planned_start: true, planned_duration: true } },
      },
    });

    const newTruckStartMs = resolvedPlannedStart.getTime();
    const newTruckDurMins = Number(planned_duration) > 0 ? Number(planned_duration) : 60;
    const newTruckEndMs = newTruckStartMs + newTruckDurMins * 60000;
    const truckBufferMs = 30 * 60000;
    const nowMs = Date.now();
    for (const row of openTruckTrips || []) {
      const ex = row.trips;
      if (!ex || !ex.planned_start) continue;
      const exStartMs = new Date(ex.planned_start).getTime();
      const exDurMins = Number(ex.planned_duration) > 0 ? Number(ex.planned_duration) : 60;
      const rawExEndMs = exStartMs + exDurMins * 60000;
      const isRunningNow = ["In Progress", "In Transit", "Loading Started", "Loading Done"].includes(ex.status);
      const effectiveExEndMs = isRunningNow ? Math.max(rawExEndMs, nowMs) : rawExEndMs;
      if (newTruckStartMs < effectiveExEndMs + truckBufferMs && newTruckEndMs > exStartMs - truckBufferMs) {
        const err = new Error(
          `Xe tải ${truckRow.plate_number} bị trùng khung giờ hoặc chưa đủ 30 phút quay đầu với chuyến ${ex.trip_code || ""} (trạng thái: ${ex.status}), không thể phân bổ!`,
        );
        err.statusCode = 400;
        throw err;
      }
    }

    // Kiểm tra hạn đăng kiểm & bảo hiểm xe (BUG-SYS-11)
    const todayVnStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().split("T")[0];
    if (truckRow.inspection_expiry) {
      const inspStr = new Date(truckRow.inspection_expiry).toISOString().split("T")[0];
      if (inspStr < todayVnStr) {
        const err = new Error(`Xe tải ${truckRow.plate_number} đã hết hạn đăng kiểm (${inspStr}), không thể điều phối!`);
        err.statusCode = 400;
        throw err;
      }
    }
    if (truckRow.insurance_expiry) {
      const insStr = new Date(truckRow.insurance_expiry).toISOString().split("T")[0];
      if (insStr < todayVnStr) {
        const err = new Error(`Xe tải ${truckRow.plate_number} đã hết hạn bảo hiểm (${insStr}), không thể điều phối!`);
        err.statusCode = 400;
        throw err;
      }
    }

    // BR-12: Tổng trọng lượng thực tế trên xe tuyệt đối không được vượt tải trọng cho phép (không dùng chargeable weight)
    const totalOrderWeight = matchedOrders.reduce((orderSum, ord) => {
      const cargosArr = Array.isArray(ord?.order_cargos)
        ? ord.order_cargos
        : ord?.order_cargos
          ? [ord.order_cargos]
          : [];
      return (
        orderSum +
        cargosArr.reduce(
          (sum, c) => sum + Number(c?.actual_weight_kg || 0),
          0,
        )
      );
    }, 0);
    const allowedPayload = Number(truckRow.allowed_payload || 0);
    if (allowedPayload > 0 && totalOrderWeight > allowedPayload) {
      const err = new Error(
        `Tổng khối lượng thực tế (${totalOrderWeight} kg) vượt giới hạn ${allowedPayload} kg của xe ${truckRow.plate_number}. Hãy bỏ bớt đơn hoặc chọn xe khác.`,
      );
      err.statusCode = 400;
      err.code = "MSG34";
      throw err;
    }
  }

  if (driver_id !== undefined && driver_id !== null && (isNaN(Number(driver_id)) || Number(driver_id) <= 0)) {
    const err = new Error(`Mã tài xế không hợp lệ: ${driver_id}`);
    err.statusCode = 400;
    throw err;
  }
  let driverId = driver_id ? Number(driver_id) : null;
  const targetDriverName = driver_name || driver1_name;
  if (!driverId && targetDriverName) {
    driverId = await tripModel.findDriverByName(targetDriverName);
    if (!driverId) {
      const err = new Error(`Không tìm thấy tài xế ${targetDriverName}`);
      err.statusCode = 400;
      throw err;
    }
  }
  if (!driverId) {
    const err = new Error("Vui lòng chọn tài xế hợp lệ để phân bổ chuyến.");
    err.statusCode = 400;
    throw err;
  }

  const planningWarnings = [];

  // --- KIỂM TRA RÀNG BUỘC TÀI XẾ (BR-16, BR-32) ---
  if (driverId) {
    await validateSingleDriverEligibility({
      targetDriverId: driverId,
      label: "Tài xế 1",
      resolvedPlannedStart,
      parsedDuration: Number(planned_duration) > 0 ? Number(planned_duration) : 60,
      truckRow,
      warnings: planningWarnings,
    });
  }

  let secondaryDriverId = driver2_id ? Number(driver2_id) : null;
  if (!secondaryDriverId && driver2_name && String(driver2_name).trim()) {
    secondaryDriverId = await tripModel.findDriverByName(driver2_name);
    if (!secondaryDriverId) {
      const err = new Error(`Không tìm thấy tài xế phụ ${driver2_name}`);
      err.statusCode = 400;
      throw err;
    }
  }
  if (secondaryDriverId) {
    if (Number(secondaryDriverId) === Number(driverId)) {
      const err = new Error("Hãy chọn tài xế thứ hai khác tài xế thứ nhất.");
      err.statusCode = 400;
      err.code = "MSG36";
      throw err;
    }
    await validateSingleDriverEligibility({
      targetDriverId: secondaryDriverId,
      label: "Tài xế 2",
      resolvedPlannedStart,
      parsedDuration: Number(planned_duration) > 0 ? Number(planned_duration) : 60,
      truckRow,
      warnings: planningWarnings,
    });
  }

  const randomNum = Math.floor(1000 + Math.random() * 9000);
  const tripCode = `TRIP-${randomNum}`;

  const parsedDistance = parseFloat(planned_distance);
  const parsedDuration = parseInt(planned_duration, 10);
  if (isNaN(parsedDistance) || parsedDistance <= 0) {
    const err = new Error(
      "Vui lòng cung cấp quãng đường dự kiến hợp lệ (planned_distance > 0).",
    );
    err.statusCode = 400;
    throw err;
  }
  if (isNaN(parsedDuration) || parsedDuration <= 0) {
    const err = new Error(
      "Vui lòng cung cấp thời gian dự kiến hợp lệ (planned_duration > 0).",
    );
    err.statusCode = 400;
    throw err;
  }
  // BR-15 / MSG43: Chuyến vượt 8 giờ (480 phút) gợi ý mềm bố trí 2 tài xế (không chặn)
  if (parsedDuration > 480 && !secondaryDriverId) {
    planningWarnings.push({
      code: "MSG43",
      message: `Thời gian chạy dự kiến ${(parsedDuration / 60).toFixed(1)} giờ – đề xuất bố trí 2 tài xế.`,
    });
  }

  // Hàm phân giải ETA của từng điểm dừng theo dữ liệu Dispatcher duyệt
  const resolveStopPlannedArrival = (stopObj, idx, totalStops) => {
    const rawExplicit =
      stopObj.planned_arrival ||
      stopObj.eta_iso ||
      stopObj.plannedArrival ||
      stopObj.eta;
    if (rawExplicit) {
      const d = new Date(rawExplicit);
      if (!Number.isNaN(d.getTime())) return d;
    }
    const etaMins = stopObj.etaMinutes ?? stopObj.eta_minutes;
    if (etaMins !== undefined && etaMins !== null && !isNaN(Number(etaMins))) {
      return new Date(resolvedPlannedStart.getTime() + Number(etaMins) * 60000);
    }
    if (stopObj.liveEtaTime && /^\d{1,2}:\d{2}$/.test(String(stopObj.liveEtaTime).trim())) {
      const [hh, mm] = String(stopObj.liveEtaTime).trim().split(":").map(Number);
      const vnDateStr = new Date(resolvedPlannedStart.getTime() + 7 * 3600 * 1000)
        .toISOString()
        .split("T")[0];
      const combined = new Date(`${vnDateStr}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+07:00`);
      if (!Number.isNaN(combined.getTime())) return combined;
    }
    const ratio = totalStops > 0 ? (idx + 1) / totalStops : 1;
    return new Date(resolvedPlannedStart.getTime() + Math.round(ratio * parsedDuration) * 60000);
  };

  // Chuẩn bị danh sách điểm dừng thực tế (bỏ qua điểm 'START' bãi xe ảo)
  const rawStops = Array.isArray(stops)
    ? stops.filter(
        (s) => String(s.type || s.stop_type || "").toUpperCase() !== "START",
      )
    : [];

  const resolvedStopsData = [];

  // MSG31: với mỗi đơn, điểm giao phải nằm sau điểm lấy hàng (kiểm tra trước mọi thao tác ghi)
  assertDeliveryAfterPickup(rawStops, resolvedOrderId);

  if (rawStops.length > 0) {
    for (let i = 0; i < rawStops.length; i++) {
      const s = rawStops[i];
      const sType = String(s.type || s.stop_type || "").toUpperCase();
      let locId = s.location_id ? Number(s.location_id) : null;

      if (!locId) {
        if (sType === "PICKUP" && matchedOrder?.pickup_location_id) {
          locId = matchedOrder.pickup_location_id;
        } else if (
          (sType === "DROPOFF" || sType === "DROP-OFF") &&
          i === rawStops.length - 1 &&
          matchedOrder?.delivery_location_id
        ) {
          locId = matchedOrder.delivery_location_id;
        } else {
          const cleanStopAddr = String(s.address || s.name || "")
            .replace(/^(Lấy hàng|Điểm trả\s*\d*|Trả hàng)\s*:\s*/i, "")
            .trim();
          locId = await getOrCreateLocation({
            name: cleanStopAddr || "Điểm dừng vận chuyển",
            address: cleanStopAddr || "Hà Nội",
            customerId: matchedOrder?.customer_id || null,
            lat: s.coords?.lat,
            lng: s.coords?.lng,
          });
        }
      }

      const stopPlannedArrival = resolveStopPlannedArrival(s, i, rawStops.length);
      if (s.receiving_hours && /^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}$/.test(String(s.receiving_hours).trim())) {
        const [fromStr, toStr] = String(s.receiving_hours).split("-").map((p) => p.trim());
        const [fh, fm] = fromStr.split(":").map(Number);
        const [th, tm] = toStr.split(":").map(Number);
        const etaVn = new Date(stopPlannedArrival.getTime() + 7 * 3600 * 1000);
        const etaMin = etaVn.getUTCHours() * 60 + etaVn.getUTCMinutes();
        const fromMin = fh * 60 + fm;
        const toMin = th * 60 + tm;
        if (etaMin < fromMin || etaMin > toMin) {
          planningWarnings.push({
            code: "MSG54",
            message: `${s.name || s.address || "Điểm dừng"} nhận hàng khung giờ ${s.receiving_hours}, xe dự kiến đến lúc ${String(etaVn.getUTCHours()).padStart(2, "0")}:${String(etaVn.getUTCMinutes()).padStart(2, "0")}. Hãy kiểm tra lại.`,
          });
        }
      }

      resolvedStopsData.push({
        type:
          sType === "PICKUP"
            ? "Pickup"
            : sType === "REST"
              ? "Rest"
              : "Drop-off",
        location_id: locId || 1,
        order_id: s.order_id ? Number(s.order_id) : resolvedOrderId,
        planned_arrival: stopPlannedArrival,
        status: "Pending",
      });
    }
  } else {
    const totalOrd = matchedOrders.length;
    matchedOrders.forEach((ord, idx) => {
      const pickupFrac = (idx * 2 + 1) / (totalOrd * 2 + 1);
      const dropFrac = (idx * 2 + 2) / (totalOrd * 2 + 1);
      resolvedStopsData.push(
        {
          type: "Pickup",
          location_id: ord?.pickup_location_id || 1,
          order_id: ord.id,
          planned_arrival: new Date(resolvedPlannedStart.getTime() + Math.round(parsedDuration * pickupFrac) * 60000),
          status: "Pending",
        },
        {
          type: "Drop-off",
          location_id: ord?.delivery_location_id || 24,
          order_id: ord.id,
          planned_arrival: new Date(resolvedPlannedStart.getTime() + Math.round(parsedDuration * dropFrac) * 60000),
          status: "Pending",
        },
      );
    });
  }

  const cleanPlate =
    truckRow?.plate_number ||
    (truck_plate ? String(truck_plate).split(" ")[0].trim() : null);
  const cleanDriverName =
    targetDriverName
      ? String(targetDriverName).split("·")[0].trim()
      : null;

  const tripRecord = await tripModel.createTripWithRelations({
    tripData: {
      trip_code: tripCode,
      status: "Assigned",
      planned_start: resolvedPlannedStart,
      planned_distance: parsedDistance,
      planned_duration: parsedDuration,
      created_by: userId,
    },
    truckId,
    driverId,
    secondaryDriverId,
    stopsData: resolvedStopsData,
    orderId: resolvedOrderId,
    orderIds: matchedOrders.map((o) => o.id),
    waybillSnapshot: {
      order_code: matchedOrder?.order_code || order_code,
      customer: matchedOrder?.customers?.company_name || "Khách hàng",
      truck_plate: cleanPlate,
      driver_name: cleanDriverName,
      driver2_name: driver2_name || null,
      planned_distance: parsedDistance,
    },
  });

  // 7. Thông báo cho tài xế về chuyến xe mới (UC-14, UC-29, MSG17)
  let primaryDriverPhone = null;
  const targetDriverIds = [driverId, secondaryDriverId].filter(Boolean);
  if (targetDriverIds.length > 0 && allocation_type !== "VENDOR") {
    try {
      const driverModel = require("../models/driverModel");
      for (const dId of targetDriverIds) {
        const driverProf = await prisma.driver_profiles.findUnique({
          where: { id: BigInt(Number(dId)) },
          select: {
            user_account_id: true,
            users: { select: { phone: true } },
          },
        });
        if (Number(dId) === Number(driverId) && driverProf?.users?.phone) {
          primaryDriverPhone = driverProf.users.phone;
        }
        if (driverProf?.user_account_id) {
          await driverModel.createSystemNotification({
            userAccountId: Number(driverProf.user_account_id),
            targetType: "TRIP",
            targetId: tripRecord?.id,
            message: `Bạn được điều phối chuyến xe mới ${tripCode} (${cleanPlate || "Xe tải"}). Hãy kiểm tra lộ trình và sẵn sàng nhận chuyến!`,
          });
        }
      }
    } catch (notifErr) {
      console.warn("Trip assignment notification warning:", notifErr.message);
    }
  }

  // 8. Tự động gửi thông báo điều xe đến Group Zalo của Đội Ops Sân bay Nội Bài
  try {
    const zaloService = require("./zaloService");
    const matchedCargo = Array.isArray(matchedOrder?.order_cargos)
      ? matchedOrder.order_cargos[0]
      : matchedOrder?.order_cargos;
    const lastStopPlannedArrival =
      resolvedStopsData[resolvedStopsData.length - 1]?.planned_arrival ||
      new Date(resolvedPlannedStart.getTime() + (parsedDuration || 60) * 60000);
    const etaVnDate = new Date(new Date(lastStopPlannedArrival).getTime() + 7 * 3600 * 1000);
    const resolvedPlannedEta = Number.isNaN(etaVnDate.getTime())
      ? null
      : `${String(etaVnDate.getUTCHours()).padStart(2, "0")}:${String(etaVnDate.getUTCMinutes()).padStart(2, "0")}`;
    zaloService
      .sendOpsTripNotification({
        tripCode,
        orderCode: matchedOrder?.order_code || order_code,
        truckPlate: cleanPlate,
        driverName: cleanDriverName,
        driverPhone: primaryDriverPhone || "",
        pickupAddress:
          rawStops.find(
            (s) =>
              String(s.type || s.stop_type || "").toUpperCase() === "PICKUP",
          )?.address ||
          matchedOrder?.pickup_address ||
          "Kho ALS Sân Bay Quốc tế Nội Bài",
        deliveryAddress:
          rawStops.find(
            (s) =>
              String(s.type || s.stop_type || "").toUpperCase() === "DROPOFF",
          )?.address ||
          matchedOrder?.delivery_address ||
          "Điểm giao nhận",
        plannedEta: resolvedPlannedEta || "",
        weightKg: matchedCargo?.actual_weight_kg || 2150,
      })
      .catch((err) =>
        console.warn("[ZaloService] Non-blocking warn:", err.message),
      );
  } catch (zaloErr) {
    console.warn(
      "[ZaloService] Trip notification dispatch warn:",
      zaloErr.message,
    );
  }

  invalidateTripsCache();

  return {
    id: tripCode,
    trip_id: tripCode,
    raw_id: tripRecord.id,
    plate: cleanPlate,
    driver_name: cleanDriverName,
    status: "Assigned",
    warnings: planningWarnings,
    order_id: resolvedOrderId,
    order_code: matchedOrder?.order_code || order_code,
  };
};

const updateTripStatus = async (id, status, userId = 1) => {
  const normalized = String(status || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "_");

  const STATUS_MAP = {
    ASSIGNED: "Assigned",
    ACCEPTED: "Accepted",
    IN_TRANSIT: "In Progress",
    IN_PROGRESS: "In Progress",
    COMPLETED: "Completed",
    DELIVERED: "Completed",
    CANCELLED: "Cancelled",
  };

  const dbStatus = STATUS_MAP[normalized];
  if (!dbStatus) {
    const err = new Error(`Trạng thái chuyến xe không hợp lệ: "${status || ""}".`);
    err.statusCode = 400;
    throw err;
  }

  const updatedTrip = await tripModel.updateTripStatus(id, dbStatus, userId);
  if (!updatedTrip) {
    const err = new Error("Không tìm thấy chuyến xe cần cập nhật.");
    err.statusCode = 404;
    throw err;
  }
  invalidateTripsCache();
  return formatTrip(updatedTrip);
};

const getLeaveReassignments = async (options = {}) => {
  return await leaveModel.getReassignmentsNeededForDispatcher(options);
};

const reassignTripDriver = async (
  tripId,
  { newDriverId, dispatcherUserId, reason } = {},
) => {
  const res = await leaveModel.reassignDriverOnTrip({
    tripId,
    newDriverId,
    dispatcherUserId,
    reason,
  });
  invalidateTripsCache();
  return res;
};

const getPublicTripByCode = async (tripCode) => {
  if (!tripCode) return null;
  const trip = await tripModel.findTripByCode(tripCode);
  if (!trip) return null;
  return formatTrip(trip);
};

module.exports = {
  formatTrip,
  getAllTrips,
  invalidateTripsCache,
  createTrip,
  updateTripStatus,
  getLeaveReassignments,
  reassignTripDriver,
  getPublicTripByCode,
  assertDeliveryAfterPickup,
};
