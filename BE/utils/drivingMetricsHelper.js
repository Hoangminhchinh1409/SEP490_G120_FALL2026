const EARTH_RADIUS_KM = 6371;

const toRad = (deg) => (Number(deg) * Math.PI) / 180;

const calculateHaversineKm = (lat1, lon1, lat2, lon2) => {
  const a1 = Number(lat1);
  const o1 = Number(lon1);
  const a2 = Number(lat2);
  const o2 = Number(lon2);
  if (![a1, o1, a2, o2].every(Number.isFinite)) return 0;
  const dLat = toRad(a2 - a1);
  const dLon = toRad(o2 - o1);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const a =
    sinDLat * sinDLat +
    Math.cos(toRad(a1)) * Math.cos(toRad(a2)) * sinDLon * sinDLon;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
};

/**
 * Công thức A7: Tính thời gian lái xe liên tục từ chuỗi sự kiện trip_events.
 * Reset đồng hồ tích lũy về 0 mỗi khi khoảng nghỉ/dừng giữa các chặng >= 15 phút.
 * Giới hạn cảnh báo BR-34 / MSG44: >= 240 phút (4 giờ).
 */
const computeContinuousDrivingA7 = (events = [], now = new Date()) => {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();

  const sorted = [...(events || [])]
    .map((ev) => {
      const ts = new Date(ev.phone_time || ev.created_at || ev.recorded_time).getTime();
      return {
        type: String(ev.event_type || "").trim().toUpperCase(),
        stopId: ev.trip_stop_id ? Number(ev.trip_stop_id) : null,
        ts,
      };
    })
    .filter((ev) => Number.isFinite(ev.ts) && ev.ts <= safeNowMs)
    .sort((a, b) => a.ts - b.ts);

  if (sorted.length === 0) {
    return {
      continuousMinutes: 0,
      continuousHours: 0,
      exceededLimit: false,
      resetCount: 0,
    };
  }

  let continuousMs = 0;
  let drivingStartMs = null;
  let lastStoppedMs = null;
  let resetCount = 0;

  for (const ev of sorted) {
    if (ev.type === "LEFT" || ev.type === "DEPARTED" || ev.type === "DRIVING_STARTED") {
      if (lastStoppedMs !== null) {
        const restMs = ev.ts - lastStoppedMs;
        if (restMs >= 15 * 60 * 1000) {
          continuousMs = 0;
          resetCount += 1;
        }
        lastStoppedMs = null;
      }
      if (drivingStartMs === null) {
        drivingStartMs = ev.ts;
      }
    } else if (ev.type === "ARRIVED" || ev.type === "REST" || ev.type === "COMPLETED" || ev.type === "STOPPED") {
      if (drivingStartMs !== null) {
        continuousMs += Math.max(0, ev.ts - drivingStartMs);
        drivingStartMs = null;
      }
      if (lastStoppedMs === null) {
        lastStoppedMs = ev.ts;
      }
    } else if (ev.type === "ACCEPTED" && drivingStartMs === null && lastStoppedMs === null) {
      // Fallback nếu chuyến chưa có event LEFT chi tiết nhưng có Arrived sau này
      lastStoppedMs = ev.ts;
    }
  }

  if (drivingStartMs !== null) {
    continuousMs += Math.max(0, safeNowMs - drivingStartMs);
  } else if (lastStoppedMs !== null && safeNowMs - lastStoppedMs >= 15 * 60 * 1000) {
    continuousMs = 0;
  }

  const continuousMinutes = Math.max(0, Math.round(continuousMs / 60000));
  const continuousHours = Math.round((continuousMinutes / 60) * 10) / 10;

  return {
    continuousMinutes,
    continuousHours,
    exceededLimit: continuousMinutes >= 240,
    resetCount,
  };
};

/**
 * Công thức A8: Tính tổng quãng đường thực tế & quãng đường chạy rỗng từ trip_track_points và trip_stops.
 */
