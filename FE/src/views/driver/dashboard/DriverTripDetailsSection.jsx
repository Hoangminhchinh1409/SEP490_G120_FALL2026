"use client";
import React from "react";
import {
  Package,
  Navigation2,
  Truck,
  Clock,
  FileText,
  Calendar,
  Box,
} from "lucide-react";
import DriverDeviceGpsCard from "./DriverDeviceGpsCard";
import {
  isPickupStop,
  formatStopStatus,
  formatTripStatus,
  formatTripDateTime,
  formatDuration,
} from "./driverDashboardHelpers";

export default function DriverTripDetailsSection({
  trip,
  stops,
  truck,
  message,
  onOpenDocs,
  onOpenLoadPlan,
  onGpsSynced,
}) {
  return (
    <>
      {/* Trip Info Header */}
      <div className="mb-2.5 flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-sm font-bold text-white tracking-wide">
          Chuyến xe hiện tại
        </h2>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenLoadPlan}
            className="bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 shadow-sm transition-colors cursor-pointer"
          >
            <Box size={11} /> Sơ đồ 3D
          </button>
          <button
            onClick={onOpenDocs}
            className="bg-slate-800 hover:bg-slate-700 text-blue-300 border border-slate-700 px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 shadow-sm transition-colors cursor-pointer"
          >
            <FileText size={11} /> Chứng từ
          </button>
          <div
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 ${
              trip.status === "Completed"
                ? "bg-emerald-500/20 text-emerald-200 border border-emerald-400/30"
                : "bg-blue-500/20 text-blue-200 border border-blue-400/30"
            }`}
          >
            <div
              className={`w-1.5 h-1.5 rounded-full ${
                trip.status === "Completed"
                  ? "bg-emerald-400"
                  : "bg-blue-400 animate-pulse"
              }`}
            ></div>
            {formatTripStatus(trip.status).toUpperCase()}
          </div>
        </div>
      </div>

      {/* Trip Summary Card */}
      <div className="bg-white/10 backdrop-blur-xl border border-white/15 rounded-2xl p-3 mb-3 shadow-2xl relative overflow-hidden">
        <div className="flex justify-between items-start border-b border-white/10 pb-2 mb-2 gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[9px] text-blue-200/80 font-bold uppercase tracking-wider mb-0.5">
              Mã Chuyến
            </p>
            <h3 className="text-lg font-black text-white tracking-tight truncate">
              {trip.trip_code}
            </h3>
            {truck && (
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-blue-200 font-semibold mt-1">
                <span className="flex items-center gap-1 shrink-0">
                  <Truck size={12} /> Xe: {truck.plate_number}
                </span>
                <span className="text-blue-300/70 text-[10px]">
                  ({truck.model} •{" "}
                  {truck.allowed_payload ? `${truck.allowed_payload}kg` : ""})
                </span>
              </div>
            )}

            {/* THÔNG TIN NGÀY GIỜ VÀ HÀNH TRÌNH CHUYẾN XE */}
            {(trip.planned_start || trip.created_at) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-blue-100 font-medium mt-2 pt-2 border-t border-white/10">
                <span className="flex items-center gap-1.5 text-[11px] text-blue-100 bg-white/10 px-2 py-0.5 rounded-md">
                  <Calendar size={12} className="text-blue-300 shrink-0" />
                  <span>
                    Khởi hành:{" "}
                    <b className="text-white">
                      {formatTripDateTime(
                        trip.planned_start || trip.created_at,
                      )}
                    </b>
                  </span>
                </span>
                {trip.planned_duration && (
                  <span className="flex items-center gap-1 text-[11px] text-blue-200/90">
                    <Clock size={12} className="text-blue-300 shrink-0" />
                    <span>
                      Dự kiến: {formatDuration(trip.planned_duration)}
                    </span>
                  </span>
                )}
                {trip.planned_distance && (
                  <span className="flex items-center gap-1 text-[11px] text-blue-200/90">
                    <Navigation2 size={12} className="text-blue-300 shrink-0" />
                    <span>{trip.planned_distance} km</span>
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 bg-white/20 px-2 py-1 rounded-xl text-white font-semibold text-[11px] shrink-0">
            <Package size={12} />
            <span>{stops.length} Điểm dừng</span>
          </div>
        </div>

        {/* Stop Timeline */}
        <div className="space-y-3 relative pl-2">
          <div className="absolute left-[15px] top-4 bottom-4 w-0.5 bg-gradient-to-b from-blue-400 to-indigo-500 opacity-50 z-0"></div>

          {stops.map((stop) => {
            const isDone = stop.status === "Done";
            const isArrived = stop.status === "Arrived";
            const isPickup = isPickupStop(stop);

            return (
              <div key={stop.id} className="flex gap-3 relative z-10">
                <div
                  className={`w-3.5 h-3.5 rounded-full flex-shrink-0 mt-1 shadow-lg ${
                    isDone
                      ? "bg-emerald-500 border-2 border-emerald-300"
                      : isArrived
                        ? "bg-amber-400 border-2 border-amber-200 animate-ping"
                        : isPickup
                          ? "bg-slate-900 border-[2.5px] border-blue-400"
                          : "bg-slate-900 border-[2.5px] border-indigo-400"
                  }`}
                />
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold tracking-wide uppercase text-blue-200/80">
                      #{stop.sequence}{" "}
                      {isPickup
                        ? "LẤY HÀNG (PICKUP)"
                        : "GIAO HÀNG"}
                    </p>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        isDone
                          ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                          : isArrived
                            ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                            : stop.status === "Loading Started" ||
                                stop.status === "Loading Done"
                              ? "bg-blue-500/15 text-blue-300 border-blue-500/30"
                              : "bg-slate-800 text-slate-300 border-slate-700"
                      }`}
                    >
                      {formatStopStatus(
                        stop.status,
                        isPickup ? "Pickup" : "Drop-off",
                      )}
                    </span>
                  </div>
                  <p className="font-semibold text-white leading-tight text-xs mt-0.5">
                    {stop.location?.name ||
                      stop.location?.address ||
                      "Kho hàng"}
                  </p>
                  <p className="text-[11px] text-slate-300/80">
                    {stop.location?.address}
                  </p>
                  {stop.order && (() => {
                    const cargoList = Array.isArray(stop.order.order_cargos) && stop.order.order_cargos.length > 0
                      ? stop.order.order_cargos
                      : stop.order.cargos
                        ? [stop.order.cargos]
                        : [];
                    const totalWeightKg = cargoList.reduce(
                      (sum, c) => sum + Number(c?.actual_weight_kg ?? c?.chargeable_weight_kg ?? 0),
                      0,
                    );
                    const totalQty = cargoList.reduce(
                      (sum, c) => sum + Number(c?.quantity ?? 0),
                      0,
                    );
                    return (
                      <div className="text-[10px] text-blue-200 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>
                          Đơn: <b>{stop.order.order_code}</b>
                        </span>
                        {stop.order.receiver_name && (
                          <span>• Nhận: {stop.order.receiver_name}</span>
                        )}
                        {(totalWeightKg > 0 || totalQty > 0) && (
                          <span>
                            • Hàng:{' '}
                            <b>
                              {totalQty > 0 ? `${totalQty} kiện` : ''}
                              {totalQty > 0 && totalWeightKg > 0 ? ' • ' : ''}
                              {totalWeightKg > 0 ? `${totalWeightKg.toLocaleString('vi-VN')} kg` : ''}
                            </b>
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mb-4">
        <DriverDeviceGpsCard trip={trip} message={message} onGpsSynced={onGpsSynced} />
      </div>
    </>
  );
}
