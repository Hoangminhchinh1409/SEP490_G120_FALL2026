"use client";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Button, App, Spin, Modal, Input, Upload } from "antd";
import { Package, Camera } from "lucide-react";
import { uploadApi } from "../../api/uploadApi";
import dayjs from "dayjs";
import { driverApi } from "../../api/driverApi";
import {
  cacheTripDocuments,
  getCachedTripDocuments,
} from "../../utils/offlineQueue";
import DriverTopBannerSection from "./dashboard/DriverTopBannerSection";
import DriverUpcomingTripsSection from "./dashboard/DriverUpcomingTripsSection";
import DriverTripDetailsSection from "./dashboard/DriverTripDetailsSection";
import DriverActiveStopSection from "./dashboard/DriverActiveStopSection";
import DriverDashboardModals from "./dashboard/DriverDashboardModals";
import LoadPlan3DModal from "../../components/dispatcher/loadPlan/LoadPlan3DModal";
import { getMondayOfWeek } from "./dashboard/driverDashboardHelpers";
import { useDriverDashboardActions } from "./dashboard/useDriverDashboardActions";

export default function DriverDashboard() {
  const { message } = App.useApp();
  const [isOffline, setIsOffline] = useState(() => {
    if (typeof window !== "undefined" && typeof navigator !== "undefined") {
      return !navigator.onLine;
    }
    return false;
  });
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(null);
  const [tripData, setTripData] = useState(null);
  const [selectedTripId, setSelectedTripId] = useState(null);
  const [tripWeekOffset, setTripWeekOffset] = useState(0);
  const [actionLoading, setActionLoading] = useState(false);

  // Modals
  const [acceptModalOpen, setAcceptModalOpen] = useState(false);
  const [sealModalOpen, setSealModalOpen] = useState(false);
  const [podModalOpen, setPodModalOpen] = useState(false);
  const [refusalModalOpen, setRefusalModalOpen] = useState(false);
  const [customsHoldModalOpen, setCustomsHoldModalOpen] = useState(false);
  const [customsHoldReason, setCustomsHoldReason] = useState(
    "Hàng chưa hoàn tất thông quan tại điểm lấy hàng, kho chưa cho phép xuất bãi.",
  );
  const [customsHoldPhoto, setCustomsHoldPhoto] = useState("");
  const [extraFeeModalOpen, setExtraFeeModalOpen] = useState(false);
  const [docsModalOpen, setDocsModalOpen] = useState(false);
  const [loadPlanModalOpen, setLoadPlanModalOpen] = useState(false);
  const [activeStopTarget, setActiveStopTarget] = useState(null);

  // Form Inputs for Pickup (BR-11, BR-33)
  const [cargoPhotoUrl, setCargoPhotoUrl] = useState("");
  const [loadedCargoPhotoUrl, setLoadedCargoPhotoUrl] = useState("");
  const [sealPhotoUrl, setSealPhotoUrl] = useState("");
  const [sealNumber, setSealNumber] = useState("");
  const [loadedPackages, setLoadedPackages] = useState(null);
  const [loadedWeight, setLoadedWeight] = useState(null);

  // Form Inputs for POD & Delivery (BR-12)
  const [podPhotoUrl, setPodPhotoUrl] = useState("");
  const [cutSealPhotoUrl, setCutSealPhotoUrl] = useState("");
  const [unloadedCargoPhotoUrl, setUnloadedCargoPhotoUrl] = useState("");
  const [receiverName, setReceiverName] = useState("");
  const [docsHandedOver, setDocsHandedOver] = useState(true);
  const [deliveredPackages, setDeliveredPackages] = useState(null);

  // Form Inputs for Customer Refusal (BR-57)
  const [refusalReason, setRefusalReason] = useState("");
  const [refusalCargoPhoto, setRefusalCargoPhoto] = useState("");
  const [refusalNote, setRefusalNote] = useState("");

  // Form Inputs for Extra Fee (BR-30)
  const [feeType, setFeeType] = useState("Bốc xếp thêm");
  const [feeAmount, setFeeAmount] = useState(200000);
  const [feeReason, setFeeReason] = useState("");
  const [feePhotoUrl, setFeePhotoUrl] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const paramId = params.get("tripId");
      if (paramId) {
        setTimeout(() => {
          setSelectedTripId(Number(paramId));
        }, 0);
        window.history.replaceState(null, "", window.location.pathname);
      }
    }
  }, []);

  const [lastFetchedAtMs, setLastFetchedAtMs] = useState(() => Date.now());
  const drivingHours = tripData?.drivingHours || profile?.drivingHours;

  const restDeadlineText = useMemo(() => {
    const leftHours = Number(drivingHours?.continuous_hours_left);
    const leftMinutes = Number.isFinite(leftHours)
      ? Math.max(0, Math.round(leftHours * 60))
      : 0;
    const d = new Date(lastFetchedAtMs + leftMinutes * 60000);
    return d.toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }, [drivingHours?.continuous_hours_left, lastFetchedAtMs]);

  // 1. Tải dữ liệu chuyến xe hiện tại & hồ sơ tài xế
  const fetchDashboardData = useCallback(async () => {
    try {
      const [profileRes, activeTripRes] = await Promise.allSettled([
        driverApi.getMyProfile(),
        driverApi.getActiveTrip(),
      ]);
      setLastFetchedAtMs(Date.now());

      if (profileRes.status === "fulfilled") {
        setProfile(profileRes.value.profile || profileRes.value);
      }

      if (activeTripRes.status === "fulfilled") {
        if (activeTripRes.value?.trip) {
          setTripData(activeTripRes.value);
          // Lưu cache chứng từ chuyến xe ngoại tuyến (Mục 6781) theo cả trip.id và key "active"
          await Promise.all([
            cacheTripDocuments(
              activeTripRes.value.trip.id,
              activeTripRes.value,
            ),
            cacheTripDocuments("active", activeTripRes.value),
          ]);
        } else if (!isOffline) {
          // Khi server trả về không có chuyến xe nào đang hoạt động
          setTripData((prev) => {
            // Giữ lại giao diện chúc mừng hoàn tất chuyến xe nếu chuyến vừa kết thúc trong phiên
            if (prev?.trip?.status === "Completed") return prev;
            return activeTripRes.value || { hasActiveTrip: false, trip: null };
          });
        }
      } else if (isOffline) {
        // Nếu ngoại tuyến và không lấy được từ server -> Đọc từ cache
        const cached = await getCachedTripDocuments("active");
        if (cached) {
          setTripData(cached);
        }
      }
    } catch (err) {
      console.error("fetchDashboardData error:", err);
    } finally {
      setLoading(false);
    }
  }, [isOffline]);

  // 2. Lắng nghe trạng thái Online / Offline & Tự động đồng bộ (BR-27)
  useEffect(() => {
    const initTimer = setTimeout(() => {
      void fetchDashboardData();
    }, 0);

    const handleOnline = async () => {
      setIsOffline(false);
      message.success(
        "Đã kết nối lại Internet. Đang tự động đồng bộ dữ liệu...",
      );
      try {
        const syncRes = await driverApi.syncPendingQueue();
        if (syncRes && syncRes.syncedCount > 0) {
          message.success(
            `Đã đồng bộ thành công ${syncRes.syncedCount} tác vụ lên máy chủ!`,
          );
        }
      } catch (e) {
        console.error("Auto sync failed", e);
      }
      void fetchDashboardData();
    };

    const handleOffline = () => {
      setIsOffline(true);
      message.warning(
        "Mất kết nối Internet. Chế độ ngoại tuyến đã được kích hoạt.",
      );
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      clearTimeout(initTimer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [fetchDashboardData, message]);

  const upcomingTrips =
    tripData?.upcomingTrips || (tripData?.trip ? [tripData.trip] : []);
  const trip =
    (selectedTripId
      ? upcomingTrips.find((t) => t.id === selectedTripId)
      : null) ||
    tripData?.trip ||
    null;
  const currentStop =
    (trip?.stops &&
      trip.stops.find(
        (s) =>
          !["DONE", "COMPLETED"].includes(
            String(s.status || "")
              .trim()
              .toUpperCase(),
          ),
      )) ||
    tripData?.currentStop;
  const stops = trip?.stops || [];
  const truck = trip?.truck;

  // Tự động đồng bộ mỗi 6 giây khi tài xế đang chờ Điều phối mở khóa thông quan hoặc báo khách sẵn sàng nhận hàng
  const isWaitingForDispatcherAction =
    Boolean(trip && trip.status !== "Completed") &&
    (currentStop?.status === "Done" ||
      ["CUSTOMS_HOLD", "DELIVERY_WAITING", "DELIVERED_EXCEPTION"].includes(
        String(currentStop?.order?.status || "").trim().toUpperCase(),
      ));

  useEffect(() => {
    if (!isWaitingForDispatcherAction || isOffline) return;
    const pollTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void fetchDashboardData();
    }, 6000);
    return () => clearInterval(pollTimer);
  }, [isWaitingForDispatcherAction, isOffline, fetchDashboardData]);

  const loadPlanTripData = useMemo(() => {
    if (!trip) return null;
    const orderMap = new Map();
    stops.forEach((s) => {
      const ord = s.order;
      if (!ord) return;
      const key = ord.order_code || ord.id || s.order_id;
      if (!orderMap.has(key)) {
        const cargoList =
          Array.isArray(ord.order_cargos) && ord.order_cargos.length > 0
            ? ord.order_cargos
            : ord.cargos
              ? [ord.cargos]
              : [];
        const weight = cargoList.reduce(
          (sum, c) => sum + Number(c?.actual_weight_kg ?? c?.chargeable_weight_kg ?? 0),
          0,
        );
        const packageCount = cargoList.reduce(
          (sum, c) => sum + Number(c?.quantity ?? 0),
          0,
        );
        orderMap.set(key, {
          order_id: ord.id,
          order_code: ord.order_code,
          status: ord.status,
          customer: ord.receiver_name || "Khách hàng",
          weight,
          package_count: packageCount || 1,
          dropoff: s.location?.name || s.location?.address || "",
          order_cargos: cargoList,
          cargos: cargoList[0] || null,
        });
      }
    });
    const ordersData = Array.from(orderMap.values());
    const totalWeight = ordersData.reduce((sum, o) => sum + Number(o.weight || 0), 0);
    return {
      ...trip,
      trip_code: trip.trip_code,
      plate: truck?.plate_number || "",
      truck_model: truck?.model || "",
      max_payload: truck?.allowed_payload || 2500,
      truck_length_cm: truck?.length_cm,
      truck_width_cm: truck?.width_cm,
      truck_height_cm: truck?.height_cm,
      total_weight: totalWeight,
      orders_count: ordersData.length,
      orders_data: ordersData,
      order: ordersData[0] || null,
    };
  }, [trip, stops, truck]);

  const {
    handleAcceptTrip,
    handleArriveStop,
    handleStartLoading,
    handleLeftStop,
    handleSubmitPickup,
    handleSubmitDelivery,
    handleSubmitRefusal,
    handleSubmitExtraFee,
    handleOpenNavigation,
  } = useDriverDashboardActions({
    message,
    isOffline,
    tripData,
    setTripData,
    selectedTripId,
    currentStop,
    activeStopTarget,
    setActiveStopTarget,
    setActionLoading,
    fetchDashboardData,
    setAcceptModalOpen,
    setSealModalOpen,
    setPodModalOpen,
    setRefusalModalOpen,
    setExtraFeeModalOpen,
    cargoPhotoUrl,
    loadedCargoPhotoUrl,
    sealPhotoUrl,
    sealNumber,
    loadedPackages,
    loadedWeight,
    podPhotoUrl,
    cutSealPhotoUrl,
    unloadedCargoPhotoUrl,
    receiverName,
    docsHandedOver,
    deliveredPackages,
    refusalReason,
    setRefusalReason,
    refusalCargoPhoto,
    refusalNote,
    setRefusalNote,
    feeType,
    setFeeType,
    feeAmount,
    setFeeAmount,
    feeReason,
    setFeeReason,
    feePhotoUrl,
  });

  const handleLogout = () => {
    window.dispatchEvent(new CustomEvent("nexlog:driver-logout"));
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-slate-900 text-slate-200 p-6">
        <Spin size="large" />
        <p className="mt-4 font-semibold text-slate-300">
          Đang tải dữ liệu chuyến xe...
        </p>
      </div>
    );
  }

  const selectedWeekMonday = getMondayOfWeek(dayjs()).add(
    tripWeekOffset,
    "week",
  );
  const selectedWeekSunday = selectedWeekMonday.add(6, "day");
  const weekStartStr = selectedWeekMonday.format("YYYY-MM-DD");
  const weekEndStr = selectedWeekSunday.format("YYYY-MM-DD");
  const weekTitleLabel =
    tripWeekOffset === 0
      ? "Tuần này"
      : tripWeekOffset === 1
        ? "Tuần sau"
        : tripWeekOffset === -1
          ? "Tuần trước"
          : `Tuần ${selectedWeekMonday.format("DD/MM")}`;
  const filteredWeekTrips = upcomingTrips.filter((t) => {
    const rawDate = t.planned_start || t.created_at;
    if (!rawDate) return tripWeekOffset === 0;
    const dStr = dayjs(rawDate).format("YYYY-MM-DD");
    return dStr >= weekStartStr && dStr <= weekEndStr;
  });

  const handleSubmitCustomsHold = async () => {
    if (!trip?.id || !activeStopTarget?.id) return;
    if (!customsHoldReason.trim()) {
      message.error("Vui lòng nhập lý do hàng chưa được thông quan!");
      return;
    }
    try {
      setActionLoading(true);
      const res = await driverApi.reportCustomsHold(trip.id, activeStopTarget.id, {
        reason: customsHoldReason.trim(),
        photo_url: customsHoldPhoto || null,
      });
      message.warning(
        res?.message ||
          "Đã tạm giữ đơn hàng do chưa thông quan và thông báo tới Điều phối viên!",
      );
      setCustomsHoldModalOpen(false);
      setCustomsHoldPhoto("");
      await fetchDashboardData();
    } catch (err) {
      message.error(err?.message || "Không thể gửi báo cáo tắc thông quan");
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="flex-1 font-sans text-slate-100 relative overflow-x-hidden">
      {/* Ambient background glow */}
      <div className="absolute top-0 left-0 right-0 h-96 bg-gradient-to-b from-blue-700/20 via-indigo-900/10 to-transparent pointer-events-none overflow-hidden">
        <div className="absolute -top-20 -right-10 w-72 h-72 bg-blue-500/15 rounded-full blur-3xl"></div>
        <div className="absolute top-0 -left-10 w-64 h-64 bg-indigo-500/15 rounded-full blur-3xl"></div>
      </div>

      <DriverTopBannerSection
        profile={profile}
        drivingHours={drivingHours}
        restDeadlineText={restDeadlineText}
        onRefresh={fetchDashboardData}
        onLogout={handleLogout}
      />

      <div className="w-full px-3.5 relative z-10">
        {!trip ? (
          <div className="bg-slate-800/80 backdrop-blur-md border border-slate-700/60 rounded-3xl p-8 text-center shadow-2xl mt-4">
            <Package className="w-16 h-16 text-slate-500 mx-auto mb-4 opacity-50" />
            <h3 className="text-lg font-bold text-white mb-2">
              Hiện chưa có chuyến xe
            </h3>
            <p className="text-slate-400 text-sm mb-6">
              Bạn đang ở trạng thái sẵn sàng. Khi có chuyến xe mới được phân bổ,
              thông tin sẽ xuất hiện ngay tại đây.
            </p>
            <Button
              type="primary"
              onClick={fetchDashboardData}
              className="bg-blue-600 font-bold rounded-xl h-11 px-6 shadow-lg shadow-blue-600/30"
            >
              Kiểm tra lại
            </Button>
          </div>
        ) : (
          <>
            <DriverUpcomingTripsSection
              upcomingTrips={upcomingTrips}
              selectedTrip={trip}
              setSelectedTripId={setSelectedTripId}
              setTripWeekOffset={setTripWeekOffset}
              weekTitleLabel={weekTitleLabel}
              selectedWeekMonday={selectedWeekMonday}
              selectedWeekSunday={selectedWeekSunday}
              filteredWeekTrips={filteredWeekTrips}
            />

            <DriverTripDetailsSection
              trip={trip}
              stops={stops}
              truck={truck}
              message={message}
              onOpenDocs={() => setDocsModalOpen(true)}
              onOpenLoadPlan={() => setLoadPlanModalOpen(true)}
              onGpsSynced={(res) => {
                if (res?.drivingHours) {
                  setLastFetchedAtMs(Date.now());
                  setTripData((prev) =>
                    prev ? { ...prev, drivingHours: res.drivingHours } : prev
                  );
                }
              }}
            />

            <DriverActiveStopSection
              trip={trip}
              allTrips={upcomingTrips}
              onSelectTrip={(id) => setSelectedTripId(id)}
              currentStop={currentStop}
              actionLoading={actionLoading}
              onOpenExtraFee={(stop) => {
                setActiveStopTarget(stop);
                setExtraFeeModalOpen(true);
              }}
              onOpenNavigation={handleOpenNavigation}
              onArriveStop={handleArriveStop}
              onStartLoading={handleStartLoading}
              onOpenSealModal={(stop) => {
                setActiveStopTarget(stop);
                setSealModalOpen(true);
              }}
              onOpenPodModal={(stop) => {
                setActiveStopTarget(stop);
                setPodModalOpen(true);
              }}
              onOpenRefusalModal={(stop) => {
                setActiveStopTarget(stop);
                setRefusalModalOpen(true);
              }}
              onOpenCustomsHoldModal={(stop) => {
                setActiveStopTarget(stop);
                setCustomsHoldModalOpen(true);
              }}
              onLeftStop={handleLeftStop}
              onAcceptTrip={() => setAcceptModalOpen(true)}
              onCompleteReset={() => {
                setSelectedTripId(null);
                setTripData({ hasActiveTrip: false, trip: null });
                fetchDashboardData();
              }}
            />
          </>
        )}
      </div>

      <DriverDashboardModals
        trip={trip}
        tripData={tripData}
        stops={stops}
        truck={truck}
        activeStopTarget={activeStopTarget}
        actionLoading={actionLoading}
        acceptModalOpen={acceptModalOpen}
        setAcceptModalOpen={setAcceptModalOpen}
        handleAcceptTrip={handleAcceptTrip}
        sealModalOpen={sealModalOpen}
        setSealModalOpen={setSealModalOpen}
        handleSubmitPickup={handleSubmitPickup}
        cargoPhotoUrl={cargoPhotoUrl}
        setCargoPhotoUrl={setCargoPhotoUrl}
        loadedCargoPhotoUrl={loadedCargoPhotoUrl}
        setLoadedCargoPhotoUrl={setLoadedCargoPhotoUrl}
        sealPhotoUrl={sealPhotoUrl}
        setSealPhotoUrl={setSealPhotoUrl}
        sealNumber={sealNumber}
        setSealNumber={setSealNumber}
        loadedPackages={loadedPackages}
        setLoadedPackages={setLoadedPackages}
        loadedWeight={loadedWeight}
        setLoadedWeight={setLoadedWeight}
        podModalOpen={podModalOpen}
        setPodModalOpen={setPodModalOpen}
        handleSubmitDelivery={handleSubmitDelivery}
        podPhotoUrl={podPhotoUrl}
        setPodPhotoUrl={setPodPhotoUrl}
        cutSealPhotoUrl={cutSealPhotoUrl}
        setCutSealPhotoUrl={setCutSealPhotoUrl}
        unloadedCargoPhotoUrl={unloadedCargoPhotoUrl}
        setUnloadedCargoPhotoUrl={setUnloadedCargoPhotoUrl}
        receiverName={receiverName}
        setReceiverName={setReceiverName}
        deliveredPackages={deliveredPackages}
        setDeliveredPackages={setDeliveredPackages}
        docsHandedOver={docsHandedOver}
        setDocsHandedOver={setDocsHandedOver}
        refusalModalOpen={refusalModalOpen}
        setRefusalModalOpen={setRefusalModalOpen}
        handleSubmitRefusal={handleSubmitRefusal}
        refusalReason={refusalReason}
        setRefusalReason={setRefusalReason}
        refusalCargoPhoto={refusalCargoPhoto}
        setRefusalCargoPhoto={setRefusalCargoPhoto}
        refusalNote={refusalNote}
        setRefusalNote={setRefusalNote}
        extraFeeModalOpen={extraFeeModalOpen}
        setExtraFeeModalOpen={setExtraFeeModalOpen}
        handleSubmitExtraFee={handleSubmitExtraFee}
        feeType={feeType}
        setFeeType={setFeeType}
        feeAmount={feeAmount}
        setFeeAmount={setFeeAmount}
        feeReason={feeReason}
        setFeeReason={setFeeReason}
        feePhotoUrl={feePhotoUrl}
        setFeePhotoUrl={setFeePhotoUrl}
        docsModalOpen={docsModalOpen}
        setDocsModalOpen={setDocsModalOpen}
      />

      <Modal
        centered
        open={customsHoldModalOpen}
        onCancel={() => setCustomsHoldModalOpen(false)}
        title={<span className="font-bold text-slate-900">Báo hàng chưa thông quan</span>}
        styles={{
          content: { backgroundColor: "#ffffff", color: "#0f172a", borderRadius: 16 },
          header: { backgroundColor: "#ffffff", borderBottom: "1px solid #e2e8f0" },
          body: { backgroundColor: "#ffffff", color: "#0f172a" },
          footer: { backgroundColor: "#ffffff" },
        }}
        okText="Gửi báo cáo & Tạm giữ đơn"
        cancelText="Đóng"
        confirmLoading={actionLoading}
        okButtonProps={{ className: "!bg-amber-600 hover:!bg-amber-500 !border-none !rounded-xl !font-bold !text-white" }}
        cancelButtonProps={{ className: "!rounded-xl !text-slate-700 !border-slate-300" }}
        onOk={handleSubmitCustomsHold}
      >
        <div className="space-y-3 py-2 text-xs text-slate-800">
          <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 font-medium">
            Xe và tài xế sẽ <b>chờ tại điểm lấy hàng</b> cho đến khi hoàn tất thông quan (miễn phí chờ đến <b>17:00</b> cùng ngày; sau 17:00 tính phí chờ theo hợp đồng &amp; phụ cấp tài xế). Điều phối viên sẽ nhận thông báo ngay để liên hệ khách bổ sung chứng từ.
          </div>
          <div>
            <label className="font-bold text-slate-900 block mb-1">
              Lý do chưa thông quan (*)
            </label>
            <Input.TextArea
              rows={3}
              value={customsHoldReason}
              onChange={(e) => setCustomsHoldReason(e.target.value)}
              style={{ backgroundColor: "#ffffff", color: "#0f172a", borderColor: "#cbd5e1" }}
              placeholder="VD: Sai mã HS trên tờ khai, thiếu lệnh giao hàng (D/O), kho chưa cho xuất bãi..."
            />
          </div>
          <div>
            <label className="font-bold text-slate-900 block mb-1">
              Ảnh hiện trường / biên bản tại kho (Tùy chọn)
            </label>
            <Upload
              listType="picture-card"
              maxCount={1}
              accept="image/*"
              fileList={
                customsHoldPhoto
                  ? [{ uid: "-1", name: "customs_hold.jpg", status: "done", url: customsHoldPhoto }]
                  : []
              }
              onRemove={() => setCustomsHoldPhoto("")}
              customRequest={async ({ file, onSuccess, onError }) => {
                try {
                  const uploaded = await uploadApi.uploadToCloudinary(file, "nexlog/driver/customs_hold");
                  setCustomsHoldPhoto(uploaded.url);
                  onSuccess?.({ url: uploaded.url });
                  message.success("Đã tải ảnh hiện trường lên.");
                } catch (err) {
                  message.error(err?.message || "Lỗi tải ảnh");
                  onError?.(err);
                }
              }}
            >
              {!customsHoldPhoto && (
                <div className="flex flex-col items-center text-slate-600">
                  <Camera size={16} />
                  <span className="text-[10px] mt-1 font-medium">Chụp ảnh</span>
                </div>
              )}
            </Upload>
          </div>
        </div>
      </Modal>

      {loadPlanModalOpen && loadPlanTripData && (
        <LoadPlan3DModal
          open={loadPlanModalOpen}
          trip={loadPlanTripData}
          onClose={() => setLoadPlanModalOpen(false)}
        />
      )}
    </div>
  );
}
