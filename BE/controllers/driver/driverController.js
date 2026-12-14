const driverService = require("../../services/driverService");
const driverTripModel = require("../../models/driver/driverTripModel");

// ==========================================
// 1. PROFILE & TRIPS
// ==========================================

const getMyProfile = async (req, res) => {
  try {
    const profile = await driverService.getMyProfile(req.user.id);
    return res.json({ profile });
  } catch (error) {
    console.error("getMyProfile error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const getActiveTrip = async (req, res) => {
  try {
    const result = await driverService.getActiveTrip(req.user.id);
    return res.json(result);
  } catch (error) {
    console.error("getActiveTrip error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const getTripHistory = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const result = await driverService.getTripHistory(req.user.id, { page, limit });
    return res.json(result);
  } catch (error) {
    console.error("getTripHistory error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const getTripDetail = async (req, res) => {
  try {
    const tripId = parseInt(req.params.id);
    const trip = await driverService.getTripDetail(req.user.id, tripId);
    return res.json({ trip });
  } catch (error) {
    console.error("getTripDetail error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// ==========================================
// 2. WORKFLOW ACTIONS
// ==========================================

const acceptTrip = async (req, res) => {
  try {
    const tripId = parseInt(req.params.id);
    const { clientActionId, phoneTime } = req.body;
    const result = await driverService.acceptTrip(req.user.id, tripId, { clientActionId, phoneTime });
    return res.json(result);
  } catch (error) {
    console.error("acceptTrip error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const arriveStop = async (req, res) => {
  try {
    const tripId = parseInt(req.params.id);
    const stopId = parseInt(req.params.stopId);
    const { phoneLat, phoneLng, phoneTime, clientActionId } = req.body;
    const result = await driverService.arriveAtStop(req.user.id, tripId, stopId, {
      phoneLat,
      phoneLng,
      phoneTime,
      clientActionId
    });
    return res.json(result);
  } catch (error) {
    console.error("arriveStop error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const recordPickup = async (req, res) => {
  try {
    const tripId = parseInt(req.params.id);
    const stopId = parseInt(req.params.stopId);
    const result = await driverService.recordPickup(req.user.id, tripId, stopId, req.body);
    return res.json(result);
  } catch (error) {
    console.error("recordPickup error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const recordDelivery = async (req, res) => {
  try {
    const tripId = parseInt(req.params.id);
    const stopId = parseInt(req.params.stopId);
    const result = await driverService.recordDelivery(req.user.id, tripId, stopId, req.body);
    return res.json(result);
  } catch (error) {
    console.error("recordDelivery error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const recordStopEvent = async (req, res) => {
  try {
    const tripId = parseInt(req.params.id);
    const stopId = parseInt(req.params.stopId);
    const result = await driverService.recordStopEvent(req.user.id, tripId, stopId, req.body);
    return res.json(result);
  } catch (error) {
    console.error("recordStopEvent error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const reportCustomerRefusal = async (req, res) => {
  try {
    const tripId = parseInt(req.params.id);
    const stopId = parseInt(req.params.stopId);
    const result = await driverService.reportCustomerRefusal(req.user.id, tripId, stopId, req.body);
    return res.json(result);
  } catch (error) {
    console.error("reportCustomerRefusal error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const reportCustomsHold = async (req, res) => {
  try {
    const tripId = parseInt(req.params.id);
    const stopId = parseInt(req.params.stopId);
    const result = await driverService.reportCustomsHold(req.user.id, tripId, stopId, req.body);
    return res.json(result);
  } catch (error) {
    console.error("reportCustomsHold error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const proposeExtraFee = async (req, res) => {
  try {
    const tripId = parseInt(req.params.id);
    const result = await driverService.proposeExtraFee(req.user.id, tripId, req.body);
    return res.status(201).json(result);
  } catch (error) {
    console.error("proposeExtraFee error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// ==========================================
// 3. SHIFTS MANAGEMENT
// ==========================================

const getMyShifts = async (req, res) => {
  try {
    const { from, to } = req.query;
    const shifts = await driverService.getMyShifts(req.user.id, { from, to });
    return res.json({ shifts });
  } catch (error) {
    console.error("getMyShifts error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const registerShift = async (req, res) => {
  try {
    const result = await driverService.registerShift(req.user.id, req.body);
    return res.status(201).json(result);
  } catch (error) {
    console.error("registerShift error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const cancelShift = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await driverService.cancelShift(req.user.id, id);
    return res.json(result);
  } catch (error) {
    console.error("cancelShift error:", error);
    return res.status(error.statusCode || 400).json({ message: error.message });
  }
};

// ==========================================
// 4. NOTIFICATIONS
// ==========================================

const getDriverNotifications = async (req, res) => {
  try {
    const notifications = await driverService.getDriverNotifications(req.user.id);
    return res.json({ notifications });
  } catch (error) {
    console.error("getDriverNotifications error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const markNotificationRead = async (req, res) => {
  try {
    const result = await driverService.markNotificationRead(req.user.id, req.params.id);
    return res.json({ success: true, notification: result });
  } catch (error) {
    console.error("markNotificationRead error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const markAllNotificationsRead = async (req, res) => {
  try {
    const result = await driverService.markAllNotificationsRead(req.user.id);
    return res.json({ success: true, count: result?.length || 0 });
  } catch (error) {
    console.error("markAllNotificationsRead error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

// ==========================================
// 5. INCIDENTS & OFFLINE SYNC
// ==========================================

const reportIncident = async (req, res) => {
  try {
    const result = await driverService.reportIncident(req.user.id, req.body);
    return res.status(201).json(result);
  } catch (error) {
    console.error("reportIncident error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const syncOffline = async (req, res) => {
  try {
    const { actions } = req.body;
    const result = await driverService.syncOfflineActions(req.user.id, actions);
    return res.json(result);
  } catch (error) {
    console.error("syncOffline error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};


const getSyncLogDetail = async (req, res) => {
  try {
    const logId = req.params.id;
    const log = await driverService.getSyncLogDetail(req.user.id, logId);
    return res.json({ success: true, log });
  } catch (error) {
    console.error("getSyncLogDetail error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const getMyLeaveRequests = async (req, res) => {
  try {
    const result = await driverService.getMyLeaveRequests(req.user.id);
    return res.json(result);
  } catch (error) {
    console.error("getMyLeaveRequests error:", error);
    return res.status(error.statusCode || 500).json({ message: error.message });
  }
};

const submitLeaveRequest = async (req, res) => {
  try {
    const result = await driverService.submitSuddenLeaveRequest(req.user.id, req.body);
    return res.status(201).json(result);
  } catch (error) {
    console.error("submitLeaveRequest error:", error);
    return res.status(error.statusCode || 400).json({ message: error.message });
  }
};

const prisma = require("../../config/prisma");
const liveGpsStore = require("../../services/trip/liveGpsStore");

const GPS_MAX_ACCURACY_METERS = 200;
const GPS_MAX_IMPLIED_SPEED_KMH = 180;

const haversineMeters = (lat1, lng1, lat2, lng2) => {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const isValidGpsCoord = (rawLat, rawLng) => {
  if (
    rawLat === null ||
    rawLat === undefined ||
    rawLat === "" ||
    typeof rawLat === "boolean" ||
    rawLng === null ||
    rawLng === undefined ||
    rawLng === "" ||
    typeof rawLng === "boolean"
  ) {
    return false;
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return false;
  }
  // Từ chối tọa độ mặc định (0, 0) - Null Island
  if (lat === 0 && lng === 0) {
    return false;
  }
  return true;
};

const resolveDriverActiveTripForGps = async (userId, rawTripId) => {
  const includeTruck = {
    trip_trucks: {
      where: { released_time: null },
      include: {
        trucks: {
          select: { id: true, plate_number: true, last_located_at: true },
        },
      },
      take: 1,
    },
  };

  const driverRow = userId
    ? await prisma.driver_profiles.findUnique({
        where: { user_account_id: BigInt(Number(userId)) },
        select: { id: true },
      })
    : null;

  let trip = null;
  if (rawTripId !== null && rawTripId !== undefined && String(rawTripId).trim() !== "") {
    if (!/^\d+$/.test(String(rawTripId).trim())) {
      const err = new Error("Mã chuyến xe (trip_id) không hợp lệ.");
      err.statusCode = 400;
      throw err;
    }
    const targetTripId = BigInt(String(rawTripId).trim());
    // ValDeviceGPS: Bắt buộc kiểm tra chuyến thuộc tài xế đang đăng nhập, không cho ghi GPS vào chuyến người khác
    if (!driverRow) {
      const err = new Error("Không tìm thấy hồ sơ tài xế hợp lệ.");
      err.statusCode = 403;
      throw err;
    }
    trip = await prisma.trips.findFirst({
      where: {
        id: targetTripId,
        trip_drivers: {
          some: {
            driver_id: driverRow.id,
            released_time: null,
          },
        },
      },
      include: includeTruck,
    });
    if (!trip) {
      const err = new Error("Bạn không có quyền cập nhật GPS cho chuyến xe này.");
      err.statusCode = 403;
      throw err;
    }
    return trip;
  }

  if (driverRow) {
    const candidateTrips = await prisma.trips.findMany({
      where: {
        trip_drivers: {
          some: {
            driver_id: driverRow.id,
            released_time: null,
          },
        },
        status: { notIn: ["Completed", "Cancelled", "CLOSED"] },
      },
      orderBy: { updated_at: "desc" },
      include: includeTruck,
    });
    trip =
      candidateTrips.find((t) =>
        ["IN_PROGRESS", "IN_TRANSIT", "LOADING_STARTED", "LOADING_DONE"].includes(
          String(t.status || "")
            .trim()
            .toUpperCase()
            .replace(/\s+/g, "_"),
        ),
      ) ||
      candidateTrips[0] ||
      null;
  }
  return trip;
};

const updateDeviceGps = async (req, res) => {
  try {
    const {
      latitude,
      longitude,
      accuracy = null,
      altitude = null,
      heading = null,
      speed = null,
      timestamp = null,
      trip_id = null,
    } = req.body || {};

    if (!isValidGpsCoord(latitude, longitude)) {
      return res.status(400).json({
        message: "Tọa độ GPS không hợp lệ (latitude/longitude).",
      });
    }
    const lat = Number(latitude);
    const lng = Number(longitude);

    const serverNow = new Date();
    const recordedTime = timestamp ? new Date(timestamp) : serverNow;
    const validTime = Number.isNaN(recordedTime.getTime())
      ? serverNow
      : recordedTime;
    // Dùng thời điểm máy chủ nhận gói live để không bị rớt cập nhật nếu đồng hồ điện thoại/laptop chậm hơn server vài giây
    const effectiveLocatedAt =
      validTime.getTime() > serverNow.getTime() + 5000 ? serverNow : serverNow;

    const trip = await resolveDriverActiveTripForGps(req.user?.id, trip_id);
    const tripId = trip?.id ? Number(trip.id) : null;
    const tripCode = trip?.trip_code || null;
    const truckObj = trip?.trip_trucks?.[0]?.trucks || null;
    const truckId = trip?.trip_trucks?.[0]?.truck_id
      ? Number(trip.trip_trucks[0].truck_id)
      : null;
    const truckPlate = truckObj?.plate_number || null;

    liveGpsStore.recordLiveGps({
      tripId,
      truckId,
      latitude: lat,
      longitude: lng,
      speedMs: speed,
      heading,
      accuracy,
      timestamp: effectiveLocatedAt.toISOString(),
    });

    // 2. Lưu điểm GPS thực vào trip_track_points và cập nhật vị trí xe trucks
    const dbOps = [];
    if (tripId) {
      dbOps.push(
        prisma.trip_track_points.create({
          data: {
            trip_id: BigInt(tripId),
            latitude: lat,
            longitude: lng,
            recorded_time: effectiveLocatedAt,
          },
        }),
      );
    }
    if (truckId) {
      dbOps.push(
        prisma.trucks.update({
          where: { id: BigInt(truckId) },
          data: {
            last_lat: lat,
            last_lng: lng,
            last_located_at: effectiveLocatedAt,
            updated_at: serverNow,
          },
        }),
      );
    }
    if (dbOps.length > 0) {
      await Promise.all(dbOps);
    }

    // 3. Tính lại số giờ lái tức thời từ GPS để trả về cho Driver PWA & cập nhật trips.actual_duration
    let drivingHours = null;
    try {
      const driverProfile = req.user?.id
        ? await driverTripModel.getDriverProfileByUserId(req.user.id)
        : null;
      if (driverProfile?.id) {
        drivingHours = await driverTripModel.getDriverDrivingTimeStats(driverProfile.id);
        if (tripId && drivingHours?.continuous_minutes_driven > 0) {
          await prisma.trips
            .update({
              where: { id: BigInt(tripId) },
              data: {
                actual_duration: Math.max(
                  Number(trip?.actual_duration || 0),
                  drivingHours.continuous_minutes_driven
                ),
                updated_at: serverNow,
              },
            })
            .catch(() => {});
        }
      }
    } catch (dhErr) {
      console.warn("updateDeviceGps drivingHours calc warning:", dhErr.message);
    }

    return res.json({
      success: true,
      synced_to_map: Boolean(truckId || tripId),
      trip_id: tripId,
      trip_code: tripCode,
      truck_id: truckId,
      truck_plate: truckPlate,
      drivingHours,
      gps: {
        latitude: lat,
        longitude: lng,
        accuracy: accuracy !== null ? Number(accuracy) : null,
        altitude: altitude !== null ? Number(altitude) : null,
        heading: heading !== null ? Number(heading) : null,
        speed: speed !== null ? Number(speed) : null,
        timestamp: validTime.toISOString(),
      },
    });
  } catch (error) {
    console.error("updateDeviceGps error:", error);
    return res
      .status(error.statusCode || 500)
      .json({ message: error.message || "Lỗi cập nhật GPS thiết bị" });
  }
};

// 5c. Đồng bộ hàng loạt tọa độ GPS ngoại tuyến (sau khi xe đi qua hầm/vùng mất sóng có lại mạng)
const updateDeviceGpsBatch = async (req, res) => {
  try {
    const { trip_id = null, points = [] } = req.body || {};
    if (!Array.isArray(points) || points.length === 0) {
      return res.json({ success: true, synced_count: 0, skipped_count: 0 });
    }

    const capped = points.slice(0, 250);
    const parsed = [];
    for (const raw of capped) {
      if (!isValidGpsCoord(raw?.latitude, raw?.longitude)) {
        continue;
      }
      const lat = Number(raw?.latitude);
      const lng = Number(raw?.longitude);
      const acc = raw?.accuracy !== null && raw?.accuracy !== undefined ? Number(raw.accuracy) : null;
      // Lọc điểm nhiễu GPS nặng khi vừa thoát hầm
      if (acc !== null && Number.isFinite(acc) && acc > GPS_MAX_ACCURACY_METERS) {
        continue;
      }
      const ts = raw?.timestamp ? new Date(raw.timestamp) : new Date();
      const validTime = Number.isNaN(ts.getTime()) ? new Date() : ts;
      parsed.push({
        latitude: lat,
        longitude: lng,
        recorded_time: validTime,
      });
    }

    parsed.sort((a, b) => a.recorded_time.getTime() - b.recorded_time.getTime());

    // Lọc GPS jump (tốc độ suy luận > 180 km/h trên khoảng nhảy > 1 km) & trùng timestamp
    const cleanPoints = [];
    for (const pt of parsed) {
      const prev = cleanPoints[cleanPoints.length - 1];
      if (prev) {
        const dtSec = (pt.recorded_time.getTime() - prev.recorded_time.getTime()) / 1000;
        if (dtSec <= 0) continue;
        const distM = haversineMeters(prev.latitude, prev.longitude, pt.latitude, pt.longitude);
        const speedKmh = (distM / 1000) / (dtSec / 3600);
        if (distM > 1000 && speedKmh > GPS_MAX_IMPLIED_SPEED_KMH) {
          continue;
        }
      }
      cleanPoints.push(pt);
    }

    if (cleanPoints.length === 0) {
      return res.json({
        success: true,
        synced_count: 0,
        skipped_count: capped.length,
        message: "Các điểm GPS ngoại tuyến bị nhiễu và đã được lọc bỏ.",
      });
    }

    const trip = await resolveDriverActiveTripForGps(req.user?.id, trip_id);
    const tripId = trip?.id ? Number(trip.id) : null;
    const tripCode = trip?.trip_code || null;
    const truckObj = trip?.trip_trucks?.[0]?.trucks || null;
    const truckId = trip?.trip_trucks?.[0]?.truck_id
      ? Number(trip.trip_trucks[0].truck_id)
      : null;
    const truckPlate = truckObj?.plate_number || null;

    const latestPoint = cleanPoints[cleanPoints.length - 1];
    liveGpsStore.recordLiveGps({
      tripId,
      truckId,
      latitude: latestPoint.latitude,
      longitude: latestPoint.longitude,
      timestamp: latestPoint.recorded_time.toISOString(),
    });
    const dbOps = [];
    if (tripId) {
      dbOps.push(
        prisma.trip_track_points.createMany({
          data: cleanPoints.map((pt) => ({
            trip_id: BigInt(tripId),
            latitude: pt.latitude,
            longitude: pt.longitude,
            recorded_time: pt.recorded_time,
          })),
        }),
      );
    }
    const existingLocatedAt = truckObj?.last_located_at
      ? new Date(truckObj.last_located_at).getTime()
      : 0;
    if (truckId && latestPoint.recorded_time.getTime() >= existingLocatedAt) {
      dbOps.push(
        prisma.trucks.update({
          where: { id: BigInt(truckId) },
          data: {
            last_lat: latestPoint.latitude,
            last_lng: latestPoint.longitude,
            last_located_at: latestPoint.recorded_time,
            updated_at: new Date(),
          },
        }),
      );
    }
    if (dbOps.length > 0) {
      await Promise.all(dbOps);
    }

    let drivingHours = null;
    try {
      const driverProfile = req.user?.id
        ? await driverTripModel.getDriverProfileByUserId(req.user.id)
        : null;
      if (driverProfile?.id) {
        drivingHours = await driverTripModel.getDriverDrivingTimeStats(driverProfile.id);
        if (tripId && drivingHours?.continuous_minutes_driven > 0) {
          await prisma.trips
            .update({
              where: { id: BigInt(tripId) },
              data: {
                actual_duration: Math.max(
                  Number(trip?.actual_duration || 0),
                  drivingHours.continuous_minutes_driven
                ),
                updated_at: new Date(),
              },
            })
            .catch(() => {});
        }
      }
    } catch (dhErr) {
      console.warn("updateDeviceGpsBatch drivingHours calc warning:", dhErr.message);
    }

    return res.json({
      success: true,
      synced_to_map: Boolean(truckId || tripId),
      synced_count: cleanPoints.length,
      skipped_count: capped.length - cleanPoints.length,
      trip_id: tripId,
      trip_code: tripCode,
      truck_id: truckId,
      truck_plate: truckPlate,
      drivingHours,
      latest_gps: {
        latitude: latestPoint.latitude,
        longitude: latestPoint.longitude,
        timestamp: latestPoint.recorded_time.toISOString(),
      },
    });
  } catch (error) {
    console.error("updateDeviceGpsBatch error:", error);
    return res
      .status(error.statusCode || 500)
      .json({ message: error.message || "Lỗi đồng bộ GPS ngoại tuyến" });
  }
};

module.exports = {
  getMyProfile,
  getActiveTrip,
  getTripHistory,
  getTripDetail,
  acceptTrip,
  arriveStop,
  recordStopEvent,
  recordPickup,
  recordDelivery,
  reportCustomerRefusal,
  reportCustomsHold,
  proposeExtraFee,
  getMyShifts,
  registerShift,
  cancelShift,
  getMyLeaveRequests,
  submitLeaveRequest,
  getDriverNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  reportIncident,
  syncOffline,
  getSyncLogDetail,
  updateDeviceGps,
  updateDeviceGpsBatch,
};

