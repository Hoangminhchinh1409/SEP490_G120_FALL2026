import dayjs from "dayjs";

// Helper nhận diện điểm lấy hàng (Pickup) hay điểm giao hàng (Drop-off) chuẩn nghiệp vụ ALS
export const isPickupStop = (stop) => {
  if (!stop) return false;
  const raw = String(stop.stop_type || stop.type || "")
    .trim()
    .toUpperCase();
  if (raw === "PICKUP" || raw === "LẤY HÀNG" || raw === "LAY HANG") return true;
  if (
    raw === "DROPOFF" ||
    raw === "DROP-OFF" ||
    raw === "DROP_OFF" ||
    raw === "DELIVERY" ||
    raw === "GIAO HÀNG" ||
    raw === "GIAO HANG" ||
    raw === "REST" ||
    raw === "TRANSIT"
  ) {
    return false;
  }
  // Quy chuẩn nghiệp vụ vận tải ALS: Điểm dừng sequence 1 luôn là điểm lấy hàng (Pickup)
  return stop.sequence === 1;
};

export const isDropoffStop = (stop) => {
  if (!stop) return false;
  return !isPickupStop(stop);
};

// Chuẩn hóa nhãn trạng thái điểm dừng sang tiếng Việt
export const formatStopStatus = (status, stopType = "Pickup") => {
  switch (status) {
    case "Pending":
      return "Chờ xử lý";
    case "Arrived":
      return "Đã đến nơi";
    case "Loading Started":
      return stopType === "Pickup" ? "Đang bốc hàng" : "Đang dỡ hàng";
    case "Loading Done":
      return stopType === "Pickup" ? "Đã bốc xong" : "Đã dỡ xong";
    case "Done":
      return "Hoàn thành";
    case "Skipped":
      return "Bỏ qua";
    case "Cancelled":
      return "Đã hủy";
    default:
      return status || "Chờ xử lý";
  }
};

// Chuẩn hóa nhãn trạng thái chuyến xe sang tiếng Việt
export const formatTripStatus = (status) => {
  switch (status) {
    case "Assigned":
      return "Sắp tới";
    case "Accepted":
      return "Đã nhận";
    case "In Progress":
      return "Đang chạy";
    case "Completed":
      return "Hoàn thành";
    case "Cancelled":
      return "Đã hủy";
    default:
      return status || "Không xác định";
  }
};

export const formatTripDateTime = (dateStr) => {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
};

export const formatDuration = (minutes) => {
  if (!minutes && minutes !== 0) return null;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h > 0 && m > 0) return `${h}h ${m}p`;
  if (h > 0) return `${h}h`;
  return `${m}p`;
};

export const TRIP_UNLOCK_BEFORE_HOURS = 4;

export const getTripExecutionLockReason = (trip, allTrips = [], nowMs = Date.now()) => {
  if (!trip) return { locked: false };
  const normStatus = String(trip.status || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "_");

  if (normStatus === "IN_PROGRESS" || normStatus === "COMPLETED" || normStatus === "CANCELLED") {
    return { locked: false };
  }

  const activeOther = (allTrips || []).find((other) => {
    if (!other || other.id === trip.id) return false;
    const otherStatus = String(other.status || "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "_");
    return otherStatus === "IN_PROGRESS";
  });

  if (activeOther) {
    const otherCode = activeOther.trip_code || `#${activeOther.id}`;
    return {
      locked: true,
      reasonType: "PARALLEL_TRIP",
      blockingTripId: activeOther.id,
      blockingTripCode: otherCode,
      message: `Bạn đang có chuyến ${otherCode} đang chạy dở. Vui lòng hoàn tất chuyến hiện tại trước khi bắt đầu chuyến khác.`,
    };
  }

  if (trip.planned_start) {
    const unlockAtMs =
      new Date(trip.planned_start).getTime() - TRIP_UNLOCK_BEFORE_HOURS * 3600 * 1000;
    if (Number.isFinite(unlockAtMs) && nowMs < unlockAtMs) {
      const unlockAtText = formatTripDateTime(new Date(unlockAtMs).toISOString());
      const plannedStartText = formatTripDateTime(trip.planned_start);
      const totalMins = Math.max(1, Math.ceil((unlockAtMs - nowMs) / 60000));
      const days = Math.floor(totalMins / 1440);
      const hours = Math.floor((totalMins % 1440) / 60);
      const mins = totalMins % 60;
      const countdownText =
        days > 0
          ? `Còn ${days} ngày ${hours} giờ`
          : hours > 0
            ? `Còn ${hours} giờ ${mins} phút`
            : `Còn ${mins} phút`;
      return {
        locked: true,
        reasonType: "TOO_EARLY",
        unlockAtMs,
        unlockAtText,
        plannedStartText,
        countdownText,
        message: `Chuyến xe dự kiến khởi hành lúc ${plannedStartText}. Thao tác sẽ tự động mở trước ${TRIP_UNLOCK_BEFORE_HOURS} tiếng (từ ${unlockAtText}).`,
      };
    }
  }

  return { locked: false };
};

// Helper lấy tọa độ GPS
export const getCurrentGps = () => {
  return new Promise((resolve) => {
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            phoneLat: pos.coords.latitude,
            phoneLng: pos.coords.longitude,
          }),
        () => resolve({ phoneLat: null, phoneLng: null }),
        { timeout: 5000, enableHighAccuracy: true },
      );
    } else {
      resolve({ phoneLat: null, phoneLng: null });
    }
  });
};

export const getMondayOfWeek = (d = dayjs()) => {
  const day = d.day();
  const diff = day === 0 ? -6 : 1 - day;
  return d.startOf("day").add(diff, "day");
};

export const createClientActionId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : undefined;

export const getActiveDisplayedTrip = (tripData, selectedTripId) => {
  const list =
    tripData?.upcomingTrips || (tripData?.trip ? [tripData.trip] : []);
  return (
    (selectedTripId ? list.find((t) => t.id === selectedTripId) : null) ||
    tripData?.trip ||
    null
  );
};

export const applyTripStatePatch = (
  prev,
  targetTripId,
  tripUpdater,
  stopUpdater,
) => {
  if (!prev) return prev;
  const nextUpcoming = (prev.upcomingTrips || []).map((t) =>
    t.id === targetTripId ? tripUpdater(t) : t,
  );
  const nextMainTrip =
    prev.trip && prev.trip.id === targetTripId
      ? tripUpdater(prev.trip)
      : prev.trip;
  const nextStop =
    typeof stopUpdater === "function"
      ? stopUpdater(prev, nextMainTrip)
      : stopUpdater !== undefined
        ? stopUpdater
        : prev.currentStop;
  return {
    ...prev,
    hasActiveTrip: true,
    trip: nextMainTrip,
    upcomingTrips: nextUpcoming,
    currentStop: nextStop,
  };
};
