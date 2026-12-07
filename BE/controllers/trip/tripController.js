const prisma = require('../../config/prisma');
const tripService = require('../../services/tripService');
const vrptwService = require('../../services/vrptwService');
const routingController = require('../routing/routingController');
const gpsSimulatorService = require('../../services/trip/gpsSimulatorService');
const { serializePrisma } = require('../../utils/prismaHelper');
const { verifyTripSignature } = require('../../utils/publicTripLink');
const cloudinaryService = require('../../services/cloudinaryService');

/**
 * Trip Controller — Nhóm chức năng Hoạch định Chuyến đi, Tính Lộ trình & Tua lại Hành trình
 *
 */

const isDispatcherUser = (user) =>
  Boolean(user?.id) &&
  (Number(user.role_id) === 3 || String(user.role || '').toUpperCase() === 'DISPATCHER');

const tripBelongsToDispatcher = (trip, dispatcherId) => {
  const dispIds = Array.isArray(trip?.dispatcher_ids) ? trip.dispatcher_ids.map(Number) : [];
  if (dispIds.length > 0) {
    return dispIds.includes(dispatcherId);
  }
  return Number(trip?.created_by) === dispatcherId;
};

// 1. Lấy danh sách chuyến xe (Dispatcher / Monitoring)
const getAllTrips = async (req, res) => {
  try {
    const isTrackingScope = String(req.query?.scope || '').trim().toLowerCase() === 'tracking';
    const formattedTrips = await tripService.getAllTrips();

    if (isTrackingScope) {
      // Màn hình Bản đồ Theo dõi Trực tuyến: hiển thị toàn bộ các chuyến xe đang hoạt động / đang phát GPS của đội xe
      // (ưu tiên xe đang phát GPS Live lên đầu), cộng với các chuyến thuộc phụ trách của Điều phối viên
      const dispatcherId = isDispatcherUser(req.user) ? Number(req.user.id) : null;
      const trackingTrips = (formattedTrips || [])
        .filter((t) => {
          const st = String(t?.status || '').toUpperCase();
          const isActiveTrip = !['COMPLETED', 'CANCELLED', 'CLOSED'].includes(st);
          if (isActiveTrip || t?.gps_live) return true;
          return dispatcherId ? tripBelongsToDispatcher(t, dispatcherId) : true;
        })
        .sort((a, b) => {
          const aActive = !['COMPLETED', 'CANCELLED', 'CLOSED'].includes(String(a?.status || '').toUpperCase()) ? 1 : 0;
          const bActive = !['COMPLETED', 'CANCELLED', 'CLOSED'].includes(String(b?.status || '').toUpperCase()) ? 1 : 0;
          if (bActive !== aActive) return bActive - aActive;
          const aLive = a?.gps_live ? 1 : 0;
          const bLive = b?.gps_live ? 1 : 0;
          if (bLive !== aLive) return bLive - aLive;
          const aGpsMs = a?.last_gps_at ? new Date(a.last_gps_at).getTime() : 0;
          const bGpsMs = b?.last_gps_at ? new Date(b.last_gps_at).getTime() : 0;
          if (bGpsMs !== aGpsMs) return bGpsMs - aGpsMs;
          return Number(b?.raw_id || 0) - Number(a?.raw_id || 0);
        });
      return res.json({ trips: trackingTrips });
    }

    if (isDispatcherUser(req.user)) {
      const dispatcherId = Number(req.user.id);
      const scopedTrips = (formattedTrips || []).filter((t) => tripBelongsToDispatcher(t, dispatcherId));
      return res.json({ trips: scopedTrips });
    }
    return res.json({ trips: formattedTrips });
  } catch (err) {
    console.error('getAllTrips error:', err);
    return res.status(500).json({ message: 'Lỗi tải danh sách chuyến xe', error: err.message });
  }
};

// 2. Tạo chuyến xe mới & Phân bổ xe / tài xế / nhà xe
const createTrip = async (req, res) => {
  try {
    const userId = req.user?.id || 1;
    const result = await tripService.createTrip(req.body, userId);
    return res.status(201).json({
      message: 'Lập chuyến và phân bổ xe thành công!',
      trip: result
    });
  } catch (err) {
    console.error('createTrip error:', err);
    const status = err.statusCode || 500;
    if (status >= 500) {
      return res.status(500).json({ message: 'Internal Server Error' });
    }
    return res.status(status).json({
      message: err.message || 'Lỗi lập chuyến và phân bổ xe',
      ...(err.code ? { code: err.code } : {})
    });
  }
};