const computeTripDistancesA8 = (trackPoints = [], stops = []) => {
  const validPoints = [...(trackPoints || [])]
    .map((pt) => ({
      lat: Number(pt.latitude),
      lng: Number(pt.longitude),
      ts: new Date(pt.recorded_time || pt.created_at).getTime(),
    }))
    .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng) && Number.isFinite(pt.ts))
    .sort((a, b) => a.ts - b.ts);

  if (validPoints.length < 2) {
    return {
      actualDistanceKm: 0,
      emptyDistanceKm: 0,
      loadedDistanceKm: 0,
      emptyRunningPercent: 0,
    };
  }

  const sortedStops = [...(stops || [])].sort((a, b) => (a.sequence || 0) - (b.sequence || 0));
  const pickupStops = sortedStops.filter((s) => {
    const t = String(s.stop_type || s.type || "").trim().toUpperCase();
    return t === "PICKUP" || t === "LẤY HÀNG";
  });
  const deliveryStops = sortedStops.filter((s) => {
    const t = String(s.stop_type || s.type || "").trim().toUpperCase();
    return ["DROPOFF", "DROP-OFF", "DROP_OFF", "DELIVERY", "GIAO HÀNG", "RETURN", "RETURN_TO_WAREHOUSE"].includes(t);
  });

  const firstLoadedTs = pickupStops.length > 0 && pickupStops[0].actual_arrival
    ? new Date(pickupStops[0].actual_arrival).getTime()
    : null;
  const lastDeliveryStop = deliveryStops.length > 0 ? deliveryStops[deliveryStops.length - 1] : null;
  const lastUnloadedTs = lastDeliveryStop?.actual_arrival
    ? new Date(lastDeliveryStop.actual_arrival).getTime()
    : null;

  let totalKm = 0;
  let emptyKm = 0;

  for (let i = 1; i < validPoints.length; i += 1) {
    const prev = validPoints[i - 1];
    const curr = validPoints[i];
    const segKm = calculateHaversineKm(prev.lat, prev.lng, curr.lat, curr.lng);
    if (segKm <= 0) continue;
    totalKm += segKm;

    const midTs = (prev.ts + curr.ts) / 2;
    const beforePickup = Number.isFinite(firstLoadedTs) && midTs < firstLoadedTs;
    const afterDelivery = Number.isFinite(lastUnloadedTs) && midTs > lastUnloadedTs;
    if (beforePickup || afterDelivery) {
      emptyKm += segKm;
    }
  }

  const roundedTotal = Number(totalKm.toFixed(2));
  const roundedEmpty = Number(emptyKm.toFixed(2));
  const roundedLoaded = Number(Math.max(0, totalKm - emptyKm).toFixed(2));
  const emptyRunningPercent = roundedTotal > 0 ? Number(((roundedEmpty / roundedTotal) * 100).toFixed(1)) : 0;

  return {
    actualDistanceKm: roundedTotal,
    emptyDistanceKm: roundedEmpty,
    loadedDistanceKm: roundedLoaded,
    emptyRunningPercent,
  };
};

/**
 * Công thức A7-GPS: Tính thời gian lái xe liên tục & tổng thời gian lái từ chuỗi tọa độ trip_track_points.
 * - Khi khoảng nghỉ giữa 2 lần phát GPS >= 15 phút (hoặc từ lần phát cuối đến hiện tại >= 15 phút),
 *   đồng hồ lái liên tục reset về 0 theo quy định BR-34 / ATGT (4 giờ liên tục, nghỉ tối thiểu 15 phút).
 * - Cộng thêm thời gian trôi live (tối đa 5 phút) từ điểm GPS cuối nếu tài xế vẫn đang phát sóng.
 */
const computeContinuousDrivingFromGps = (trackPoints = [], now = new Date()) => {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const REST_RESET_MS = 15 * 60 * 1000;
  const LIVE_TAIL_CAP_MS = 5 * 60 * 1000;

  const sorted = [...(trackPoints || [])]
    .map((pt) => ({
      lat: Number(pt.latitude),
      lng: Number(pt.longitude),
      ts: new Date(pt.recorded_time || pt.created_at).getTime(),
    }))
    .filter(
      (pt) =>
        Number.isFinite(pt.lat) &&
        Number.isFinite(pt.lng) &&
        Number.isFinite(pt.ts) &&
        pt.ts <= safeNowMs + 60 * 1000
    )
    .sort((a, b) => a.ts - b.ts);

  if (sorted.length === 0) {
    return {
      continuousMinutes: 0,
      continuousHours: 0,
      totalMinutes: 0,
      totalHours: 0,
      exceededLimit: false,
      resetCount: 0,
      pointCount: 0,
    };
  }

  let continuousMs = 0;
  let totalMs = 0;
  let resetCount = 0;

  for (let i = 1; i < sorted.length; i += 1) {
    const dtMs = sorted[i].ts - sorted[i - 1].ts;
    if (dtMs <= 0) continue;
    if (dtMs >= REST_RESET_MS) {
      continuousMs = 0;
      resetCount += 1;
    } else {
      continuousMs += dtMs;
      totalMs += dtMs;
    }
  }

  const lastTs = sorted[sorted.length - 1].ts;
  const sinceLastMs = Math.max(0, safeNowMs - lastTs);
  if (sinceLastMs >= REST_RESET_MS) {
    continuousMs = 0;
  } else if (sinceLastMs > 0) {
    const tailMs = Math.min(sinceLastMs, LIVE_TAIL_CAP_MS);
    continuousMs += tailMs;
    totalMs += tailMs;
  }

  const continuousMinutes = Math.max(0, Math.round(continuousMs / 60000));
  const totalMinutes = Math.max(continuousMinutes, Math.round(totalMs / 60000));

  return {
    continuousMinutes,
    continuousHours: Math.round((continuousMinutes / 60) * 10) / 10,
    totalMinutes,
    totalHours: Math.round((totalMinutes / 60) * 10) / 10,
    exceededLimit: continuousMinutes >= 240,
    resetCount,
    pointCount: sorted.length,
  };
};

module.exports = {
  calculateHaversineKm,
  computeContinuousDrivingA7,
  computeContinuousDrivingFromGps,
  computeTripDistancesA8,
};
