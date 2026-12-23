const byTripId = new Map();
const byTruckId = new Map();

const LIVE_GPS_FRESH_MS = 90 * 1000;

function recordLiveGps({
  tripId = null,
  truckId = null,
  latitude,
  longitude,
  speedMs = null,
  speedKmh = null,
  heading = null,
  accuracy = null,
  timestamp = null,
}) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  let resolvedSpeedKmh = null;
  if (speedKmh !== null && speedKmh !== undefined && Number.isFinite(Number(speedKmh))) {
    resolvedSpeedKmh = Math.max(0, Number(Number(speedKmh).toFixed(1)));
  } else if (speedMs !== null && speedMs !== undefined && Number.isFinite(Number(speedMs))) {
    resolvedSpeedKmh = Math.max(0, Number((Number(speedMs) * 3.6).toFixed(1)));
  }

  const tsDate = timestamp ? new Date(timestamp) : new Date();
  const isoTs = Number.isNaN(tsDate.getTime()) ? new Date().toISOString() : tsDate.toISOString();

  const entry = {
    lat,
    lng,
    speed_kmh: resolvedSpeedKmh,
    heading: heading !== null && heading !== undefined && Number.isFinite(Number(heading)) ? Number(heading) : null,
    accuracy: accuracy !== null && accuracy !== undefined && Number.isFinite(Number(accuracy)) ? Number(accuracy) : null,
    timestamp: isoTs,
    received_at_ms: Date.now(),
  };

  if (tripId !== null && tripId !== undefined) {
    byTripId.set(Number(tripId), entry);
  }
  if (truckId !== null && truckId !== undefined) {
    byTruckId.set(Number(truckId), entry);
  }
  return entry;
}

function getLiveGps({ tripId = null, truckId = null } = {}) {
  const fromTrip = tripId !== null && tripId !== undefined ? byTripId.get(Number(tripId)) : null;
  if (fromTrip) return fromTrip;
  const fromTruck = truckId !== null && truckId !== undefined ? byTruckId.get(Number(truckId)) : null;
  return fromTruck || null;
}

function isGpsTimestampLive(ts) {
  if (!ts) return false;
  const ms = new Date(ts).getTime();
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms <= LIVE_GPS_FRESH_MS;
}

module.exports = {
  recordLiveGps,
  getLiveGps,
  isGpsTimestampLive,
  LIVE_GPS_FRESH_MS,
};
