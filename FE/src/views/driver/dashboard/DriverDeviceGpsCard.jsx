"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { Navigation, Radio, LocateFixed, CheckCircle2, AlertCircle, WifiOff, RefreshCw } from "lucide-react";
import { driverApi } from "../../../api/driverApi";
import {
  saveLastKnownGps,
  getLastKnownGps,
  enqueueOfflineGpsPoint,
  getOfflineGpsBuffer,
  clearOfflineGpsBuffer,
} from "../../../utils/offlineQueue";

const LIVE_SEND_INTERVAL_MS = 4000;

export default function DriverDeviceGpsCard({ trip, message, onGpsSynced }) {
  const [gpsData, setGpsData] = useState(() => getLastKnownGps());
  const [syncInfo, setSyncInfo] = useState(null);
  const [statusText, setStatusText] = useState("Đang tự động kết nối GPS thiết bị...");
  const [errorText, setErrorText] = useState("");
  const [fetching, setFetching] = useState(false);
  const [isLiveTracking, setIsLiveTracking] = useState(false);
  const [isNetworkOffline, setIsNetworkOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const [bufferedCount, setBufferedCount] = useState(0);
  const [syncingBuffer, setSyncingBuffer] = useState(false);

  const watchIdRef = useRef(null);
  const lastSentAtRef = useRef(0);
  const userPausedRef = useRef(false);
  const syncingBufferRef = useRef(false);
  const tripId = trip?.id || null;

  const formatPositionPayload = (position) => ({
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy,
    altitude: position.coords.altitude,
    heading: position.coords.heading,
    speed: position.coords.speed,
    timestamp: new Date(position.timestamp).toISOString(),
  });

  // Đồng bộ hàng loạt tọa độ GPS đã lưu đệm trong IndexedDB khi có lại mạng
  const flushOfflineGpsBuffer = useCallback(
    async ({ silent = true } = {}) => {
      if (syncingBufferRef.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const buffered = await getOfflineGpsBuffer();
      setBufferedCount(buffered.length);
      if (buffered.length === 0) return;

      syncingBufferRef.current = true;
      setSyncingBuffer(true);
      try {
        const res = await driverApi.sendDeviceGpsBatch({
          trip_id: tripId || buffered[buffered.length - 1]?.trip_id || null,
          points: buffered,
        });
        await clearOfflineGpsBuffer();
        setBufferedCount(0);
        setSyncInfo(res);
        if (onGpsSynced) onGpsSynced(res);
        setErrorText("");
        const syncedNum = Number(res?.synced_count || buffered.length);
        setStatusText(
          `Đã đồng bộ bù ${syncedNum} tọa độ GPS sau khi có lại sóng${res?.truck_plate ? ` (${res.truck_plate})` : ""}`,
        );
        if (!silent && message) {
          message.success(`Đã đồng bộ bù ${syncedNum} tọa độ GPS ngoại tuyến lên bản đồ!`);
        }
      } catch (err) {
        if (!silent && message) {
          message.warning(err?.message || "Chưa thể đồng bộ GPS ngoại tuyến");
        }
      } finally {
        syncingBufferRef.current = false;
        setSyncingBuffer(false);
      }
    },
    [tripId, message, onGpsSynced],
  );

  useEffect(() => {
    getOfflineGpsBuffer().then((pts) => setBufferedCount(pts.length));
    const onOnline = () => {
      setIsNetworkOffline(false);
      flushOfflineGpsBuffer({ silent: false });
    };
    const onOffline = () => {
      setIsNetworkOffline(true);
      setStatusText("Mất kết nối mạng (hầm/vùng lõm sóng) — Đang giữ vị trí cuối & lưu đệm GPS");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [flushOfflineGpsBuffer]);

  const pushPositionToServer = useCallback(
    async (data, { silent = false } = {}) => {
      saveLastKnownGps(data);
      const offlineNow = typeof navigator !== "undefined" && !navigator.onLine;
      if (offlineNow) {
        setIsNetworkOffline(true);
        const cnt = await enqueueOfflineGpsPoint({ ...data, trip_id: tripId });
        setBufferedCount(cnt);
        setStatusText(`Đang mất mạng — Giữ vị trí cuối & lưu tạm ${cnt} tọa độ chờ có sóng`);
        return;
      }

      try {
        // Nếu còn điểm đệm cũ -> đồng bộ bù trước để giữ đúng thứ tự thời gian
        const pending = await getOfflineGpsBuffer();
        if (pending.length > 0) {
          await flushOfflineGpsBuffer({ silent: true });
        }

        const res = await driverApi.sendDeviceGps({
          ...data,
          trip_id: tripId,
        });
        setIsNetworkOffline(false);
        setSyncInfo(res);
        if (onGpsSynced) onGpsSynced(res);
        setErrorText("");
        if (res?.synced_to_map) {
          setStatusText(
            `Đang tự động đồng bộ lên bản đồ điều phối${res.truck_plate ? ` (${res.truck_plate})` : ""}`,
          );
        } else {
          setStatusText("Đã ghi nhận GPS thiết bị (chưa có chuyến xe đang chạy)");
        }
        if (!silent && message) {
          message.success(
            res?.synced_to_map
              ? "Đã gửi tọa độ GPS thực tế lên bản đồ theo dõi!"
              : "Đã lấy tọa độ GPS thiết bị thành công!",
          );
        }
      } catch (err) {
        // Khi gọi API thất bại (vào hầm/mất sóng đột ngột) -> đẩy vào bộ đệm ngoại tuyến
        const cnt = await enqueueOfflineGpsPoint({ ...data, trip_id: tripId });
        setBufferedCount(cnt);
        const errMsg = err?.message || "Mất kết nối máy chủ — Đã lưu tạm tọa độ GPS ngoại tuyến";
        setStatusText(`Tạm mất sóng — Giữ vị trí cuối & đã lưu đệm ${cnt} tọa độ`);
        setErrorText(errMsg);
        if (!silent && message) {
          message.warning(`Đã lưu tạm vị trí ngoại tuyến (${cnt} điểm chờ có sóng).`);
        }
      }
    },
    [tripId, message, flushOfflineGpsBuffer, onGpsSynced],
  );

  const stopLiveTracking = useCallback(() => {
    userPausedRef.current = true;
    if (
      watchIdRef.current !== null &&
      typeof navigator !== "undefined" &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsLiveTracking(false);
    setStatusText("Đã tạm dừng phát GPS tự động");
  }, []);

  const startLiveTracking = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErrorText("Trình duyệt không hỗ trợ Geolocation.");
      setStatusText("Thiết bị không hỗ trợ GPS");
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    setErrorText("");
    setIsLiveTracking(true);
    setStatusText("Đang tự động phát GPS liên tục mỗi 4 giây...");
    lastSentAtRef.current = 0;

    const attachWatch = (highAccuracy) => {
      watchIdRef.current = navigator.geolocation.watchPosition(
        async (position) => {
          const data = formatPositionPayload(position);
          setGpsData(data);
          const now = Date.now();
          if (now - lastSentAtRef.current >= LIVE_SEND_INTERVAL_MS) {
            lastSentAtRef.current = now;
            await pushPositionToServer(data, { silent: true });
          }
        },
        (error) => {
          if (error?.code === 1) {
            if (watchIdRef.current !== null) {
              navigator.geolocation.clearWatch(watchIdRef.current);
              watchIdRef.current = null;
            }
            setIsLiveTracking(false);
            setStatusText("Cần cấp quyền Vị trí 1 lần trên trình duyệt để tự động phát GPS");
            setErrorText(
              "Trình duyệt đang chặn Vị trí (chính sách bảo mật iOS/Android yêu cầu bấm Cho phép 1 lần duy nhất cho nexlogvn.tech, các lần sau sẽ tự động cập nhật liên tục).",
            );
          } else if (highAccuracy && (error?.code === 2 || error?.code === 3)) {
            // Fallback sang định vị mạng/Wi-Fi khi thiết bị trong nhà hoặc laptop không bắt được vệ tinh GNSS
            if (watchIdRef.current !== null) {
              navigator.geolocation.clearWatch(watchIdRef.current);
              watchIdRef.current = null;
            }
            attachWatch(false);
          } else {
            setErrorText(`Lỗi GPS: ${error.message}`);
          }
        },
        {
          enableHighAccuracy: highAccuracy,
          timeout: highAccuracy ? 10000 : 20000,
          maximumAge: highAccuracy ? 3000 : 10000,
        },
      );
    };

    attachWatch(true);
  }, [pushPositionToServer]);

  // Tự động kích hoạt phát GPS liên tục ngay khi mở App Tài xế (không ghi đè nếu tài xế đã bấm tạm dừng)
  useEffect(() => {
    if (userPausedRef.current) return undefined;
    const initTimer = setTimeout(() => {
      if (!userPausedRef.current) {
        startLiveTracking();
      }
    }, 300);

    return () => {
      clearTimeout(initTimer);
      if (
        watchIdRef.current !== null &&
        typeof navigator !== "undefined" &&
        navigator.geolocation
      ) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [startLiveTracking]);

  const handleGetGpsOnce = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setErrorText("Trình duyệt không hỗ trợ Geolocation.");
      return;
    }

    setFetching(true);
    setErrorText("");
    setStatusText("Đang định vị GPS thiết bị...");

    const requestOnce = (highAccuracy) => {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const data = formatPositionPayload(position);
          setGpsData(data);
          await pushPositionToServer(data, { silent: false });
          setFetching(false);
          if (!isLiveTracking && !userPausedRef.current) {
            startLiveTracking();
          }
        },
        (error) => {
          if (highAccuracy && (error?.code === 2 || error?.code === 3)) {
            requestOnce(false);
            return;
          }
          setFetching(false);
          setErrorText(
            error?.code === 1
              ? "Bạn chưa cấp quyền Vị trí cho trình duyệt. Vui lòng bật Cho phép 1 lần trong Cài đặt trang web rồi tải lại."
              : `Lỗi GPS: ${error.message}`,
          );
          setStatusText("Không lấy được tọa độ GPS");
        },
        {
          enableHighAccuracy: highAccuracy,
          timeout: highAccuracy ? 8000 : 18000,
          maximumAge: highAccuracy ? 0 : 10000,
        },
      );
    };

    requestOnce(true);
  };

  const handleToggleLiveTracking = () => {
    if (isLiveTracking) {
      stopLiveTracking();
    } else {
      userPausedRef.current = false;
      startLiveTracking();
    }
  };

  const speedKmh =
    gpsData?.speed !== null && gpsData?.speed !== undefined
      ? (Number(gpsData.speed) * 3.6).toFixed(1)
      : "0.0";

  return (
    <div className="bg-slate-900/90 rounded-2xl border border-slate-800 shadow-lg p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
              isLiveTracking
                ? "bg-emerald-950/70 border-emerald-500/40 text-emerald-400"
                : "bg-blue-950/70 border-blue-500/40 text-blue-400"
            }`}
          >
            {isLiveTracking ? (
              <Radio size={18} className="animate-pulse" />
            ) : (
              <Navigation size={18} />
            )}
          </div>
          <div>
            <h3 className="text-sm font-bold text-white m-0 leading-tight">
              GPS thiết bị thực tế (Tự động)
            </h3>
            <p className="text-[11px] text-slate-400 m-0 mt-0.5">{statusText}</p>
          </div>
        </div>

        {isNetworkOffline || bufferedCount > 0 ? (
          <button
            type="button"
            onClick={() => flushOfflineGpsBuffer({ silent: false })}
            disabled={syncingBuffer || isNetworkOffline}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-950/80 text-amber-300 border border-amber-500/40 text-[10px] font-bold cursor-pointer disabled:opacity-70"
            title="Vị trí cuối đang được lưu đệm, tự động gửi khi có mạng"
          >
            {syncingBuffer ? (
              <RefreshCw size={11} className="animate-spin" />
            ) : (
              <WifiOff size={11} />
            )}
            <span>
              {isNetworkOffline
                ? `Mất sóng${bufferedCount > 0 ? ` (${bufferedCount})` : ""}`
                : `Đồng bộ ${bufferedCount} điểm`}
            </span>
          </button>
        ) : syncInfo?.synced_to_map ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-950/70 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">
            <CheckCircle2 size={11} /> Live Map
          </span>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleGetGpsOnce}
          disabled={fetching}
          className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-100 text-xs font-bold hover:bg-slate-700 disabled:opacity-60 transition cursor-pointer"
        >
          <LocateFixed size={15} className={fetching ? "animate-spin" : ""} />
          <span>{fetching ? "Đang lấy GPS..." : "Cập nhật ngay"}</span>
        </button>

        <button
          type="button"
          onClick={handleToggleLiveTracking}
          className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
            isLiveTracking
              ? "bg-rose-950/70 text-rose-300 border-rose-500/40 hover:bg-rose-900/70"
              : "bg-emerald-600 text-white border-emerald-500 hover:bg-emerald-500"
          }`}
        >
          <Radio size={15} className={isLiveTracking ? "animate-pulse" : ""} />
          <span>{isLiveTracking ? "Tạm dừng Auto GPS" : "Bật Auto GPS"}</span>
        </button>
      </div>

      {errorText && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-300 text-xs">
          <AlertCircle size={14} className="shrink-0 mt-0.5" />
          <span>{errorText}</span>
        </div>
      )}

      {gpsData && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2 rounded-lg bg-slate-800/80 border border-slate-700/80">
              <div className="text-[10px] text-slate-400 uppercase font-semibold">
                Vĩ độ
              </div>
              <div className="font-mono font-bold text-slate-100 mt-0.5">
                {gpsData.latitude.toFixed(6)}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-slate-800/80 border border-slate-700/80">
              <div className="text-[10px] text-slate-400 uppercase font-semibold">
                Kinh độ
              </div>
              <div className="font-mono font-bold text-slate-100 mt-0.5">
                {gpsData.longitude.toFixed(6)}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-slate-800/80 border border-slate-700/80">
              <div className="text-[10px] text-slate-400 uppercase font-semibold">
                Độ chính xác
              </div>
              <div className="font-mono font-bold text-slate-100 mt-0.5">
                ±{Math.round(gpsData.accuracy || 0)} m
              </div>
            </div>
            <div className="p-2 rounded-lg bg-slate-800/80 border border-slate-700/80">
              <div className="text-[10px] text-slate-400 uppercase font-semibold">
                Tốc độ
              </div>
              <div className="font-mono font-bold text-slate-100 mt-0.5">
                {speedKmh} km/h
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>
              Cập nhật:{" "}
              {new Date(gpsData.timestamp).toLocaleTimeString("vi-VN")}
              {syncInfo?.trip_code ? ` · Chuyến ${syncInfo.trip_code}` : ""}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
