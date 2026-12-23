"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Tag, Button } from "antd";
import {
  MapPin,
  Camera,
  CheckCircle,
  AlertTriangle,
  Navigation2,
  Clock,
  DollarSign,
  Lock,
  Truck,
  ArrowRight,
} from "lucide-react";
import {
  isPickupStop,
  isDropoffStop,
  formatStopStatus,
  getTripExecutionLockReason,
} from "./driverDashboardHelpers";

export default function DriverActiveStopSection({
  trip,
  allTrips = [],
  onSelectTrip,
  currentStop,
  actionLoading,
  onOpenExtraFee,
  onOpenNavigation,
  onArriveStop,
  onStartLoading,
  onOpenSealModal,
  onOpenPodModal,
  onOpenRefusalModal,
  onOpenCustomsHoldModal,
  onLeftStop,
  onAcceptTrip,
  onCompleteReset,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const executionLock = getTripExecutionLockReason(trip, allTrips, nowMs);
  const isWaitingDriverAccept =
    String(trip?.status || "").trim().toUpperCase() === "ASSIGNED";
  const isReturnStop =
    String(currentStop?.stop_type || currentStop?.type || "")
      .trim()
      .toUpperCase() === "RETURN";
  const isOrderCustomsHold =
    String(currentStop?.order?.status || "")
      .trim()
      .toUpperCase() === "CUSTOMS_HOLD";
  const isOrderDeliveryWaiting =
    String(currentStop?.order?.status || "")
      .trim()
      .toUpperCase() === "DELIVERY_WAITING";
  const waitingMinutes =
    currentStop?.status === "Arrived" && currentStop?.actual_arrival
      ? Math.max(0, Math.floor((nowMs - new Date(currentStop.actual_arrival).getTime()) / 60000))
      : 0;
  // Tính số phút chờ sau 17:00 cùng ngày (giờ VN UTC+7)
  const after17hMinutes = (() => {
    if (currentStop?.status !== "Arrived" || !currentStop?.actual_arrival) return 0;
    const arrMs = new Date(currentStop.actual_arrival).getTime();
    if (Number.isNaN(arrMs)) return 0;
    const VN_OFFSET = 7 * 3600 * 1000;
    const vnShifted = new Date(arrMs + VN_OFFSET);
    const cutoffUtcMs =
      Date.UTC(
        vnShifted.getUTCFullYear(),
        vnShifted.getUTCMonth(),
        vnShifted.getUTCDate(),
        17,
        0,
        0,
        0,
      ) - VN_OFFSET;
    const billableStart = Math.max(arrMs, cutoffUtcMs);
    return nowMs > billableStart ? Math.ceil((nowMs - billableStart) / 60000) : 0;
  })();

  return (
    <div className="bg-slate-800/90 backdrop-blur-md border border-slate-700/60 rounded-2xl p-3 mb-4 shadow-2xl">
      {/* Header Toolbar: Title on left, Action pills on right */}
      <div className="flex items-center justify-between gap-1 mb-3">
        <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
          <Navigation2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span>Thao tác chuyến xe</span>
        </span>

        {trip.status !== "Completed" && (
          <div className="flex items-center gap-1.5 shrink-0">
            {!executionLock.locked && !isWaitingDriverAccept && (
              <button
                onClick={() => onOpenExtraFee(currentStop)}
                style={{ whiteSpace: "nowrap", flexShrink: 0 }}
                className="text-[10px] font-bold text-amber-300 hover:text-amber-200 flex items-center gap-1 bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 rounded-lg border border-amber-500/35 transition-all shrink-0 active:scale-95 shadow-sm"
                title="Đề xuất phụ phí phát sinh"
              >
                <DollarSign size={11} className="text-amber-400 shrink-0" />
                <span>Đề xuất phí</span>
              </button>
            )}

            <Link
              href={`/driver/incidents?trip_id=${trip.id}`}
              style={{
                backgroundColor: "#dc2626",
                color: "#ffffff",
                border: "1px solid #ef4444",
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: "3.5px",
                padding: "3px 7.5px",
                borderRadius: "8px",
                fontSize: "10px",
                fontWeight: "700",
                boxShadow: "0 2px 6px rgba(220, 38, 38, 0.45)",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
              className="shrink-0 transition-transform active:scale-95 cursor-pointer hover:opacity-90"
              title="Báo cáo sự cố trên đường"
            >
              <AlertTriangle
                size={11}
                color="#ffffff"
                style={{ color: "#ffffff", stroke: "#ffffff" }}
                className="shrink-0"
              />
              <span style={{ color: "#ffffff", fontWeight: "700" }}>
                Báo sự cố
              </span>
            </Link>
          </div>
        )}
      </div>

      {/* Auto vào thực hiện chuỗi 4 bước cho chuyến xe được điều phối */}
      {trip.status !== "Completed" && currentStop && (
        <div className="space-y-3">
          <div className="p-3 bg-slate-900/60 rounded-xl border border-slate-700 flex justify-between items-center">
            <div>
              <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                <span className="text-[10px] text-slate-400 font-bold uppercase">
                  {isReturnStop ? "Chặng trả hàng về kho lưu giữ" : "Điểm dừng tiếp theo"}
                </span>
                <Tag
                  color={isReturnStop ? "warning" : "processing"}
                  className="font-bold text-[10px] m-0 py-0"
                >
                  #{currentStop.sequence}
                </Tag>
                {isReturnStop && (
                  <Tag color="orange" className="font-bold text-[10px] m-0 py-0">
                    TRẢ KHO ALS
                  </Tag>
                )}
              </div>
              <p className="text-white font-bold text-xs">
                {currentStop.location?.name || currentStop.location?.address}
              </p>
            </div>
            <button
              onClick={() =>
                onOpenNavigation(
                  currentStop.location?.address,
                  currentStop.location?.latitude,
                  currentStop.location?.longitude,
                )
              }
              className="p-2.5 bg-blue-600/30 hover:bg-blue-600/50 text-blue-300 rounded-xl border border-blue-500/40"
              title="Mở Google Maps"
            >
              <MapPin size={18} />
            </button>
          </div>

          {/* Khóa thao tác nếu đang có chuyến khác chạy dở hoặc chưa tới trước giờ khởi hành 4 tiếng */}
          {executionLock.locked ? (
            (() => {
              const isParallel = executionLock.reasonType === "PARALLEL_TRIP";
              const countdownText = !isParallel ? executionLock.countdownText : "";

              return (
                <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-slate-700/80 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`p-2 rounded-xl border shrink-0 ${
                          isParallel
                            ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                            : "bg-blue-500/15 border-blue-500/30 text-blue-300"
                        }`}
                      >
                        {isParallel ? <Truck size={16} /> : <Lock size={16} />}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-white text-xs leading-snug">
                          {isParallel
                            ? `Đang có chuyến ${executionLock.blockingTripCode} chưa hoàn thành`
                            : "Chưa tới giờ mở thao tác chuyến xe"}
                        </p>
                        <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                          {isParallel
                            ? "Vui lòng hoàn tất chuyến hiện tại trước khi bắt đầu chuyến này."
                            : "Hệ thống tự động mở thao tác trước giờ khởi hành 4 tiếng."}
                        </p>
                      </div>
                    </div>
                    {countdownText && (
                      <span className="shrink-0 px-2 py-0.5 rounded-full bg-blue-500/20 border border-blue-400/40 text-blue-200 font-bold text-[10px] whitespace-nowrap">
                        {countdownText}
                      </span>
                    )}
                  </div>

                  {!isParallel && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-700/60 text-[11px]">
                      <div className="bg-slate-800/80 rounded-xl px-2.5 py-1.5 border border-slate-700/80">
                        <span className="text-slate-400 block text-[10px]">Giờ khởi hành</span>
                        <b className="text-white">{executionLock.plannedStartText}</b>
                      </div>
                      <div className="bg-blue-950/60 rounded-xl px-2.5 py-1.5 border border-blue-500/30">
                        <span className="text-blue-300 block text-[10px]">Mở khóa lúc</span>
                        <b className="text-blue-100">{executionLock.unlockAtText}</b>
                      </div>
                    </div>
                  )}

                  {isParallel && executionLock.blockingTripId && onSelectTrip && (
                    <button
                      type="button"
                      onClick={() => onSelectTrip(executionLock.blockingTripId)}
                      className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <span>Chuyển tới chuyến {executionLock.blockingTripCode}</span>
                      <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              );
            })()
          ) : isWaitingDriverAccept ? (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/40 space-y-3 text-xs">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 shrink-0">
                  <Truck size={18} />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-amber-200 text-sm leading-snug">
                    Chuyến xe mới — Đợi bạn xác nhận nhận chuyến
                  </p>
                  <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                    Vui lòng kiểm tra thông tin lộ trình và bấm xác nhận bên dưới để <b>bắt đầu chuyến xe</b>. Sau khi xác nhận, đơn hàng sẽ chuyển sang trạng thái <b>Đang vận chuyển</b> và mở chuỗi thao tác 4 bước tại điểm dừng.
                  </p>
                </div>
              </div>
              <Button
                type="primary"
                size="large"
                loading={actionLoading}
                onClick={() => onAcceptTrip?.(trip.id)}
                icon={<CheckCircle size={16} />}
                className="w-full h-11 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-500 border-emerald-500 shadow-lg shadow-emerald-600/30"
              >
                Xác nhận nhận chuyến &amp; Bắt đầu vận chuyển
              </Button>
            </div>
          ) : (
            <>
          {/* 4-Step Progress Stepper (BR-36, Workflow Spec Giai đoạn 3) */}
          <div className="bg-slate-900/60 p-3 rounded-2xl border border-slate-700/80 mb-2">
            <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mb-2 flex justify-between items-center">
              <span>
                Tiến trình điểm dừng #{currentStop.sequence} (Chuỗi 4 bước)
              </span>
              <span className="text-blue-300 font-mono">
                {formatStopStatus(
                  currentStop.status,
                  isPickupStop(currentStop) ? "Pickup" : "Drop-off",
                )}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-center text-[10px] font-bold">
              {/* Step 1: Arrived */}
              <div
                className={`p-2 rounded-xl border transition-all ${
                  currentStop.status !== "Pending"
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                    : "bg-blue-600/30 border-blue-500 text-blue-200 animate-pulse"
                }`}
              >
                <span className="block text-xs mb-0.5">
                  {currentStop.status !== "Pending" ? "✓" : "1"}
                </span>
                <span>Đã đến</span>
              </div>

              {/* Step 2: Loading Started */}
              <div
                className={`p-2 rounded-xl border transition-all ${
                  ["Loading Started", "Loading Done", "Done"].includes(
                    currentStop.status,
                  )
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                    : currentStop.status === "Arrived"
                      ? "bg-blue-600/30 border-blue-500 text-blue-200 animate-pulse"
                      : "bg-slate-800 border-slate-700 text-slate-500"
                }`}
              >
                <span className="block text-xs mb-0.5">
                  {["Loading Started", "Loading Done", "Done"].includes(
                    currentStop.status,
                  )
                    ? "✓"
                    : "2"}
                </span>
                <span>Bắt đầu</span>
              </div>

              {/* Step 3: Loading Done */}
              <div
                className={`p-2 rounded-xl border transition-all ${
                  ["Loading Done", "Done"].includes(currentStop.status)
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                    : currentStop.status === "Loading Started"
                      ? "bg-blue-600/30 border-blue-500 text-blue-200 animate-pulse"
                      : "bg-slate-800 border-slate-700 text-slate-500"
                }`}
              >
                <span className="block text-xs mb-0.5">
                  {["Loading Done", "Done"].includes(currentStop.status)
                    ? "✓"
                    : "3"}
                </span>
                <span>
                  {isPickupStop(currentStop) ? "Bốc/Chì" : "Dỡ/POD"}
                </span>
              </div>

              {/* Step 4: Left */}
              <div
                className={`p-2 rounded-xl border transition-all ${
                  currentStop.status === "Done"
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                    : currentStop.status === "Loading Done"
                      ? "bg-blue-600/30 border-blue-500 text-blue-200 animate-pulse"
                      : "bg-slate-800 border-slate-700 text-slate-500"
                }`}
              >
                <span className="block text-xs mb-0.5">
                  {currentStop.status === "Done" ? "✓" : "4"}
                </span>
                <span>Rời đi</span>
              </div>
            </div>
          </div>

          {/* Step 1: If Pending -> Arrive Button */}
          {currentStop.status === "Pending" && (
            <Button
              type="primary"
              size="large"
              loading={actionLoading}
              onClick={() => onArriveStop(trip.id, currentStop.id)}
              className="w-full !bg-emerald-600 hover:!bg-emerald-500 !border-none font-bold rounded-xl h-auto py-2.5 shadow-lg shadow-emerald-600/25 flex items-center justify-center text-center !text-white"
            >
              <div className="flex flex-col items-center justify-center w-full leading-tight">
                <span className="text-xs font-black flex items-center gap-1.5">
                  <MapPin size={15} /> BƯỚC 1: ĐÃ ĐẾN NƠI
                </span>
                <span className="text-[10px] font-normal opacity-85">
                  Ghi nhận mốc giờ thực tế
                </span>
              </div>
            </Button>
          )}

          {/* Step 2: If Arrived -> Bắt đầu bốc / dỡ (Loading Started) + Chờ thông quan / Chờ giao tại kho khách */}
          {currentStop.status === "Arrived" && (
            <div className="space-y-2.5">
              {isPickupStop(currentStop) && isOrderCustomsHold ? (
                <div className="p-3.5 rounded-2xl bg-amber-600 border border-amber-700 text-white space-y-1.5 text-xs shadow-md">
                  <div className="font-black text-white flex items-center gap-1.5">
                    <AlertTriangle size={15} className="shrink-0 text-amber-100" />
                    <span>ĐANG CHỜ THÔNG QUAN TẠI ĐIỂM LẤY HÀNG</span>
                  </div>
                  <p className="text-[11px] text-amber-50 leading-relaxed m-0">
                    Xe và tài xế chờ tại điểm lấy hàng cho đến khi hoàn tất thông quan. Miễn phí chờ đến <b>17:00</b> cùng ngày; sau 17:00 sẽ tính phí chờ theo hợp đồng &amp; phụ cấp tài xế. Hệ thống sẽ mở khóa bốc hàng ngay khi Điều phối viên xác nhận thông quan xong.
                  </p>
                  {currentStop.actual_arrival && (
                    <div className="pt-1 flex items-center justify-between text-[11px] border-t border-amber-500/50 text-amber-50">
                      <span>{after17hMinutes > 0 ? "Thời gian chờ sau 17:00:" : "Tổng thời gian chờ (miễn phí tới 17:00):"}</span>
                      <b className="font-mono">{after17hMinutes > 0 ? `${after17hMinutes} phút` : `${waitingMinutes} phút`}</b>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {isDropoffStop(currentStop) && isOrderDeliveryWaiting && (
                    <div className="p-3.5 rounded-2xl bg-amber-600 border border-amber-700 text-white space-y-1.5 text-xs shadow-md">
                      <div className="font-black text-white flex items-center gap-1.5">
                        <Clock size={15} className="shrink-0 text-amber-100" />
                        <span>XE ĐANG CHỜ GIAO TẠI KHO KHÁCH</span>
                      </div>
                      <p className="text-[11px] text-amber-50 leading-relaxed m-0">
                        Để xe tại kho khách chờ đến khi khách nhận hàng. Miễn phí chờ đến <b>17:00</b> cùng ngày; sau 17:00 tính phí chờ &amp; phụ cấp tài xế nghỉ gần đó cho khách. Khi khách sẵn sàng, bấm <b>Bắt đầu dỡ hàng</b> bên dưới.
                      </p>
                    </div>
                  )}

                  {!isReturnStop && currentStop.actual_arrival && (
                    <div
                      className={`px-3 py-2 rounded-xl border text-[11px] flex items-center justify-between shadow-sm ${
                        after17hMinutes > 0
                          ? "bg-red-600 border-red-700 text-white font-bold"
                          : "bg-slate-700 border-slate-600 text-white"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 font-semibold">
                        <Clock size={13} />
                        {after17hMinutes > 0
                          ? "Đã quá 17:00 — Tính phí chờ ngoài giờ"
                          : "Thời gian chờ (miễn phí đến 17:00)"}
                      </span>
                      <b className="font-mono">
                        {after17hMinutes > 0 ? `+${after17hMinutes}p sau 17h` : `${waitingMinutes} phút`}
                      </b>
                    </div>
                  )}

                  <Button
                    type="primary"
                    size="large"
                    loading={actionLoading}
                    onClick={() => onStartLoading(trip.id, currentStop.id)}
                    className="w-full !bg-emerald-600 hover:!bg-emerald-500 !border-none rounded-xl h-auto py-2.5 shadow-lg shadow-emerald-600/25 flex items-center justify-center text-center !text-white"
                  >
                    <div className="flex flex-col items-center justify-center w-full leading-tight">
                      <span className="text-xs font-black flex items-center gap-1.5">
                        <Clock size={15} />{" "}
                        {isOrderDeliveryWaiting
                          ? "BƯỚC 2: KHÁCH ĐÃ NHẬN — BẮT ĐẦU DỠ HÀNG"
                          : isReturnStop
                            ? "BƯỚC 2: BẮT ĐẦU HẠ HÀNG VÀO KHO"
                            : "BƯỚC 2: BẮT ĐẦU BỐC / DỠ"}
                      </span>
                      <span className="text-[10px] font-normal opacity-85">
                        {isOrderDeliveryWaiting
                          ? "Tiếp tục dỡ hàng & chụp ảnh giao hàng tại kho khách"
                          : isReturnStop
                            ? "Xác nhận bắt đầu dỡ hàng lưu kho ALS"
                            : "Xác nhận bắt đầu bốc dỡ"}
                      </span>
                    </div>
                  </Button>

                  {isPickupStop(currentStop) && onOpenCustomsHoldModal && (
                    <Button
                      size="middle"
                      disabled={actionLoading}
                      onClick={() => onOpenCustomsHoldModal(currentStop)}
                      className="w-full !bg-amber-600 hover:!bg-amber-500 !border-amber-700 !text-white font-bold rounded-xl h-auto py-2.5 text-xs flex items-center justify-center gap-1.5 shadow-md"
                    >
                      <AlertTriangle size={14} />
                      <span>Hàng chưa được thông quan (Chờ tại điểm lấy)</span>
                    </Button>
                  )}

                  {isDropoffStop(currentStop) && !isReturnStop && !isOrderDeliveryWaiting && onOpenRefusalModal && (
                    <Button
                      danger
                      type="primary"
                      size="middle"
                      disabled={actionLoading}
                      onClick={() => onOpenRefusalModal(currentStop)}
                      className="w-full !bg-amber-600 hover:!bg-amber-500 !border-amber-700 !text-white font-bold rounded-xl h-auto py-2.5 text-xs flex items-center justify-center gap-1.5 shadow-md"
                    >
                      <AlertTriangle size={14} />
                      <span>Khách chưa nhận được hàng (Lưu xe chờ tại kho khách)</span>
                    </Button>
                  )}
                </>
              )}
            </div>
          )}

          {/* Step 3: If Loading Started & Pickup -> Bốc hàng & Niêm chì Modal */}
          {currentStop.status === "Loading Started" &&
            isPickupStop(currentStop) && (
              <Button
                type="primary"
                size="large"
                onClick={() => onOpenSealModal(currentStop)}
                className="w-full !bg-emerald-600 hover:!bg-emerald-500 !border-none rounded-xl h-auto py-2.5 shadow-lg shadow-emerald-600/25 flex items-center justify-center text-center !text-white"
              >
                <div className="flex flex-col items-center justify-center w-full leading-tight">
                  <span className="text-xs font-black flex items-center gap-1.5">
                    <Camera size={15} /> BƯỚC 3: BỐC HÀNG & ẢNH CHÌ
                  </span>
                  <span className="text-[10px] font-normal opacity-85">
                    Chụp ảnh seal & xác nhận số lượng
                  </span>
                </div>
              </Button>
            )}

          {/* Step 3: If Loading Started & Drop-off -> Giao hàng & POD Modal (hoặc Hạ hàng lưu kho ALS) */}
          {currentStop.status === "Loading Started" &&
            isDropoffStop(currentStop) && (
              <Button
                type="primary"
                size="large"
                onClick={() => onOpenPodModal(currentStop)}
                className="w-full !bg-emerald-600 hover:!bg-emerald-500 !border-none rounded-xl h-auto py-2.5 shadow-lg shadow-emerald-600/25 flex items-center justify-center text-center !text-white"
              >
                <div className="flex flex-col items-center justify-center w-full leading-tight">
                  <span className="text-xs font-black flex items-center gap-1.5">
                    <Camera size={15} />{" "}
                    {isReturnStop
                      ? "BƯỚC 3: HẠ HÀNG & CHỤP ẢNH LƯU KHO ALS"
                      : "BƯỚC 3: GIAO HÀNG & POD"}
                  </span>
                  <span className="text-[10px] font-normal opacity-85">
                    {isReturnStop
                      ? "Chụp ảnh hàng đã dỡ xuống kho lưu giữ để hoàn tất chuyến"
                      : "Chụp ảnh biên bản giao nhận & bàn giao"}
                  </span>
                </div>
              </Button>
            )}

          {/* Khi điểm giao đã báo từ chối (Done) nhưng chuyến chưa xong -> chờ Điều phối chỉ định Kho ALS */}
          {currentStop.status === "Done" && trip.status !== "Completed" && (
            <div className="p-3.5 rounded-2xl bg-amber-600 border border-amber-700 text-white space-y-1.5 text-xs shadow-md">
              <div className="font-black text-white flex items-center gap-1.5">
                <AlertTriangle size={15} className="shrink-0 text-amber-100" />
                <span>ĐANG CHỜ ĐIỀU PHỐI CHỈ ĐỊNH KHO ALS TRẢ HÀNG</span>
              </div>
              <p className="text-[11px] text-amber-50 leading-relaxed m-0">
                Báo cáo từ chối nhận hàng đã được gửi. Ngay khi Điều phối viên chọn Kho ALS, chặng <b>Trả hàng về Kho ALS</b> sẽ tự động xuất hiện để bạn di chuyển về kho dỡ hàng và chụp ảnh minh chứng.
              </p>
            </div>
          )}

          {/* Step 4: If Loading Done -> Rời khỏi điểm dừng (Left) */}
          {currentStop.status === "Loading Done" && (
            <Button
              type="primary"
              size="large"
              loading={actionLoading}
              onClick={() => onLeftStop(trip.id, currentStop.id)}
              className="w-full !bg-emerald-600 hover:!bg-emerald-500 !border-none rounded-xl h-auto py-2.5 shadow-lg shadow-emerald-600/25 flex items-center justify-center text-center !text-white"
            >
              <div className="flex flex-col items-center justify-center w-full leading-tight">
                <span className="text-xs font-black flex items-center gap-1.5">
                  <CheckCircle size={15} /> BƯỚC 4: RỜI ĐI (LEFT)
                </span>
                <span className="text-[10px] font-normal opacity-85">
                  Tiếp tục lộ trình
                </span>
              </div>
            </Button>
          )}
            </>
          )}
        </div>
      )}

      {/* Case 3: Completed */}
      {trip.status === "Completed" && (
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-center">
          <CheckCircle className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
          <p className="text-sm text-emerald-200 font-bold">
            Chúc mừng! Bạn đã hoàn thành toàn bộ chuyến xe.
          </p>
          <p className="text-xs text-slate-400 mt-1">
            Xe và hồ sơ tài xế đã được giải phóng về trạng thái sẵn sàng.
          </p>
          <Button
            type="primary"
            onClick={onCompleteReset}
            className="mt-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl h-10 px-6 shadow-lg shadow-emerald-600/30"
          >
            Hoàn tất & Sẵn sàng nhận chuyến mới
          </Button>
        </div>
      )}
    </div>
  );
}
