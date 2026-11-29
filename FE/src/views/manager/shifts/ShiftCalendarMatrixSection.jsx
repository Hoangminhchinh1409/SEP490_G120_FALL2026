"use client";
import React from "react";
import {
  Button,
  DatePicker,
  Input,
  Select,
  Spin,
  Empty
} from "antd";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  AlertTriangle
} from "lucide-react";
import dayjs from "dayjs";

export default function ShiftCalendarMatrixSection({
  stats,
  weekDays,
  currentWeekStart,
  setCurrentWeekStart,
  getMondayOfWeek,
  handlePrevWeek,
  handleNextWeek,
  handleTodayWeek,
  searchDriver,
  setSearchDriver,
  statusFilter,
  setStatusFilter,
  loading,
  filteredDrivers,
  shifts,
  weeklyTrips = [],
  driverHourStats = {},
  leaveRequests = [],
  isReadOnly,
  onSelectShift,
  onCreateShift
}) {
  return (
    <>
      {/* 2. STATS OVERVIEW CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-surface-container-lowest p-4 rounded-2xl border border-outline-variant/30 shadow-2xs">
          <div className="text-xs font-semibold text-on-surface-variant">Chuyến đã phân công</div>
          <div className="text-2xl font-black text-emerald-600 mt-1">{stats.totalScheduled}</div>
          <div className="text-[11px] text-on-surface-variant/80 mt-0.5">Tổng chuyến trong tuần</div>
        </div>

        <div className="bg-surface-container-lowest p-4 rounded-2xl border border-outline-variant/30 shadow-2xs">
          <div className="text-xs font-semibold text-on-surface-variant">Đơn báo nghỉ chờ duyệt</div>
          <div className="text-2xl font-black text-amber-500 mt-1 flex items-center gap-1.5">
            {stats.totalPending}
            {stats.totalPending > 0 && (
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping inline-block" />
            )}
          </div>
          <div className="text-[11px] text-on-surface-variant/80 mt-0.5">Yêu cầu từ tài xế</div>
        </div>

        <div className="bg-surface-container-lowest p-4 rounded-2xl border border-outline-variant/30 shadow-2xs">
          <div className="text-xs font-semibold text-on-surface-variant">Tài xế chạy tuần</div>
          <div className="text-2xl font-black text-primary mt-1">{stats.activeDriversCount}</div>
          <div className="text-[11px] text-on-surface-variant/80 mt-0.5">Đã có chuyến phân công</div>
        </div>

        <div className="bg-surface-container-lowest p-4 rounded-2xl border border-outline-variant/30 shadow-2xs">
          <div className="text-xs font-semibold text-on-surface-variant">Cảnh báo giờ lái</div>
          <div className={`text-2xl font-black mt-1 ${stats.overLimitCount > 0 ? "text-error" : "text-on-surface"}`}>
            {stats.overLimitCount}
          </div>
          <div className="text-[11px] text-on-surface-variant/80 mt-0.5">Sắp chạm / vượt 10h ngày · 48h tuần</div>
        </div>
      </div>

      {/* 3. TOOLBAR ĐIỀU HƯỚNG TUẦN & TÌM KIẾM */}
      <div className="bg-surface-container-lowest p-4 rounded-2xl border border-outline-variant/30 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Bộ chọn tuần */}
        <div className="flex items-center gap-2">
          <Button
            icon={<ChevronLeft size={16} />}
            onClick={handlePrevWeek}
            className="rounded-xl h-9 w-9 flex items-center justify-center"
            title="Tuần trước"
          />
          <div className="px-3.5 py-1.5 rounded-xl bg-surface-container-low border border-surface-container font-mono text-xs font-bold text-primary">
            Tuần {weekDays[0].displayDate} – {weekDays[6].displayDate}/{currentWeekStart.format("YYYY")}
          </div>
          <Button
            icon={<ChevronRight size={16} />}
            onClick={handleNextWeek}
            className="rounded-xl h-9 w-9 flex items-center justify-center"
            title="Tuần sau"
          />
          <Button
            size="small"
            onClick={handleTodayWeek}
            className="rounded-lg text-xs font-bold text-primary ml-1"
          >
            Tuần này
          </Button>
          <DatePicker
            picker="week"
            value={currentWeekStart}
            onChange={(d) => {
              if (d) setCurrentWeekStart(getMondayOfWeek(d));
            }}
            className="w-36 rounded-xl text-xs"
            placeholder="Chọn tuần"
            format="[Tuần] w - YYYY"
          />
        </div>

        {/* Tìm kiếm & Bộ lọc trạng thái */}
        <div className="flex items-center gap-2">
          <Input
            placeholder="Tìm tài xế, SĐT, bằng lái..."
            prefix={<Search size={14} className="text-on-surface-variant" />}
            value={searchDriver}
            onChange={(e) => setSearchDriver(e.target.value)}
            className="rounded-xl w-52 text-xs"
            allowClear
          />
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            className="w-36 text-xs"
            options={[
              { value: "ALL", label: "Tất cả trạng thái" },
              { value: "Approved", label: "Đã phê duyệt" },
              { value: "Requested", label: "Chờ phê duyệt" },
              { value: "Rejected", label: "Đã từ chối" }
            ]}
          />
        </div>
      </div>

      {/* 4. BẢNG 1: MA TRẬN CHUYẾN XE & NGHỈ PHÉP TUẦN */}
      <div className="bg-surface-container-lowest rounded-3xl shadow-sm p-5 border border-outline-variant/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-primary">
              Ma trận chuyến xe &amp; nghỉ phép tuần (Tài xế × 7 ngày)
            </h2>
            <span className="text-xs text-on-surface-variant">
              ({filteredDrivers.length} tài xế)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="flex items-center gap-1 text-emerald-700">
              <span className="w-3 h-3 rounded bg-emerald-500 inline-block" /> Đang/Đã xếp chuyến
            </span>
            <span className="flex items-center gap-1 text-amber-700">
              <span className="w-3 h-3 rounded bg-amber-500 inline-block" /> ⚠️ Sắp chạm trần (≥6.5h/ngày hoặc ≥38.5h/tuần)
            </span>
            <span className="flex items-center gap-1 text-red-600">
              <span className="w-3 h-3 rounded bg-red-500 inline-block" /> 🚫 Đã chạm trần (10h/ngày hoặc 48h/tuần)
            </span>
            <span className="flex items-center gap-1 text-slate-600">
              <span className="w-3 h-3 rounded bg-slate-400 inline-block" /> Nghỉ phép
            </span>
          </div>
        </div>

        {loading ? (
          <div className="py-20 text-center">
            <Spin size="large" />
          </div>
        ) : filteredDrivers.length === 0 ? (
          <div className="py-12 text-center">
            <Empty description="Không có tài xế nào phù hợp" />
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-surface-container">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low text-on-surface-variant uppercase text-[11px] font-black tracking-wider border-b border-surface-container">
                  <th className="py-3 px-3 min-w-[170px] sticky left-0 bg-surface-container-low z-10 shadow-xs">
                    Tài xế
                  </th>
                  {weekDays.map((d) => (
                    <th
                      key={d.dateStr}
                      className={`py-3 px-2 text-center text-xs font-extrabold min-w-[130px] border-l border-surface-container/60 ${
                        d.isToday ? "bg-primary/10 text-primary" : ""
                      }`}
                    >
                      <div>{d.dayName}</div>
                      <div className="text-[11px] font-mono text-on-surface-variant">{d.displayDate}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container text-xs">
                {filteredDrivers.map((drv) => {
                  const drvTrips = (weeklyTrips || []).filter((t) => Number(t.driver_id) === Number(drv.id));
                  const drvLeaves = (leaveRequests || []).filter(
                    (lr) => Number(lr.driver_id) === Number(drv.id) && ["APPROVED", "PENDING"].includes(String(lr.status || "").toUpperCase())
                  );
                  const hourStat = driverHourStats?.[drv.id] || {
                    weekly_hours: drv.weekly_hours || 0,
                    daily_hours_by_date: {},
                    hour_limit_status: drv.hour_limit_status || "OK"
                  };
                  const limitStatus = hourStat.hour_limit_status || "OK";

                  return (
                    <tr key={drv.id} className="hover:bg-surface-container-low/30 transition-colors">
                      {/* Cột thông tin tài xế (Sticky) */}
                      <td className="py-3 px-3 font-bold text-primary sticky left-0 bg-surface-container-lowest z-10 shadow-xs">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-xs shrink-0">
                            {drv.name ? drv.name.charAt(0) : "T"}
                          </div>
                          <div className="overflow-hidden">
                            <div className="truncate text-xs font-extrabold">{drv.name}</div>
                            <div className="text-[10px] text-on-surface-variant font-mono flex items-center gap-1">
                              <span>Hạng {drv.license_class}</span>
                              {drv.phone && <span>· {drv.phone}</span>}
                            </div>
                            <div className="mt-1 flex items-center gap-1">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  limitStatus === "LIMIT_REACHED"
                                    ? "bg-red-100 text-red-700 border border-red-300"
                                    : limitStatus === "WARNING"
                                    ? "bg-amber-100 text-amber-800 border border-amber-300"
                                    : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                }`}
                              >
                                {limitStatus === "LIMIT_REACHED" ? "🚫 " : limitStatus === "WARNING" ? "⚠️ " : ""}
                                {hourStat.weekly_hours || 0}/48h tuần
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 7 Cột các ngày trong tuần */}
                      {weekDays.map((d) => {
                        const dayTrips = drvTrips.filter((t) => t.date === d.dateStr);
                        const dayLeave = drvLeaves.find(
                          (lr) => Array.isArray(lr.leave_dates) && lr.leave_dates.includes(d.dateStr)
                        );
                        const dayHours = hourStat.daily_hours_by_date?.[d.dateStr] || 0;
                        const isDayLimit = dayHours >= 10;
                        const isDayWarn = !isDayLimit && dayHours >= 6.5;

                        return (
                          <td
                            key={d.dateStr}
                            className={`py-2 px-2 align-top border-l border-surface-container/60 transition-colors ${
                              d.isToday ? "bg-primary/5" : ""
                            }`}
                          >
                            <div className="min-h-[64px] flex flex-col justify-between gap-1.5">
                              {dayLeave && (
                                <div
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                                    dayLeave.status === "APPROVED"
                                      ? "bg-slate-100 border-slate-300 text-slate-700"
                                      : "bg-amber-50 border-amber-300 text-amber-800"
                                  }`}
                                  title={dayLeave.reason || "Đơn xin nghỉ"}
                                >
                                  {dayLeave.status === "APPROVED" ? "🛌 Nghỉ phép" : "⏳ Chờ duyệt nghỉ"}
                                </div>
                              )}

                              {dayTrips.length > 0 ? (
                                <div className="space-y-1.5">
                                  {dayTrips.map((tr) => {
                                    const isDone = ["Completed", "COMPLETED"].includes(tr.status);
                                    return (
                                      <div
                                        key={tr.trip_id}
                                        className={`p-1.5 rounded-xl border text-[11px] font-mono shadow-2xs ${
                                          isDone
                                            ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                                            : "bg-blue-50 border-blue-200 text-blue-950"
                                        }`}
                                        title={`${tr.trip_code}${tr.route_summary ? ` (${tr.route_summary})` : ""} - ${tr.status}`}
                                      >
                                        <div className="flex items-center justify-between gap-1 font-bold leading-tight">
                                          <span className="truncate">{tr.trip_code}</span>
                                          <span className="text-[10px] opacity-80">{tr.start_time_vn}</span>
                                        </div>
                                        <div className="flex items-center justify-between text-[10px] mt-0.5 text-on-surface-variant font-sans">
                                          <span>{tr.planned_distance > 0 ? `${tr.planned_distance} km` : "—"}</span>
                                          <span>{Math.round((tr.planned_duration / 60) * 10) / 10}h</span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                                !dayLeave && (
                                  <div className="text-[10px] text-on-surface-variant/50 text-center py-3">
                                    Sẵn sàng
                                  </div>
                                )
                              )}

                              {dayHours > 0 && (
                                <div
                                  className={`text-[10px] font-bold text-right px-1 rounded ${
                                    isDayLimit
                                      ? "text-red-700 bg-red-50"
                                      : isDayWarn
                                      ? "text-amber-700 bg-amber-50"
                                      : "text-on-surface-variant"
                                  }`}
                                >
                                  {isDayLimit ? "🚫 " : isDayWarn ? "⚠️ " : ""}
                                  {dayHours}/10h
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Chú thích chân trang chuẩn */}
        <div className="pt-2 text-xs text-on-surface-variant border-t border-surface-container/60">
          <div>
            <span>💡 <strong>Hướng dẫn:</strong> Tài xế mặc định sẵn sàng nhận chuyến trừ khi có đơn nghỉ phép được duyệt hoặc chạm ngưỡng giới hạn giờ lái (10h/ngày · 48h/tuần).</span>
          </div>
        </div>
      </div>
    </>
  );
}