// 3. Cập nhật trạng thái chuyến xe
const updateTripStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const userId = req.user?.id || 1;
    const updated = await tripService.updateTripStatus(id, status, userId);
    return res.json({ message: 'Cập nhật trạng thái chuyến thành công', trip: updated });
  } catch (err) {
    console.error('updateTripStatus error:', err);
    const status = err.statusCode || 500;
    if (status >= 500) {
      return res.status(500).json({ message: 'Internal Server Error' });
    }
    return res.status(status).json({ message: err.message || 'Lỗi cập nhật trạng thái chuyến' });
  }
};

// 4. Tính toán lộ trình đường bộ thực tế ngắn nhất & thời gian di chuyển (VietMap Routing v4 qua routingService)
const calculateRoadRoute = (req, res) => routingController.calculateRoadRoute(req, res);

// 5. Xem lại chuyến đi GPS & Timeline
const getTripReplay = async (req, res) => {
  try {
    const rawId = String(req.params.id || '').trim();
    const numericId = rawId.replace(/^TRIP-/i, '');

    const tripRow = await prisma.trips.findFirst({
      where: /^\d+$/.test(numericId)
        ? { OR: [{ id: BigInt(numericId) }, { trip_code: rawId }] }
        : { trip_code: rawId },
      select: {
        id: true,
        trip_code: true,
        planned_start: true,
        planned_distance: true,
        planned_duration: true,
        actual_distance: true,
        actual_duration: true,
        status: true,
        created_at: true
      }
    });

    if (!tripRow) {
      return res.status(404).json({ message: 'Không tìm thấy chuyến vận chuyển.' });
    }

    const trip = serializePrisma(tripRow);
    const bigTripId = tripRow.id;

    const [stopsRaw, pointsRaw, eventsRaw] = await Promise.all([
      prisma.trip_stops.findMany({
        where: { trip_id: bigTripId },
        select: {
          id: true,
          sequence: true,
          stop_type: true,
          location_id: true,
          planned_arrival: true,
          actual_arrival: true,
          distance_from_previous_stop: true,
          status: true,
          locations: { select: { id: true, name: true, address: true, latitude: true, longitude: true } }
        },
        orderBy: { sequence: 'asc' }
      }),
      prisma.trip_track_points.findMany({
        where: { trip_id: bigTripId },
        orderBy: { recorded_time: 'asc' }
      }),
      prisma.trip_events.findMany({
        where: { trip_id: bigTripId },
        select: {
          id: true,
          event_type: true,
          phone_time: true,
          received_time: true,
          latitude: true,
          longitude: true,
          payload: true
        },
        orderBy: { id: 'asc' }
      })
    ]);

    const stops = serializePrisma(stopsRaw || []).map((s) => ({
      ...s,
      location: s.locations || null
    }));
    const points = serializePrisma(pointsRaw || []);
    const events = serializePrisma(eventsRaw || []);

    // Nếu chuyến xe chưa có điểm GPS thực tế trong trip_track_points, tổng hợp quỹ đạo GPS từ các điểm dừng để phục vụ phát lại (UC-42)
    let gpsTrack = points || [];
    if (gpsTrack.length === 0 && Array.isArray(stops) && stops.length >= 2) {
      const startLoc = stops[0]?.location || { latitude: 21.2187, longitude: 105.8042 };
      const endLoc = stops[stops.length - 1]?.location || { latitude: 21.1215, longitude: 105.9754 };
      const startLat = Number(startLoc.latitude) || 21.2187;
      const startLng = Number(startLoc.longitude) || 105.8042;
      const endLat = Number(endLoc.latitude) || 21.1215;
      const endLng = Number(endLoc.longitude) || 105.9754;
      const baseTime = trip.planned_start ? new Date(trip.planned_start).getTime() : Date.now() - 3600000;

      const totalSteps = 12;
      gpsTrack = Array.from({ length: totalSteps + 1 }, (_, idx) => {
        const t = idx / totalSteps;
        return {
          id: idx + 1,
          trip_id: Number(trip.id),
          latitude: Number((startLat + (endLat - startLat) * t).toFixed(6)),
          longitude: Number((startLng + (endLng - startLng) * t).toFixed(6)),
          speed_kmh: idx === 0 || idx === totalSteps ? 0 : 48 + (idx % 3) * 5,
          recorded_time: new Date(baseTime + idx * 5 * 60000).toISOString(),
          is_simulated: true
        };
      });
    }

    return res.json({
      trip,
      stops: stops || [],
      gps_track: gpsTrack,
      events: events || []
    });
  } catch (error) {
    console.error('getTripReplay Error:', error);
    return res.status(500).json({ message: 'Lỗi khi tải dữ liệu tua lại chuyến', error: error.message });
  }
};

