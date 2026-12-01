"use client";
import React from "react";
import Link from "next/link";
import dayjs from "dayjs";
import { Modal } from "antd";
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  LogOut,
} from "lucide-react";

export function DriverLogoutModal({
  open,
  onCancel,
  loggingOut,
  setLoggingOut,
  profile,
  pendingOfflineCount,
  logout,
}) {
  return (
    <Modal
      open={open}
      onCancel={() => !loggingOut && onCancel()}
      footer={null}
      centered
      closable={false}
      styles={{
        content: {
          backgroundColor: "#0f172a",
          border: "1px solid #334155",
          borderRadius: "1.5rem",
          padding: "1.5rem",
          color: "#f8fafc",
        },
      }}
    >
      <div className="text-center">
        <div className="w-14 h-14 bg-red-500/15 border border-red-500/30 text-red-400 rounded-2xl flex items-center justify-center mx-auto mb-3.5 shadow-lg shadow-red-500/10">
          <LogOut size={26} />
        </div>
        <h3 className="text-lg font-bold text-white mb-1.5">
          Xác nhận đăng xuất
        </h3>
        <p className="text-slate-300 text-xs leading-relaxed mb-4">
          Bạn có chắc chắn muốn đăng xuất khỏi phiên làm việc tài xế{" "}
          {profile?.user?.full_name ? (
            <span className="font-semibold text-blue-400">
              {profile.user.full_name}
            </span>
          ) : null}
          ?
        </p>

        {pendingOfflineCount > 0 && (
          <div className="mb-4 p-3 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-left text-xs text-amber-200">
            <p className="font-bold mb-1 flex items-center gap-1.5 text-amber-300">
              <AlertTriangle size={14} /> Chú ý: Chưa đồng bộ hết dữ liệu
            </p>
            <p className="text-[11px] leading-relaxed text-amber-200/90">
              Bạn đang có <b>{pendingOfflineCount} thao tác ngoại tuyến</b> chưa
              gửi lên máy chủ. Bạn nên bấm <b>&quot;Đồng bộ ngay&quot;</b> trước
              khi đăng xuất để tránh mất hoặc chậm trễ cập nhật chuyến xe.
            </p>
          </div>
        )}

        <div className="flex gap-2.5 mt-5">
          <button
            type="button"
            disabled={loggingOut}
            onClick={onCancel}
            className="flex-1 py-2.5 px-4 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs transition-all disabled:opacity-50"
          >
            Ở lại
          </button>
          <button
            type="button"
            disabled={loggingOut}
            onClick={async () => {
              try {
                setLoggingOut(true);
                await logout();
              } catch (err) {
                console.error("Logout error:", err);
                setLoggingOut(false);
                onCancel();
              }
            }}
            className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 active:scale-95 text-white font-bold text-xs transition-all shadow-lg shadow-red-600/30 flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {loggingOut ? "Đang xử lý..." : "Đăng xuất"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default function DriverUpcomingTripsSection({
  upcomingTrips,
  selectedTrip,
  setSelectedTripId,
  setTripWeekOffset,
  weekTitleLabel,
  selectedWeekMonday,
  selectedWeekSunday,
  filteredWeekTrips,
}) {
  if (!upcomingTrips || upcomingTrips.length === 0) return null;

  return (
    <div className="mb-3 bg-slate-800/90 backdrop-blur-md border border-slate-700/80 rounded-2xl p-2.5 shadow-xl space-y-2">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-extrabold text-slate-200 flex items-center gap-1.5">
            <Calendar size={13} className="text-blue-400" />
            Chuyến xe sắp tới
          </span>
          <span className="text-[10px] font-mono font-bold bg-blue-500/20 text-blue-300 border border-blue-400/30 px-2 py-0.5 rounded-md flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            {dayjs().format("DD/MM/YYYY")}
          </span>
        </div>
        <Link
          href="/driver/trips"
          className="text-[10px] text-slate-400 hover:text-blue-300 font-semibold flex items-center gap-1 transition-colors"
        >
          <span>Sổ chuyến ({upcomingTrips.length})</span>
          <span>→</span>
        </Link>
      </div>

      {/* Bộ chuyển tuần (chỉ hiển thị chuyến trong từng tuần) */}
      <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-900/75 border border-slate-700/60 px-2 py-1">
        <button
          type="button"
          onClick={() => setTripWeekOffset((w) => w - 1)}
          className="w-6 h-6 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
          aria-label="Tuần trước"
        >
          <ChevronLeft size={14} />
        </button>
        <button
          type="button"
          onClick={() => setTripWeekOffset(0)}
          className="flex-1 text-center text-[11px] text-slate-200 font-semibold cursor-pointer"
          title="Bấm để quay về tuần hiện tại"
        >
          <span>{weekTitleLabel}</span>{" "}
          <span className="font-mono text-slate-400 text-[10px]">
            ({selectedWeekMonday.format("DD/MM")} –{" "}
            {selectedWeekSunday.format("DD/MM")})
          </span>{" "}
          <span className="ml-1 inline-block px-1.5 py-0.2 rounded-full bg-blue-500/20 text-blue-300 text-[10px] font-bold">
            {filteredWeekTrips.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setTripWeekOffset((w) => w + 1)}
          className="w-6 h-6 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
          aria-label="Tuần sau"
        >
          <ChevronRight size={14} />
        </button>
      </div>

      {filteredWeekTrips.length === 0 ? (
        <div className="py-3 text-center text-[11px] text-slate-400 bg-slate-900/40 rounded-xl border border-slate-800/70">
          Không có chuyến xe nào trong tuần {selectedWeekMonday.format("DD/MM")}{" "}
          – {selectedWeekSunday.format("DD/MM")}.
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5">
          {filteredWeekTrips.map((t, idx) => {
            const isSelected = t.id === selectedTrip?.id;
            const tripDate = t.planned_start ? dayjs(t.planned_start) : null;
            const isToday = tripDate ? tripDate.isSame(dayjs(), "day") : false;
            const isTomorrow = tripDate
              ? tripDate.isSame(dayjs().add(1, "day"), "day")
              : false;
            const timeStr = tripDate ? tripDate.format("HH:mm") : "Chờ xếp";
            const dateBadge = isToday
              ? "Hôm nay"
              : isTomorrow
                ? "Ngày mai"
                : tripDate
                  ? tripDate.format("DD/MM")
                  : "";

            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTripId(t.id)}
                className={`p-2 rounded-xl text-left transition-all border ${
                  isSelected
                    ? "bg-blue-600/30 border-blue-400 shadow-md shadow-blue-500/20 ring-1 ring-blue-400"
                    : "bg-slate-900/60 border-slate-700/60 hover:border-slate-600 text-slate-400 hover:text-slate-200"
                }`}
              >
                <div className="flex items-center justify-between mb-0.5">
                  <span
                    className={`text-[10px] font-bold ${isSelected ? "text-white" : "text-slate-400"}`}
                  >
                    #{idx + 1}
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      t.status === "In Progress"
                        ? "bg-amber-400 animate-pulse"
                        : t.status === "Accepted"
                          ? "bg-emerald-400"
                          : "bg-blue-400"
                    }`}
                  />
                </div>
                <p
                  className={`text-[11px] font-extrabold truncate ${isSelected ? "text-blue-200" : "text-slate-200"}`}
                >
                  {t.trip_code}
                </p>
                <div className="flex items-center justify-between mt-1 text-[9px]">
                  <span className="font-mono text-slate-300 font-semibold">
                    {timeStr}
                  </span>
                  <span
                    className={`px-1 py-0.2 rounded font-medium ${
                      isToday
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/20"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {dateBadge}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
