"use client";
import React from "react";
import {
  AlertTriangle,
  RefreshCw,
  Clock,
  LogOut,
} from "lucide-react";
import OfflineSyncStatus from "./OfflineSyncStatus";

export default function DriverTopBannerSection({
  profile,
  drivingHours,
  restDeadlineText,
  onRefresh,
  onLogout,
}) {
  return (
    <>
      <div className="w-full pt-3 px-3.5 relative z-10">
        {/* Header Hero Card (NEXLOG Navy-Blue Gradient) */}
        <div className="bg-gradient-to-br from-[#00163d] via-[#0f2b5c] to-[#1d4ed8] border border-blue-400/30 rounded-3xl p-4 mb-3 shadow-xl relative overflow-hidden">
          <div className="flex items-center justify-between relative z-10 gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-0.5">
                <h1 className="text-xl font-black tracking-tight text-white drop-shadow-sm">
                  NEXLOG Driver
                </h1>
                <span className="bg-white/20 text-white text-[9px] font-bold px-1.5 py-0.2 rounded-md">
                  PWA
                </span>
              </div>
              <p className="text-blue-100 text-xs font-semibold truncate">
                Xin chào,{" "}
                {profile?.user?.full_name ||
                  profile?.user?.username ||
                  "Tài xế"}
              </p>
              {profile?.license_number && (
                <span className="text-[10px] text-blue-200/90 font-mono block mt-0.5">
                  Bằng lái: {profile.license_number} ({profile.license_class})
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={onRefresh}
                className="w-9 h-9 bg-white/15 hover:bg-white/25 active:scale-95 backdrop-blur-md rounded-2xl border border-white/25 flex items-center justify-center shadow-md transition-all text-white"
                title="Làm mới dữ liệu"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                onClick={onLogout}
                className="w-9 h-9 bg-red-500/20 hover:bg-red-500/35 active:scale-95 backdrop-blur-md rounded-2xl border border-red-400/30 flex items-center justify-center shadow-md transition-all text-red-100 hover:text-white"
                title="Đăng xuất"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* OFFLINE SYNC STATUS & MANUAL SYNC BUTTON (BR-27, BR-37, MSG39) */}
        <OfflineSyncStatus onSyncCompleted={onRefresh} />

        {/* CẢNH BÁO GIỚI HẠN GIỜ LÁI XE TỨC THỜI (BR-34, MSG65) */}
        {drivingHours && Number(drivingHours.continuous_hours_left) <= 0.5 && (
          <div className="mb-3 p-3 bg-amber-500/20 border border-amber-500/50 rounded-2xl flex items-center gap-2.5 text-amber-200 shadow-lg">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="text-[11px] leading-tight">
              <span className="font-bold block text-amber-300">
                CẢNH BÁO GIỚI HẠN GIỜ LÁI XE
              </span>
              Tài xế sắp vượt giới hạn lái xe (4 giờ). Cần nghỉ ngơi trước{" "}
              {restDeadlineText}.
            </div>
          </div>
        )}

        {/* WIDGET: Giờ lái an toàn còn lại - Chỉ giữ giới hạn 4h liên tục */}
        {drivingHours && (() => {
          const drivenMins = Number.isFinite(Number(drivingHours.continuous_minutes_driven))
            ? Math.max(0, Math.round(Number(drivingHours.continuous_minutes_driven)))
            : Math.max(0, Math.round((4 - Number(drivingHours.continuous_hours_left || 4)) * 60));
          const leftMins = Number.isFinite(Number(drivingHours.continuous_minutes_left))
            ? Math.max(0, Math.round(Number(drivingHours.continuous_minutes_left)))
            : Math.max(0, 240 - drivenMins);
          const fmtHM = (mins) => {
            const h = Math.floor(mins / 60);
            const m = mins % 60;
            if (h <= 0) return `${m} phút`;
            return m > 0 ? `${h}h ${m}p` : `${h}h`;
          };
          const progressPct = Math.min(100, Math.max(0, Math.round((drivenMins / 240) * 100)));
          const isLow = leftMins < 60;

          return (
            <div className="bg-slate-800/90 backdrop-blur-md border border-slate-700/80 rounded-2xl p-3 mb-3 shadow-xl">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Clock size={13} className="text-blue-400" /> Giờ lái liên tục
                  còn lại
                </span>
                <span className="text-[9px] text-slate-400 bg-slate-900/60 px-2 py-0.5 rounded-md border border-slate-700/60">
                  {drivingHours.tracking_source === "GPS"
                    ? `GPS Live (${drivingHours.gps_points_count || 0} điểm) • Tối đa 4h`
                    : "Luật ATGT • Tối đa 4h"}
                </span>
              </div>

              <div className="bg-slate-900/60 p-2.5 rounded-xl border border-slate-700/60">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs text-slate-300 font-semibold flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                    Thời gian lái liên tục cho phép:
                  </span>
                  <span
                    className={`text-base font-black ${
                      isLow ? "text-amber-400" : "text-emerald-400"
                    }`}
                  >
                    {fmtHM(leftMins)}
                    <span className="text-xs text-slate-400 font-normal ml-1">
                      / 4h
                    </span>
                  </span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden my-2 border border-slate-700/80">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isLow ? "bg-amber-400" : "bg-emerald-500"
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-[10px] text-slate-400 mt-1">
                  <span>
                    Đã chạy: {fmtHM(drivenMins)} ({(drivenMins / 60).toFixed(1)}h)
                  </span>
                  <span>
                    Còn lại: {fmtHM(leftMins)} (nghỉ tối thiểu 15 phút)
                  </span>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </>
  );
}
