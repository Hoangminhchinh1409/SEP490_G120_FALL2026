import { driverApi, queueOfflineAction } from "../../../api/driverApi";
import {
  applyTripStatePatch,
  createClientActionId,
  getActiveDisplayedTrip,
  getCurrentGps,
} from "./driverDashboardHelpers";

export function useDriverDashboardActions({
  message, isOffline, tripData, setTripData, selectedTripId, currentStop,
  activeStopTarget, setActiveStopTarget, setActionLoading, fetchDashboardData,
  setAcceptModalOpen, setSealModalOpen, setPodModalOpen, setRefusalModalOpen, setExtraFeeModalOpen,
  cargoPhotoUrl, loadedCargoPhotoUrl, sealPhotoUrl, sealNumber, loadedPackages, loadedWeight,
  podPhotoUrl, cutSealPhotoUrl, unloadedCargoPhotoUrl, receiverName, docsHandedOver, deliveredPackages,
  refusalReason, setRefusalReason, refusalCargoPhoto, refusalNote, setRefusalNote,
  feeType, setFeeType, feeAmount, setFeeAmount, feeReason, setFeeReason, feePhotoUrl,
}) {
  const getDisplayedTrip = () =>
    getActiveDisplayedTrip(tripData, selectedTripId);

  const patchTripState = (targetTripId, tripUpdater, stopUpdater) => {
    setTripData((prev) =>
      applyTripStatePatch(prev, targetTripId, tripUpdater, stopUpdater),
    );
  };

  // 3. Workflow Action: Nhận Chuyến Xe (MSG17, BR-09)
  const handleAcceptTrip = async (tripId) => {
    try {
      setActionLoading(true);
      const clientActionId = createClientActionId();

      if (isOffline) {
        await queueOfflineAction({
          type: "ACCEPT_TRIP",
          tripId,
          payload: { clientActionId, phoneTime: new Date().toISOString() },
        });
        message.info("Đã ghi nhận nhận chuyến xe (Ngoại tuyến).");
        patchTripState(
          tripId,
          (t) => ({ ...t, status: "In Progress" }),
          (prev, nextMain) => {
            const firstStop =
              (nextMain?.stops || []).find((s) => s.status !== "Done") ||
              nextMain?.stops?.[0] ||
              null;
            return prev.currentStop || firstStop;
          },
        );
      } else {
        const res = await driverApi.acceptTrip(tripId, { clientActionId });
        message.success(res.message || "Đã nhận chuyến xe thành công!");
        await fetchDashboardData();
      }
      setAcceptModalOpen(false);
    } catch (err) {
      message.error(err.message || "Không thể nhận chuyến xe");
    } finally {
      setActionLoading(false);
    }
  };

  // 4. Workflow Action: Báo Đến Điểm Dừng (BR-36)
  const handleArriveStop = async (tripId, stopId) => {
    try {
      setActionLoading(true);
      const coords = await getCurrentGps();
      const clientActionId = createClientActionId();

      if (isOffline) {
        await queueOfflineAction({
          type: "ARRIVE_STOP",
          tripId,
          stopId,
          payload: {
            ...coords,
            clientActionId,
            phoneTime: new Date().toISOString(),
          },
        });
        message.info("Đã ghi nhận đến điểm dừng (Ngoại tuyến).");
        const nowIso = new Date().toISOString();
        patchTripState(
          tripId,
          (t) => ({
            ...t,
            status: "In Progress",
            stops: (t.stops || []).map((s) =>
              s.id === stopId
                ? { ...s, status: "Arrived", actual_arrival: nowIso }
                : s,
            ),
          }),
          (prev) => ({
            ...(prev.currentStop || {}),
            status: "Arrived",
            actual_arrival: nowIso,
          }),
        );
      } else {
        const res = await driverApi.arriveStop(tripId, stopId, {
          ...coords,
          clientActionId,
        });
        if (res.isOutsideRadius) {
          message.warning(
            "Đã ghi nhận đến nơi. Cảnh báo: Tọa độ ngoài bán kính cho phép!",
          );
        } else {
          message.success("Đã ghi nhận đến điểm dừng!");
        }
        await fetchDashboardData();
      }
    } catch (err) {
      message.error(err.message || "Không thể cập nhật đến nơi");
    } finally {
      setActionLoading(false);
    }
  };

  // 4b. Workflow Action: Bắt đầu bốc/dỡ hàng (Loading Started - BR-30, BR-36)
  const handleStartLoading = async (tripId, stopId) => {
    try {
      setActionLoading(true);
      const coords = await getCurrentGps();
      const clientActionId = createClientActionId();

      if (isOffline) {
        await queueOfflineAction({
          type: "RECORD_STOP_EVENT",
          tripId,
          stopId,
          payload: {
            eventType: "Loading Started",
            ...coords,
            clientActionId,
            phoneTime: new Date().toISOString(),
          },
        });
        message.info("Đã ghi nhận bắt đầu bốc/dỡ (Ngoại tuyến).");
        patchTripState(
          tripId,
          (t) => ({
            ...t,
            stops: (t.stops || []).map((s) =>
              s.id === stopId ? { ...s, status: "Loading Started" } : s,
            ),
          }),
          (prev) => ({
            ...(prev.currentStop || {}),
            status: "Loading Started",
          }),
        );
      } else {
        const res = await driverApi.recordStopEvent(tripId, stopId, {
          eventType: "Loading Started",
          ...coords,
          clientActionId,
        });

        if (res.suggestedWaitingFee && res.suggestedWaitingFee > 0) {
          const billableMins = res.billableWaitingMinutes || res.waitingMinutes || 0;
          message.warning(
            `Thời gian chờ sau 17:00 là ${billableMins} phút. Gợi ý phí chờ theo hợp đồng: ${res.suggestedWaitingFee.toLocaleString("vi-VN")} đ`,
          );
          setFeeType("WAITING");
          setFeeAmount(res.suggestedWaitingFee);
          setFeeReason(
            `Phí chờ ngoài giờ sau 17:00 (${billableMins} phút) tại điểm dừng #${currentStop?.sequence || ""}`,
          );
          setActiveStopTarget(currentStop);
          setExtraFeeModalOpen(true);
        } else {
          message.success(
            `Đã bắt đầu bốc/dỡ hàng. Thời gian chờ: ${res.waitingMinutes || 0} phút (trong khung miễn phí đến 17:00).`,
          );
        }
        await fetchDashboardData();
      }
    } catch (err) {
      message.error(err.message || "Không thể cập nhật bắt đầu bốc/dỡ");
    } finally {
      setActionLoading(false);
    }
  };

  // 4c. Workflow Action: Rời khỏi điểm dừng (Left - BR-36)
  const handleLeftStop = async (tripId, stopId) => {
    try {
      setActionLoading(true);
      const coords = await getCurrentGps();
      const clientActionId = createClientActionId();

      if (isOffline) {
        await queueOfflineAction({
          type: "RECORD_STOP_EVENT",
          tripId,
          stopId,
          payload: {
            eventType: "Left",
            ...coords,
            clientActionId,
            phoneTime: new Date().toISOString(),
          },
        });
        message.info("Đã ghi nhận rời đi (Ngoại tuyến).");
        patchTripState(
          tripId,
          (t) => {
            const updatedStops = (t.stops || []).map((s) =>
              s.id === stopId ? { ...s, status: "Done" } : s,
            );
            const hasMore = updatedStops.some((s) => s.status !== "Done");
            return {
              ...t,
              status: hasMore ? "In Progress" : "Completed",
              stops: updatedStops,
            };
          },
          (_prev, nextMain) =>
            (nextMain?.stops || []).find((s) => s.status !== "Done") || null,
        );
      } else {
        await driverApi.recordStopEvent(tripId, stopId, {
          eventType: "Left",
          ...coords,
          clientActionId,
        });
        message.success("Đã ghi nhận rời đi, tiếp tục hành trình!");
        await fetchDashboardData();
      }
    } catch (err) {
      message.error(err.message || "Không thể cập nhật rời đi");
    } finally {
      setActionLoading(false);
    }
  };

  // 5. Workflow Action: Bốc Hàng & Niêm Chì 3 Bước (BR-11, BR-33, MSG45)
  const handleSubmitPickup = async () => {
    const targetTrip = getDisplayedTrip();
    if (!activeStopTarget || !targetTrip?.id) return;
    if (!sealNumber.trim()) {
      message.error("Hãy chụp rõ số chì và biển số xe, rồi nhập số chì");
      return;
    }
    const activeOrderCargos =
      Array.isArray(activeStopTarget?.order?.order_cargos) &&
      activeStopTarget.order.order_cargos.length > 0
        ? activeStopTarget.order.order_cargos
        : activeStopTarget?.order?.cargos
          ? [activeStopTarget.order.cargos]
          : [];
    const orderTotalPackages = activeOrderCargos.reduce(
      (sum, c) => sum + Number(c?.quantity || 0),
      0,
    );
    const maxAllowedPackages = orderTotalPackages > 0 ? orderTotalPackages : 9999;

    const pkgNum = Number(loadedPackages);
    const weightNum = Number(loadedWeight);
    if (
      loadedPackages === null ||
      loadedPackages === undefined ||
      loadedPackages === "" ||
      !Number.isFinite(pkgNum) ||
      !Number.isInteger(pkgNum) ||
      pkgNum < 1 ||
      pkgNum > maxAllowedPackages
    ) {
      message.error(
        orderTotalPackages > 0
          ? `Số kiện bốc phải là số nguyên từ 1 đến ${orderTotalPackages} kiện (theo đơn hàng)`
          : "Số kiện bốc phải là số nguyên từ 1 đến 9.999",
      );
      return;
    }
    if (
      loadedWeight === null ||
      loadedWeight === undefined ||
      loadedWeight === "" ||
      !Number.isFinite(weightNum) ||
      weightNum < 1 ||
      weightNum > 50000
    ) {
      message.error("Khối lượng hàng bốc không hợp lệ (tối thiểu 1 kg)");
      return;
    }

    const truckPayload = Number(targetTrip.truck?.allowed_payload) || 5000;
    if (weightNum > truckPayload) {
      message.error(
        `Tổng khối lượng ${weightNum} kg vượt tải trọng cho phép ${truckPayload} kg của xe.`,
      );
      return;
    }

    try {
      setActionLoading(true);
      const coords = await getCurrentGps();
      const payload = {
        cargo_photo_url: cargoPhotoUrl,
        loaded_cargo_photo_url: loadedCargoPhotoUrl,
        seal_photo_url: sealPhotoUrl,
        seal_number: sealNumber.trim(),
        loaded_packages: loadedPackages,
        loaded_weight: loadedWeight,
        ...coords,
        clientActionId: createClientActionId(),
      };

      if (isOffline) {
        await queueOfflineAction({
          type: "RECORD_PICKUP",
          tripId: targetTrip.id,
          stopId: activeStopTarget.id,
          payload,
        });
        message.info("Đã lưu bốc hàng và niêm chì (Ngoại tuyến).");
        patchTripState(
          targetTrip.id,
          (t) => ({
            ...t,
            stops: (t.stops || []).map((s) =>
              s.id === activeStopTarget.id
                ? {
                    ...s,
                    status: "Loading Done",
                    loaded_packages: payload.loaded_packages,
                    loaded_weight: payload.loaded_weight,
                  }
                : s,
            ),
          }),
          (prev) => ({
            ...(prev.currentStop || {}),
            status: "Loading Done",
          }),
        );
      } else {
        await driverApi.recordPickup(
          targetTrip.id,
          activeStopTarget.id,
          payload,
        );
        message.success("Ghi nhận lấy hàng và niêm chì thành công!");
        await fetchDashboardData();
      }
      setSealModalOpen(false);
    } catch (err) {
      message.error(err.message || "Lỗi khi ghi nhận bốc hàng");
    } finally {
      setActionLoading(false);
    }
  };

  // 6. Workflow Action: Giao Hàng & POD
  const handleSubmitDelivery = async () => {
    const targetTrip = getDisplayedTrip();
    if (!activeStopTarget || !targetTrip?.id) return;
    const isExport = activeStopTarget.order?.order_type === "Export";

    if (isExport) {
      if (!cutSealPhotoUrl || !unloadedCargoPhotoUrl) {
        message.error(
          "Hàng xuất khẩu bắt buộc chụp ảnh cắt chì và ảnh dỡ hàng",
        );
        return;
      }
    } else {
      if (!podPhotoUrl || !podPhotoUrl.trim()) {
        message.error("Hãy chụp biên bản giao nhận đã ký (POD)");
        return;
      }
    }

    if (!docsHandedOver) {
      message.error("Vui lòng xác nhận đã bàn giao đủ chứng từ");
      return;
    }

    const activeOrderCargos =
      Array.isArray(activeStopTarget?.order?.order_cargos) &&
      activeStopTarget.order.order_cargos.length > 0
        ? activeStopTarget.order.order_cargos
        : activeStopTarget?.order?.cargos
          ? [activeStopTarget.order.cargos]
          : [];
    const orderTotalPackages = activeOrderCargos.reduce(
      (sum, c) => sum + Number(c?.quantity || 0),
      0,
    );
    const maxAllowedPackages = orderTotalPackages > 0 ? orderTotalPackages : 9999;

    const deliveredPkgNum = Number(deliveredPackages);
    if (
      deliveredPackages === null ||
      deliveredPackages === undefined ||
      deliveredPackages === "" ||
      !Number.isFinite(deliveredPkgNum) ||
      !Number.isInteger(deliveredPkgNum) ||
      deliveredPkgNum < 1 ||
      deliveredPkgNum > maxAllowedPackages
    ) {
      message.error(
        orderTotalPackages > 0
          ? `Số kiện đã giao phải là số nguyên từ 1 đến ${orderTotalPackages} kiện (theo đơn hàng)`
          : "Số kiện đã giao thực tế phải là số nguyên từ 1 đến 9.999",
      );
      return;
    }

    try {
      setActionLoading(true);
      const coords = await getCurrentGps();
      const payload = {
        pod_photo_url: podPhotoUrl,
        cut_seal_photo_url: cutSealPhotoUrl,
        unloaded_cargo_photo_url: unloadedCargoPhotoUrl,
        receiver_name: receiverName.trim() || undefined,
        documents_handed_over: true,
        delivered_packages: deliveredPackages,
        ...coords,
        clientActionId: createClientActionId(),
      };

      const applyDeliveryUpdate = (forceComplete) => {
        patchTripState(
          targetTrip.id,
          (t) => {
            const updatedStops = (t.stops || []).map((s) =>
              s.id === activeStopTarget.id
                ? {
                    ...s,
                    status: "Done",
                    delivered_quantity: payload.delivered_packages,
                  }
                : s,
            );
            const hasMore = updatedStops.some((s) => s.status !== "Done");
            return {
              ...t,
              status: forceComplete || !hasMore ? "Completed" : "In Progress",
              stops: updatedStops,
            };
          },
          (_prev, nextMain) => {
            const nextUndone = (nextMain?.stops || []).find(
              (s) => s.status !== "Done",
            );
            return nextUndone || { ...activeStopTarget, status: "Done" };
          },
        );
      };

      if (isOffline) {
        await queueOfflineAction({
          type: "RECORD_DELIVERY",
          tripId: targetTrip.id,
          stopId: activeStopTarget.id,
          payload,
        });
        message.info("Đã lưu biên bản giao nhận POD (Ngoại tuyến).");
        applyDeliveryUpdate(false);
      } else {
        const res = await driverApi.recordDelivery(
          targetTrip.id,
          activeStopTarget.id,
          payload,
        );
        if (res.isTripCompleted) {
          message.success("Chúc mừng! Bạn đã hoàn thành toàn bộ chuyến xe!");
          applyDeliveryUpdate(true);
        } else {
          message.success("Ghi nhận giao hàng và lưu POD thành công!");
          await fetchDashboardData();
        }
      }
      setPodModalOpen(false);
    } catch (err) {
      message.error(err.message || "Lỗi khi ghi nhận giao hàng");
    } finally {
      setActionLoading(false);
    }
  };

  // 7. Workflow Action: Khách không nhận hàng
  const handleSubmitRefusal = async () => {
    const targetTrip = getDisplayedTrip();
    if (!activeStopTarget || !targetTrip?.id) return;
    if (!refusalReason.trim()) {
      message.error("Vui lòng nhập lý do khách từ chối nhận hàng");
      return;
    }
    if (!refusalCargoPhoto.trim()) {
      message.error("Vui lòng chụp ảnh hàng hóa bị từ chối");
      return;
    }

    try {
      setActionLoading(true);
      const coords = await getCurrentGps();
      const payload = {
        reason: refusalReason.trim(),
        cargo_photo: refusalCargoPhoto.trim(),
        note: refusalNote.trim() || undefined,
        ...coords,
        clientActionId: createClientActionId(),
      };

      if (isOffline) {
        await queueOfflineAction({
          type: "REFUSE_CARGO",
          tripId: targetTrip.id,
          stopId: activeStopTarget.id,
          payload,
        });
        message.info("Đã lưu báo cáo chờ giao tại kho khách (Ngoại tuyến).");
        patchTripState(
          targetTrip.id,
          (t) => ({
            ...t,
            stops: (t.stops || []).map((s) =>
              s.id === activeStopTarget.id
                ? { ...s, order: s.order ? { ...s.order, status: "DELIVERY_WAITING" } : s.order }
                : s,
            ),
          }),
          {
            ...activeStopTarget,
            order: activeStopTarget.order
              ? { ...activeStopTarget.order, status: "DELIVERY_WAITING" }
              : activeStopTarget.order,
          },
        );
      } else {
        const res = await driverApi.reportCustomerRefusal(
          targetTrip.id,
          activeStopTarget.id,
          payload,
        );
        message.success(
          res.message || "Đã ghi nhận xe chờ giao tại kho khách và thông báo Điều phối viên.",
        );
        patchTripState(
          targetTrip.id,
          (t) => ({
            ...t,
            stops: (t.stops || []).map((s) =>
              s.id === activeStopTarget.id
                ? { ...s, order: s.order ? { ...s.order, status: "DELIVERY_WAITING" } : s.order }
                : s,
            ),
          }),
          {
            ...activeStopTarget,
            order: activeStopTarget.order
              ? { ...activeStopTarget.order, status: "DELIVERY_WAITING" }
              : activeStopTarget.order,
          },
        );
        await fetchDashboardData();
      }
      setRefusalModalOpen(false);
      setRefusalReason("");
      setRefusalNote("");
    } catch (err) {
      message.error(err.message || "Lỗi khi gửi báo cáo từ chối nhận hàng");
    } finally {
      setActionLoading(false);
    }
  };

  // 8. Workflow Action: Đề xuất phụ phí (BR-30, MSG85)
  const handleSubmitExtraFee = async () => {
    const targetTrip = getDisplayedTrip();
    if (!targetTrip?.id) return;
    if (!feeAmount || feeAmount <= 0) {
      message.error("Vui lòng nhập số tiền phụ phí hợp lệ");
      return;
    }
    if (!feeReason.trim()) {
      message.error("Vui lòng nhập lý do phát sinh phụ phí");
      return;
    }
    if (!feePhotoUrl.trim()) {
      message.error("Vui lòng chụp ảnh biên lai/chứng từ");
      return;
    }

    try {
      setActionLoading(true);
      const payload = {
        fee_type: feeType,
        amount: feeAmount,
        reason: feeReason.trim(),
        photo_url: feePhotoUrl.trim(),
        order_id: activeStopTarget?.order_id || undefined,
        clientActionId: createClientActionId(),
      };

      if (isOffline) {
        await queueOfflineAction({
          type: "PROPOSE_EXTRA_FEE",
          tripId: targetTrip.id,
          payload,
        });
        message.info("Đã lưu đề xuất phụ phí (Ngoại tuyến).");
      } else {
        const res = await driverApi.proposeExtraFee(targetTrip.id, payload);
        message.success(
          res.message || "Đã gửi đề xuất phụ phí cho Điều phối viên!",
        );
      }
      setExtraFeeModalOpen(false);
      setFeeReason("");
    } catch (err) {
      message.error(err.message || "Lỗi khi gửi đề xuất phụ phí");
    } finally {
      setActionLoading(false);
    }
  };

  // Mở Google Maps dẫn đường
  const handleOpenNavigation = (destinationAddress, lat, lng) => {
    if (lat && lng) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
        "_blank",
      );
    } else if (destinationAddress) {
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destinationAddress)}`,
        "_blank",
      );
    } else {
      message.info("Không có thông tin địa chỉ để mở bản đồ");
    }
  };

  return {
    handleAcceptTrip,
    handleArriveStop,
    handleStartLoading,
    handleLeftStop,
    handleSubmitPickup,
    handleSubmitDelivery,
    handleSubmitRefusal,
    handleSubmitExtraFee,
    handleOpenNavigation,
  };
}
