"use client";
import React from "react";
import { Button, Tag } from "antd";
import { AlertTriangle, Check, X } from "lucide-react";
import dayjs from "dayjs";

export default function ShiftTablesSection({
  leaveRequests,
  pendingLeaveCount,
  isReadOnly,
  onOpenLeaveDecision,
  filteredDrivers = [],
  weeklyTrips = [],
  driverHourStats = {}
}) {
  const todayStr = dayjs().format("YYYY-MM-DD");

  const driverRows = filteredDrivers.map((drv) => {
    const drvTrips = weeklyTrips.filter((t) => Number(t.driver_id) === Number(drv.id));
    const totalKm = Math.round(
      drvTrips.reduce((sum, t) => sum + Number(t.planned_distance || 0), 0) * 10
    ) / 10;
    const hourStat = driverHourStats?.[drv.id] || {};
    const dailyHours = Number(hourStat.daily_hours_by_date?.[todayStr] ?? drv.daily_hours ?? 0);
    const weeklyHours = Number(hourStat.weekly_hours ?? drv.weekly_hours ?? 0);
    const limitStatus =
      hourStat.hour_limit_status ||
      drv.hour_limit_status ||
      (dailyHours >= 10 || weeklyHours >= 48
        ? "LIMIT_REACHED"
        : dailyHours >= 6.5 || weeklyHours >= 38.5
        ? "WARNING"
        : "OK");

    return {
      drv,
      tripCount: drvTrips.length,
      totalKm,
      dailyHours,
      weeklyHours,
      limitStatus,
      isOnLeave: Boolean(drv.is_on_leave_today || drv.status === "LEAVE")
    };
  });

  const okCount = driverRows.filter((r) => !r.isOnLeave && r.limitStatus === "OK").length;
  const warnCount = driverRows.filter((r) => !r.isOnLeave && r.limitStatus === "WARNING").length;
  const limitCount = driverRows.filter((r) => !r.isOnLeave && r.limitStatus === "LIMIT_REACHED").length;
  return (
    <>
      {/* 4A. ĐƠN BÁO NGHỈ ĐỘT XUẤT TỪ TÀI XẾ */}
      <div className="bg-surface-container-lowest rounded-3xl shadow-sm p-5 border border-outline-variant/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-primary flex items-center gap-2">
              <AlertTriangle size={18} className="text-amber-600" />
              Đơn báo nghỉ đột xuất từ Tài xế
              {pendingLeaveCount > 0 && (
                <Tag color="warning" className="ml-1 font-bold rounded-full">
                  {pendingLeaveCount} đơn chờ duyệt
                </Tag>
              )}
            </h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              Khi duyệt cho nghỉ, tài xế sẽ khóa nhận chuyến mới vào ngày nghỉ và các chuyến trùng lịch sẽ chuyển sang Điều phối viên đổi tài xế (Re-assign).
            </p>
          </div>
        </div>

        {leaveRequests.length === 0 ? (
          <div className="py-5 text-center text-on-surface-variant text-xs italic bg-surface-container-low/40 rounded-2xl">
            Chưa có đơn báo nghỉ đột xuất nào.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-surface-container">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-surface-container-low text-on-surface-variant uppercase text-[11px] font-bold border-b border-surface-container">
                  <th className="py-3 px-3">Tài xế</th>
                  <th className="py-3 px-3">Ngày xin nghỉ</th>
                  <th className="py-3 px-3">Lý do</th>
                  <th className="py-3 px-3">Chuyến xe bị ảnh hưởng (Re-assign)</th>
                  <th className="py-3 px-3">Trạng thái</th>
                  <th className="py-3 px-3 text-right">Xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {leaveRequests.map((lr) => (
                  <tr key={lr.id} className="hover:bg-surface-container-low/50 transition-colors">
                    <td className="py-3 px-3">
                      <div className="font-bold text-primary">{lr.driver_name}</div>
                      <div className="text-[10px] text-on-surface-variant font-mono">
                        {lr.license_class ? `Hạng ${lr.license_class}` : ""} {lr.driver_phone ? `· ${lr.driver_phone}` : ""}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex flex-wrap items-center gap-1">
                        {(lr.leave_dates || []).map((dStr) => {
                          const isToday = dStr === dayjs().format("YYYY-MM-DD");
                          return (
                            <Tag key={dStr} color={isToday ? "volcano" : "blue"} className="font-mono font-semibold !m-0">
                              {dayjs(dStr).format("DD/MM/YYYY")}{isToday ? " (Hôm nay)" : ""}
                            </Tag>
                          );
                        })}
                        {lr.is_urgent && (
                          <Tag color="error" className="font-bold animate-pulse !m-0">
                            KHẨN CẤP
                          </Tag>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 max-w-[220px]">
                      <div className="text-on-surface line-clamp-2">{lr.reason}</div>
                      {lr.manager_comment && (
                        <div className="text-[10px] text-on-surface-variant italic mt-0.5">
                          Ghi chú: {lr.manager_comment}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {(lr.affected_trips || []).length === 0 ? (
                        <span className="text-on-surface-variant/60 italic">Không có chuyến</span>
                      ) : (
                        <div className="space-y-1">
                          {lr.affected_trips.map((tr) => (
                            <div key={tr.trip_id} className="flex items-center gap-1.5 flex-wrap">
                              <Tag color={tr.reassigned ? "green" : "orange"} className="font-mono font-bold !m-0">
                                {tr.trip_code}
                              </Tag>
                              <span className="text-[10px] font-mono text-on-surface-variant">
                                {tr.planned_start ? dayjs(tr.planned_start).format("DD/MM HH:mm") : ""}
                              </span>
                              {lr.status === "APPROVED" && (
                                <span className={`text-[10px] font-semibold ${tr.reassigned ? "text-emerald-700" : "text-orange-600"}`}>
                                  {tr.reassigned ? `✓ Đã đổi (${tr.reassigned_to_driver_name})` : "• Chờ Dispatcher"}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {lr.status === "PENDING" ? (
                        <Tag color="warning" className="font-bold">Chờ duyệt</Tag>
                      ) : lr.status === "APPROVED" ? (
                        <Tag color="success" className="font-bold">Đã duyệt</Tag>
                      ) : (
                        <Tag color="error" className="font-bold">Từ chối</Tag>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      {isReadOnly ? (
                        <Tag color="blue" className="font-semibold text-xs m-0">Chỉ xem</Tag>
                      ) : lr.status === "PENDING" ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="primary"
                            size="small"
                            icon={<Check size={13} />}
                            onClick={() => onOpenLeaveDecision(lr, "APPROVED")}
                            className="bg-emerald-600 hover:bg-emerald-700 font-bold rounded-lg text-xs"
                          >
                            Duyệt nghỉ
                          </Button>
                          <Button
                            danger
                            size="small"
                            icon={<X size={13} />}
                            onClick={() => onOpenLeaveDecision(lr, "REJECTED")}
                            className="font-bold rounded-lg text-xs"
                          >
                            Từ chối
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-on-surface-variant">
                          {lr.reviewed_by_name || "Quản lý"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 4B. THEO DÕI GIỚI HẠN GIỜ LÁI & SẢN LƯỢNG TUẦN */}
      <div className="bg-surface-container-lowest rounded-3xl shadow-sm p-5 border border-outline-variant/30 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-primary flex items-center gap-2">
              Theo dõi Giới hạn Giờ lái &amp; Sản lượng Tuần
            </h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              Kiểm soát hạn mức BLLĐ 2019 (tối đa 10h/ngày · 48h/tuần) và sản lượng chuyến/km để phân bổ điều phối hợp lý
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-700">
              🟢 Sẵn sàng: {okCount}
            </span>
            <span className="px-3 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-800">
              ⚠️ Sắp chạm trần: {warnCount}
            </span>
            <span className="px-3 py-1 rounded-full bg-red-50 border border-red-300 text-red-700">
              🚫 Đã chạm trần: {limitCount}
            </span>
          </div>
        </div>

        {driverRows.length === 0 ? (
          <div className="py-6 text-center text-on-surface-variant text-xs italic bg-surface-container-low/40 rounded-2xl">
            Không có tài xế nào phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-surface-container">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-surface-container-low text-on-surface-variant uppercase text-[11px] font-bold border-b border-surface-container">
                  <th className="py-3 px-3">Tài xế</th>
                  <th className="py-3 px-3 text-center">Số chuyến tuần</th>
                  <th className="py-3 px-3 text-center">Tổng km dự kiến</th>
                  <th className="py-3 px-3">Giờ lái hôm nay (/10h)</th>
                  <th className="py-3 px-3">Giờ lái tuần (/48h)</th>
                  <th className="py-3 px-3 text-right">Trạng thái giới hạn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {driverRows.map(({ drv, tripCount, totalKm, dailyHours, weeklyHours, limitStatus, isOnLeave }) => {
                  const dailyPct = Math.min(100, Math.round((dailyHours / 10) * 100));
                  const weeklyPct = Math.min(100, Math.round((weeklyHours / 48) * 100));

                  return (
                    <tr key={drv.id} className="hover:bg-surface-container-low/50 transition-colors">
                      <td className="py-3 px-3 font-bold text-primary">
                        <div>{drv.name}</div>
                        <div className="text-[10px] text-on-surface-variant font-mono">
                          Hạng {drv.license_class || "C"} {drv.phone ? `· ${drv.phone}` : ""}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-center font-mono font-bold text-primary">
                        {tripCount} chuyến
                      </td>

                      <td className="py-3 px-3 text-center font-mono font-bold text-emerald-700">
                        {totalKm.toLocaleString("vi-VN")} km
                      </td>

                      <td className="py-3 px-3 min-w-[140px]">
                        <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                          <span className="font-bold">{dailyHours}h</span>
                          <span className="text-on-surface-variant">/ 10h</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              dailyHours >= 10
                                ? "bg-red-500"
                                : dailyHours >= 6.5
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                            }`}
                            style={{ width: `${dailyPct}%` }}
                          />
                        </div>
                      </td>

                      <td className="py-3 px-3 min-w-[140px]">
                        <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                          <span className="font-bold">{weeklyHours}h</span>
                          <span className="text-on-surface-variant">/ 48h</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              weeklyHours >= 48
                                ? "bg-red-500"
                                : weeklyHours >= 38.5
                                ? "bg-amber-500"
                                : "bg-blue-500"
                            }`}
                            style={{ width: `${weeklyPct}%` }}
                          />
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right">
                        {isOnLeave ? (
                          <Tag color="default" className="font-bold !m-0">
                            🛌 Đang nghỉ phép
                          </Tag>
                        ) : limitStatus === "LIMIT_REACHED" ? (
                          <Tag color="error" className="font-bold !m-0">
                            🚫 Đã chạm trần (Khóa gán mới)
                          </Tag>
                        ) : limitStatus === "WARNING" ? (
                          <Tag color="warning" className="font-bold !m-0">
                            ⚠️ Sắp chạm trần
                          </Tag>
                        ) : (
                          <Tag color="success" className="font-bold !m-0">
                            🟢 Sẵn sàng nhận chuyến
                          </Tag>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