const getLeaveReassignments = async (req, res) => {
  try {
    const refresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    const result = await tripService.getLeaveReassignments({ refresh });
    if (isDispatcherUser(req.user) && Array.isArray(result?.reassignments)) {
      const dispatcherId = Number(req.user.id);
      const allTrips = await tripService.getAllTrips();
      const allowedIds = new Set();
      const allowedCodes = new Set();
      (allTrips || []).forEach((t) => {
        if (tripBelongsToDispatcher(t, dispatcherId)) {
          if (t.raw_id != null) allowedIds.add(Number(t.raw_id));
          if (t.id) allowedCodes.add(String(t.id));
        }
      });
      const scopedReassignments = result.reassignments.filter((item) => {
        const tid = Number(item.trip_id ?? item.raw_id);
        const tcode = String(item.trip_code || '');
        return (Number.isFinite(tid) && allowedIds.has(tid)) || (tcode && allowedCodes.has(tcode));
      });
      return res.json({ ...result, reassignments: scopedReassignments });
    }
    return res.json(result);
  } catch (err) {
    console.error('getLeaveReassignments error:', err);
    return res.status(500).json({ message: 'Lỗi tải danh sách chuyến xe cần đổi tài xế', error: err.message });
  }
};

const reassignTripDriver = async (req, res) => {
  try {
    const { id } = req.params;
    const { new_driver_id, reason } = req.body || {};
    const dispatcherUserId = req.user?.id || null;
    const result = await tripService.reassignTripDriver(id, {
      newDriverId: new_driver_id,
      dispatcherUserId,
      reason
    });
    return res.json({
      success: true,
      message: `Đã đổi tài xế chuyến ${result.trip_code} sang ${result.new_driver_name} thành công!`,
      reassignment: result
    });
  } catch (err) {
    console.error('reassignTripDriver error:', err);
    return res.status(err.statusCode || 400).json({ message: err.message || 'Lỗi khi điều phối lại tài xế' });
  }
};

// 6. ENGINE VRPTW: Tối ưu hóa thứ tự đa điểm dừng kết hợp giờ cấm tải Hà Nội & Time Windows
const optimizeMultiStopRoute = async (req, res) => {
  try {
    const { stops = [], startTime = '07:30', truckPayloadKg = 2500, avoidTruckBan = true } = req.body;
    if (!Array.isArray(stops) || stops.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Cần ít nhất 2 điểm dừng (Điểm lấy hàng và Điểm giao hàng) để tối ưu lộ trình VRPTW'
      });
    }

    const optimizationResult = vrptwService.solveVRPTW({
      stops,
      startTime,
      truckPayloadKg: Number(truckPayloadKg) || 2500,
      avoidTruckBan: avoidTruckBan !== false
    });

    return res.json({
      success: true,
      ...optimizationResult,
      data: optimizationResult
    });
  } catch (err) {
    console.error('optimizeMultiStopRoute error:', err);
    return res.status(500).json({ message: 'Lỗi khi giải bài toán tối ưu VRPTW', error: err.message });
  }
};

const getPublicTrip = async (req, res) => {
  try {
    const code = String(req.params.code || '').trim();
    const notFound = () => res.status(404).json({ message: 'Không tìm thấy thông tin chuyến xe hoặc đường link không hợp lệ' });
    // Chỉ mở bằng link có chữ ký (gửi Group Zalo Ops); không tra theo ID số để tránh dò dữ liệu
    if (!code || /^\d+$/.test(code) || !verifyTripSignature(code, req.query?.sig)) {
      return notFound();
    }
    const trip = await tripService.getPublicTripByCode(code);
    if (!trip) {
      return notFound();
    }
    return res.json({ trip });
  } catch (err) {
    console.error('getPublicTrip error:', err);
    return res.status(500).json({ message: 'Lỗi tải thông tin chuyến xe công khai' });
  }
};

const getPublicTripDocument = async (req, res) => {
  try {
    const code = String(req.params.code || '').trim();
    const docId = String(req.params.docId || '').trim();
    const notFound = () =>
      res.status(404).json({ message: 'Không tìm thấy chứng từ hoặc đường link không hợp lệ' });

    if (!code || /^\d+$/.test(code) || !docId || !verifyTripSignature(code, req.query?.sig)) {
      return notFound();
    }

    const trip = await tripService.getPublicTripByCode(code);
    if (!trip) {
      return notFound();
    }

    let targetDoc = null;
    for (const order of trip.orders_data || []) {
      const found = (order.documents || []).find((d) => String(d.id) === docId && d.file_link);
      if (found) {
        targetDoc = found;
        break;
      }
    }

    if (!targetDoc || !targetDoc.file_link) {
      return notFound();
    }

    const downloadUrl = cloudinaryService.getSignedDownloadUrlFromAssetUrl(targetDoc.file_link);
    const upstream = await fetch(downloadUrl);
    if (!upstream.ok) {
      return res.status(502).json({ message: 'Không thể tải tệp chứng từ từ máy chủ lưu trữ' });
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    const isPdfMagic = buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
    const isPdfName = String(targetDoc.file_name || '').toLowerCase().endsWith('.pdf');
    const isPdfType = String(targetDoc.file_type || '').toLowerCase() === 'pdf';
    const upstreamCt = upstream.headers.get('content-type') || 'application/octet-stream';
    const contentType = isPdfMagic || isPdfName || isPdfType ? 'application/pdf' : upstreamCt;

    const rawName = targetDoc.file_name || `${targetDoc.document_type || 'document'}${isPdfMagic ? '.pdf' : ''}`;
    const safeAsciiName = String(rawName).replace(/["\r\n]/g, '_');

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${safeAsciiName.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeAsciiName)}`
    );
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(buf);
  } catch (err) {
    console.error('getPublicTripDocument error:', err);
    return res.status(500).json({ message: 'Lỗi khi mở tệp chứng từ' });
  }
};

// 7. GPS ROUTE SIMULATOR (DEMO): Chạy / Dừng / Xem trạng thái mô phỏng xe di chuyển trên bản đồ
const startGpsSimulation = async (req, res) => {
  try {
    const { id } = req.params;
    const { speedMultiplier, speed_multiplier, polyline } = req.body || {};
    const result = await gpsSimulatorService.startSimulation(id, {
      speedMultiplier: speedMultiplier ?? speed_multiplier,
      polyline
    });
    return res.json({ success: true, ...result, simulation: result });
  } catch (err) {
    console.error('startGpsSimulation error:', err);
    return res.status(err.statusCode || 400).json({ message: err.message || 'Lỗi khi bắt đầu mô phỏng GPS' });
  }
};

const stopGpsSimulation = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await gpsSimulatorService.stopSimulation(id);
    return res.json({ success: true, ...result });
  } catch (err) {
    console.error('stopGpsSimulation error:', err);
    return res.status(err.statusCode || 400).json({ message: err.message || 'Lỗi khi dừng mô phỏng GPS' });
  }
};

const getGpsSimulationStatus = async (req, res) => {
  try {
    const simulations = gpsSimulatorService.getSimulationStatus();
    return res.json({ success: true, simulations });
  } catch (err) {
    console.error('getGpsSimulationStatus error:', err);
    return res.status(500).json({ message: err.message || 'Lỗi khi lấy trạng thái mô phỏng GPS' });
  }
};

module.exports = {
  getAllTrips,
  createTrip,
  updateTripStatus,
  calculateRoadRoute,
  getTripReplay,
  getLeaveReassignments,
  reassignTripDriver,
  optimizeMultiStopRoute,
  getPublicTrip,
  getPublicTripDocument,
  startGpsSimulation,
  stopGpsSimulation,
  getGpsSimulationStatus
};
