import React, { useState, useEffect, useMemo } from "react";
import { Modal, Button, Tag, Input, DatePicker, Select, message } from "antd";
import dayjs from "dayjs";
import { Box, ExternalLink } from "lucide-react";
import { dispatcherApi } from "../../../api/dispatcherApi";
import {
  getVehicleSpecByKey,
  analyzeVehicleRecommendation,
  sortVehiclesLargestFirst,
  VEHICLE_SPECS,
} from "../../../data/dispatcherPresets";
import LoadPlan3DModal from "../loadPlan/LoadPlan3DModal";

// Các subcomponents tách module
import TripAssignmentFleetConfig from "./TripAssignmentFleetConfig";
import TripAssignmentStopsList from "./TripAssignmentStopsList";
import TripAssignmentVendorConfig from "./TripAssignmentVendorConfig";
import TripAssignmentMapPanel from "./TripAssignmentMapPanel";
import { useTripRouteStops } from "./useTripRouteStops";

export default function TripAssignmentModal({
  open,
  onCancel,
  order,
  incidentContext = null,
  onAssignSuccess,
}) {
  if (!open || !order) return null;

  return (
    <TripAssignmentModalContent
      key={`${order.id || order.order_id}`}
      open={open}
      onCancel={onCancel}
      order={order}
      incidentContext={incidentContext}
      onAssignSuccess={onAssignSuccess}
    />
  );
}

function TripAssignmentModalContent({
  open,
  onCancel,
  order,
  incidentContext = null,
  onAssignSuccess,
}) {
  const orderCode = order?.order_id || order?.id || "NEX-ORD";
  const customerName = order?.customer || order?.customer_name || "Khách hàng";
  const actualWeight = Number(order?.weight || order?.weight_kg || 2000);
  const chargeableWeight = Number(
    order?.chargeable || order?.chargeable_weight || actualWeight,
  );
  const defaultPlannedStart = useMemo(() => {
    const pad2 = (n) => String(n).padStart(2, "0");
    const formatYmdToVn = (ymd) => {
      const m = String(ymd || "")
        .trim()
        .match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
    };

    if (order?.requested_pickup_date) {
      const raw = String(order.requested_pickup_date).trim();
      const onlyYmd = formatYmdToVn(raw);
      if (onlyYmd) {
        const slotTime =
          order?.operating_time_slot === "AFTERNOON"
            ? "12:00"
            : order?.flight_arrival_time || "08:00";
        return `${onlyYmd} ${String(slotTime).slice(0, 5)}`;
      }
      return raw;
    }

    if (order?.flight_arrival_date) {
      const d =
        formatYmdToVn(order.flight_arrival_date) || order.flight_arrival_date;
      const t = String(order.flight_arrival_time || "08:00").slice(0, 5);
      return `${d} ${t}`;
    }

    if (order?.required_pickup_date) {
      const d =
        formatYmdToVn(order.required_pickup_date) || order.required_pickup_date;
      const t = order?.operating_time_slot === "AFTERNOON" ? "12:00" : "08:00";
      return `${d} ${t}`;
    }

    if (order?.export_pickup_suggestion) {
      return order.export_pickup_suggestion;
    }

    const fallbackDate = order?.date
      ? new Date(order.date.replace(" ", "T"))
      : new Date();
    const validDt = Number.isNaN(fallbackDate.getTime())
      ? new Date()
      : fallbackDate;
    return `${pad2(validDt.getDate())}/${pad2(validDt.getMonth() + 1)}/${validDt.getFullYear()} ${pad2(validDt.getHours())}:${pad2(validDt.getMinutes())}`;
  }, [order]);

  const [customStartDate, setCustomStartDate] = useState("");
  const [customStartTime, setCustomStartTime] = useState("");

  const currentStartDateValue = useMemo(() => {
    if (customStartDate && /^\d{4}-\d{2}-\d{2}$/.test(customStartDate))
      return customStartDate;
    const vnMatch = String(defaultPlannedStart || "").match(
      /^(\d{2})\/(\d{2})\/(\d{4})/,
    );
    if (vnMatch) return `${vnMatch[3]}-${vnMatch[2]}-${vnMatch[1]}`;
    const isoMatch = String(defaultPlannedStart || "").match(
      /^(\d{4}-\d{2}-\d{2})/,
    );
    if (isoMatch) return isoMatch[1];
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }, [customStartDate, defaultPlannedStart]);

  const currentStartTimeValue = useMemo(() => {
    if (customStartTime && /^\d{2}:\d{2}$/.test(customStartTime))
      return customStartTime;
    const m = String(defaultPlannedStart || "").match(/(\d{2}:\d{2})/);
    return m ? m[1] : "08:00";
  }, [customStartTime, defaultPlannedStart]);

  const plannedStart = useMemo(() => {
    const [yyyy, mm, dd] = String(currentStartDateValue).split("-");
    if (yyyy && mm && dd) {
      return `${dd}/${mm}/${yyyy} ${currentStartTimeValue}`;
    }
    return defaultPlannedStart;
  }, [currentStartDateValue, currentStartTimeValue, defaultPlannedStart]);

  const [transportMode, setTransportMode] = useState("INTERNAL");

  const vehicleAnalysis = useMemo(() => {
    if (!order) return null;
    return analyzeVehicleRecommendation({
      chargeableWeightKg: chargeableWeight,
      actualWeightKg: actualWeight,
      lengthCm: order.length_cm,
      widthCm: order.width_cm,
      heightCm: order.height_cm,
      cargoType: order.cargo_type,
      items: order.items || [],
      customerRequestedVehicle:
        order.agreed_vehicle_type ||
        order.proposed_vehicle_type ||
        order.vehicle_type_required ||
        "TRUCK_2.5T",
    });
  }, [chargeableWeight, actualWeight, order]);

  // Xe đã chốt của đơn
  const agreedVehicleSpecKey = useMemo(() => {
    const rawKey =
      order?.web_workflow?.agreed_vehicle_type ||
      order?.agreed_vehicle_type ||
      order?.web_workflow?.proposed_vehicle_type ||
      order?.proposed_vehicle_type ||
      order?.vehicle_type_required ||
      "TRUCK_3.5T";
    const spec = getVehicleSpecByKey(rawKey) || VEHICLE_SPECS[2];
    return spec.key;
  }, [order]);

  const [trucks, setTrucks] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [vendors, setVendors] = useState([]);

  // Xây dựng danh sách đội xe nội bộ trực tiếp từ database thực tế (kiểm tra trùng khung giờ + 30p quay đầu)
  const [modalMountNowMs] = useState(() => Date.now());
  const internalFleetOptions = useMemo(() => {
    if (!Array.isArray(trucks) || trucks.length === 0) return [];
    return trucks.map((liveTruck) => {
      const plate =
        liveTruck.plate_number || liveTruck.plate || `XE-${liveTruck.id}`;
      const payloadKg = Number(liveTruck.payload_kg || 0);
      const rawStatus = String(liveTruck.status || "").toUpperCase();
      const isMaintenance = rawStatus === "MAINTENANCE" || rawStatus === "INACTIVE";
      const isOnTrip =
        rawStatus === "ON TRIP" ||
        rawStatus === "ON_TRIP" ||
        rawStatus === "IN_TRANSIT" ||
        rawStatus === "IN_PROGRESS" ||
        rawStatus === "IN_USE";

      const windows = Array.isArray(liveTruck.active_trip_windows) ? liveTruck.active_trip_windows : [];
      const activeTripWin = windows[0] || null;
      const hasUnfinishedTrip = isOnTrip || Boolean(activeTripWin);

      const isBlocked = isMaintenance || hasUnfinishedTrip;
      let statusLabel = "Sẵn sàng";
      let badgeType = "AVAILABLE";
      if (isMaintenance) {
        statusLabel = rawStatus === "MAINTENANCE" ? "Đang bảo dưỡng" : "Ngưng hoạt động";
        badgeType = "MAINTENANCE";
      } else if (hasUnfinishedTrip) {
        statusLabel = activeTripWin?.trip_code
          ? `Đang chạy (${activeTripWin.trip_code})`
          : "Đang có chuyến chưa hoàn thành";
        badgeType = "CONFLICT";
      } else if (rawStatus !== "AVAILABLE" && rawStatus !== "ACTIVE") {
        statusLabel = liveTruck.status || "Không khả dụng";
        badgeType = "OTHER";
      }

      let specKey = "TRUCK_2.5T";
      if (payloadKg >= 10000) specKey = "CONTAINER_20";
      else if (payloadKg >= 7000) specKey = "TRUCK_8T";
      else if (payloadKg >= 4500) specKey = "TRUCK_5T";
      else if (payloadKg >= 3000) specKey = "TRUCK_3.5T";
      else if (payloadKg >= 2000) specKey = "TRUCK_2.5T";
      else if (payloadKg > 0) specKey = "TRUCK_1.25T";

      const modelText =
        liveTruck.model ||
        (payloadKg
          ? `Xe tải ${(payloadKg / 1000).toFixed(payloadKg % 1000 === 0 ? 0 : 1)} tấn`
          : "Xe tải");
      const payloadText = payloadKg
        ? `${payloadKg.toLocaleString("vi-VN")} kg`
        : "Chưa rõ tải trọng";

      return {
        value: `${plate} - ${payloadText} - ${statusLabel}`,
        plate,
        specKey,
        disabled: isBlocked,
        status: liveTruck.status,
        badgeType,
        statusLabel,
        modelText,
        payloadText,
        shortLabel: `${plate} · ${modelText} (${payloadText})`,
        label: `${plate} · ${modelText} · ${payloadText} · ${statusLabel}`,
      };
    }).sort((a, b) => {
      const rank = { AVAILABLE: 0, CONFLICT: 1, MAINTENANCE: 2, OTHER: 3 };
      return (rank[a.badgeType] ?? 4) - (rank[b.badgeType] ?? 4);
    });
  }, [trucks]);

  // Bộ lọc danh sách xe: CHỈ hiển thị các xe CÙNG HẠNG TẢI TRỌNG đã chốt (khác biển số)
  const filteredFleetOptions = useMemo(() => {
    const safeKey = String(agreedVehicleSpecKey || "TRUCK_3.5T");
    const specKeyNorm = safeKey.replace("TRUCK_", "");
    const matchedOptions = internalFleetOptions.filter(
      (o) =>
        o.specKey === safeKey ||
        String(o.specKey || "").replace("TRUCK_", "") === specKeyNorm,
    );
    return matchedOptions.length > 0 ? matchedOptions : internalFleetOptions;
  }, [agreedVehicleSpecKey, internalFleetOptions]);

  const defaultOption = useMemo(() => {
    const available = filteredFleetOptions.find((o) => !o.disabled);
    return available?.value || undefined;
  }, [filteredFleetOptions]);

  const [selectedTruckPlateState, setSelectedTruckPlate] =
    useState(defaultOption);

  const selectedTruckPlate = useMemo(() => {
    const currentOpt = filteredFleetOptions.find(
      (o) => o.value === selectedTruckPlateState,
    );
    if (currentOpt && !currentOpt.disabled) return selectedTruckPlateState;
    return defaultOption || selectedTruckPlateState;
  }, [filteredFleetOptions, selectedTruckPlateState, defaultOption]);

  const currentFleetItem = useMemo(() => {
    return (
      internalFleetOptions.find((o) => o.value === selectedTruckPlate) ||
      internalFleetOptions[0] ||
      null
    );
  }, [selectedTruckPlate, internalFleetOptions]);

  const selectedTruckSpec = useMemo(() => {
    const specKey = currentFleetItem?.specKey || agreedVehicleSpecKey || "TRUCK_3.5T";
    const matched = getVehicleSpecByKey(specKey);
    if (matched) return matched;
    if (specKey === "TRUCK_8T") {
      return {
        key: "TRUCK_8T",
        label: "Xe tải 8 tấn",
        shortLabel: "Xe 8 tấn",
        maxPayloadKg: 8000,
        length_cm: 780,
        width_cm: 235,
        height_cm: 240,
        volumeM3: 44.0,
        boxDimText: "Thùng 7,8 × 2,35 × 2,4 m",
      };
    }
    return VEHICLE_SPECS[2];
  }, [currentFleetItem, agreedVehicleSpecKey]);

  const [driverCount, setDriverCount] = useState(1);
  const [selectedDriver1, setSelectedDriver1] = useState(undefined);
  const [selectedDriver2, setSelectedDriver2] = useState(undefined);

  // Đơn tách nhiều xe (giữ nguyên 1 đơn duy nhất, sắp xếp xe lớn trước -> xe nhỏ sau)
  // Điều phối có thể tự thêm/bớt đơn vị xe tách chuyến ngay trong màn hình Xếp chuyến
  const [manualSplitVehicles, setManualSplitVehicles] = useState(() => {
    const rawSplit = order?.split_details || order?.web_workflow?.split_details || null;
    if (Array.isArray(rawSplit?.split_vehicles) && rawSplit.split_vehicles.length >= 2) {
      return sortVehiclesLargestFirst(rawSplit.split_vehicles);
    }
    const cnt = Number(rawSplit?.split_count || 0);
    if (cnt >= 2) {
      const target = rawSplit?.vehicle_target || agreedVehicleSpecKey || "TRUCK_2.5T";
      return Array.from({ length: Math.min(10, cnt) }, () => target);
    }
    return [];
  });

  const splitVehicleKeys = useMemo(() => {
    return manualSplitVehicles.length >= 2
      ? sortVehiclesLargestFirst(manualSplitVehicles)
      : [];
  }, [manualSplitVehicles]);

  const isMultiTruckSplitOrder = splitVehicleKeys.length >= 2;
  const [splitSlotAssignments, setSplitSlotAssignments] = useState(() =>
    splitVehicleKeys.map(() => ({ truck_plate: undefined, driver_name: undefined })),
  );

  const handleAddTripSplitVehicle = () => {
    setManualSplitVehicles((prev) => {
      if (prev.length < 2) {
        const baseVeh = agreedVehicleSpecKey || "TRUCK_2.5T";
        return [baseVeh, baseVeh];
      }
      if (prev.length >= 10) return prev;
      return [...prev, prev[prev.length - 1] || agreedVehicleSpecKey || "TRUCK_2.5T"];
    });
    setSplitSlotAssignments((prev) => {
      if (prev.length < 2) {
        return [
          { truck_plate: selectedTruckPlate || undefined, driver_name: selectedDriver1 || undefined },
          { truck_plate: undefined, driver_name: undefined },
        ];
      }
      if (prev.length >= 10) return prev;
      return [...prev, { truck_plate: undefined, driver_name: undefined }];
    });
  };

  const handleRemoveTripSplitVehicle = (idx) => {
    setManualSplitVehicles((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length < 2 ? [] : next;
    });
    setSplitSlotAssignments((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length < 2 ? [] : next;
    });
  };
  const [selectedVendor, setSelectedVendor] = useState(undefined);
  const [vendorVehicleCount, setVendorVehicleCount] = useState(1);
  const [vendorCost, setVendorCost] = useState("");
  const [vendorTrackingCode, setVendorTrackingCode] = useState(
    () => `3PL-${order?.order_id || order?.id || ""}`,
  );
  const [changeReason, setChangeReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [is3DOpen, setIs3DOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const loadFleetData = async () => {
      const results = await Promise.allSettled([
        dispatcherApi.getTrucks({ throwOnError: true }),
        dispatcherApi.getDrivers({ throwOnError: true }),
        dispatcherApi.getVendors({ throwOnError: true }),
      ]);
      if (!active) return;

      const [trucksRes, driversRes, vendorsRes] = results;
      const failedLabels = [];
      if (trucksRes.status === "fulfilled") {
        setTrucks(Array.isArray(trucksRes.value) ? trucksRes.value : []);
      } else {
        setTrucks([]);
        failedLabels.push("đội xe");
      }

      if (driversRes.status === "fulfilled") {
        const driverData = Array.isArray(driversRes.value) ? driversRes.value : [];
        setDrivers(driverData);
        const availDriver = driverData.find((d) => {
          const rawSt = String(d.status || "").toUpperCase();
          const hasActiveTrip = Array.isArray(d.active_trip_windows) && d.active_trip_windows.length > 0;
          return (rawSt === "AVAILABLE" || rawSt === "ACTIVE") && !hasActiveTrip && !d.is_on_leave_today;
        });
        if (availDriver?.name) {
          setSelectedDriver1(availDriver.name);
        } else {
          setSelectedDriver1(undefined);
        }
      } else {
        setDrivers([]);
        setSelectedDriver1(undefined);
        failedLabels.push("tài xế");
      }

      if (vendorsRes.status === "fulfilled") {
        const vendorData = Array.isArray(vendorsRes.value) ? vendorsRes.value : [];
        setVendors(vendorData);
        const approvedVendor = vendorData.find(
          (v) => String(v.approval_status || v.status || "").toUpperCase() === "APPROVED",
        );
        const defaultVendorName = approvedVendor?.company_name || approvedVendor?.name;
        setSelectedVendor(defaultVendorName || undefined);
      } else {
        setVendors([]);
        setSelectedVendor(undefined);
        failedLabels.push("nhà xe đối tác");
      }

      if (failedLabels.length > 0) {
        message.error(
          `Không thể tải dữ liệu ${failedLabels.join(", ")} từ máy chủ. Vui lòng thử lại.`,
        );
      }
    };
    loadFleetData();
    return () => {
      active = false;
    };
  }, []);

  const {
    multiDropMode,
    showAddDropoffInput,
    setShowAddDropoffInput,
    newDropoffAddress,
    setNewDropoffAddress,
    optimizingRoute,
    draggedIndex,
    setDraggedIndex,
    dragOverIndex,
    setDragOverIndex,
    stops,
    routePolyline,
    trafficSegments,
    trafficSummary,
    loadingRoute,
    routeSummary,
    stopsWithLiveEta,
    moveStop,
    handleDragDrop,
    handleChangeMultiDropMode,
    handleConfirmAddDropoff,
    handleOptimizeShortestRoute,
    handleAddBreak,
    handleRemoveStop,
  } = useTripRouteStops({
    order,
    plannedStart,
    selectedTruckSpec,
    selectedTruckPlate,
    currentFleetItem,
  });

  const cargoVolume = useMemo(() => {
    if (!order) return "0.0";
    if (order.cargo_type === "BULK") return (actualWeight / 1000).toFixed(1);
    const l = Number(order.length_cm) || 120;
    const w = Number(order.width_cm) || 100;
    const h = Number(order.height_cm) || 150;
    const cnt = Number(order.package_count) || 1;
    return ((l * w * h * cnt) / 1000000).toFixed(1);
  }, [order, actualWeight]);

  if (!open || !order) return null;

  const totalTripHours = routeSummary.durationMins / 60;

  const handleAssignInternal = async () => {
    // Trường hợp đơn tách N xe trên cùng 1 đơn hàng -> điều đồng thời N xe + N tài xế
    if (isMultiTruckSplitOrder) {
      const normalizedSlots = splitVehicleKeys.map((vehKey, idx) => ({
        vehKey,
        truck_plate: splitSlotAssignments[idx]?.truck_plate
          ? String(splitSlotAssignments[idx].truck_plate).split(" ")[0].trim()
          : "",
        driver_name: splitSlotAssignments[idx]?.driver_name
          ? String(splitSlotAssignments[idx].driver_name).split("·")[0].trim()
          : "",
      }));

      for (let i = 0; i < normalizedSlots.length; i++) {
        if (!normalizedSlots[i].truck_plate) {
          message.error(`Vui lòng chọn biển số cho Xe #${i + 1}!`);
          return;
        }
        if (!normalizedSlots[i].driver_name) {
          message.error(`Vui lòng chọn tài xế cho Xe #${i + 1}!`);
          return;
        }
      }
      const uniquePlates = new Set(normalizedSlots.map((s) => s.truck_plate));
      if (uniquePlates.size < normalizedSlots.length) {
        message.error("Các xe tách chuyến phải có biển số khác nhau!");
        return;
      }
      const uniqueDrivers = new Set(normalizedSlots.map((s) => s.driver_name));
      if (uniqueDrivers.size < normalizedSlots.length) {
        message.error("Mỗi xe tách chuyến phải có một tài xế khác nhau!");
        return;
      }

      setSubmitting(true);
      try {
        const createdTrips = [];
        for (let idx = 0; idx < normalizedSlots.length; idx++) {
          const slot = normalizedSlots[idx];
          const created = await dispatcherApi.createTrip({
            order_id: order.id,
            order_code: order.order_code || order.order_id || orderCode,
            allocation_type: "INTERNAL",
            truck_plate: slot.truck_plate,
            driver_name: slot.driver_name,
            driver1_name: slot.driver_name,
            driver2_name: null,
            stops: stopsWithLiveEta,
            planned_start: plannedStart || order?.planned_start_iso || undefined,
            planned_distance: routeSummary.distanceKm,
            planned_duration: routeSummary.durationMins,
            allow_multi_truck_split: idx > 0,
            split_slot_index: idx + 1,
            split_slot_total: normalizedSlots.length,
          });
          createdTrips.push(created);
        }

        const codes = createdTrips.map((t) => t?.trip_code).filter(Boolean).join(", ");
        message.success(
          `Đã phân bổ đủ ${normalizedSlots.length} xe & ${normalizedSlots.length} tài xế cho đơn ${orderCode} (${codes})!`,
        );
        const firstTrip = createdTrips[0] || {};
        onAssignSuccess?.({
          ...order,
          ...firstTrip,
          trip_id: firstTrip?.id || firstTrip?.trip_id,
          order_id: order.id || order.order_id,
          order_code: orderCode,
          allocation_type: "INTERNAL",
          status: "ASSIGNED",
          truck: normalizedSlots.map((s) => s.truck_plate).join(", "),
          driver1: normalizedSlots.map((s) => s.driver_name).join(", "),
          stops: stopsWithLiveEta,
          distanceKm: routeSummary.distanceKm,
          durationMins: routeSummary.durationMins,
        });
      } catch (err) {
        console.warn("handleAssignInternal multi-truck warning:", err.message || err);
        message.error(err.message || "Lỗi khi phân bổ nhiều xe cho đơn hàng");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanPlate =
      currentFleetItem?.plate ||
      String(selectedTruckPlate || "")
        .split(" ")[0]
        .trim();
    if (!cleanPlate) {
      message.error("Vui lòng chọn xe tải trước khi tạo chuyến!");
      return;
    }
    if (!selectedDriver1) {
      message.error("Vui lòng chọn Tài xế 1!");
      return;
    }
    if (driverCount === 2 && !selectedDriver2) {
      message.error("Bạn đã chọn 2 tài xế, vui lòng chọn đủ Tài xế 2!");
      return;
    }

    const cleanDriver1 = String(selectedDriver1).split("·")[0].trim();
    const cleanDriver2 =
      driverCount === 2 && selectedDriver2
        ? String(selectedDriver2).split("·")[0].trim()
        : null;

    setSubmitting(true);
    try {
      const createdTrip = await dispatcherApi.createTrip({
        order_id: order.id,
        order_code: order.order_code || order.order_id || orderCode,
        allocation_type: "INTERNAL",
        truck_plate: cleanPlate,
        driver_name: cleanDriver1,
        driver1_name: cleanDriver1,
        driver2_name: cleanDriver2,
        stops: stopsWithLiveEta,
        planned_start: plannedStart || order?.planned_start_iso || undefined,
        planned_distance: routeSummary.distanceKm,
        planned_duration: routeSummary.durationMins,
      });

      message.success(
        `Đã phân bổ chuyến xe ${createdTrip?.trip_code || ""} thành công! (Đã tự động gửi thông báo đến Đội Ops Sân bay qua Zalo)`,
      );
      onAssignSuccess?.({
        ...order,
        ...createdTrip,
        trip_id: createdTrip?.id || createdTrip?.trip_id,
        order_id: order.id || order.order_id,
        order_code: orderCode,
        allocation_type: "INTERNAL",
        status: "ASSIGNED",
        truck: cleanPlate,
        truck_model: selectedTruckSpec.label,
        driver1: cleanDriver1,
        driver2: cleanDriver2,
        stops: stopsWithLiveEta,
        distanceKm: routeSummary.distanceKm,
        durationMins: routeSummary.durationMins,
      });
    } catch (err) {
      console.warn("handleAssignInternal warning:", err.message || err);
      message.error(
        err.message || "Lỗi khi tạo chuyến và phân bổ xe trên máy chủ",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignVendor = async () => {
    if (!selectedVendor) {
      message.error("Vui lòng chọn nhà xe đối tác!");
      return;
    }
    if (!vendorTrackingCode.trim()) {
      message.error("Vui lòng nhập Mã vận đơn nhà xe đối tác!");
      return;
    }

    setSubmitting(true);
    try {
      const createdVendorTrip = await dispatcherApi.createTrip({
        order_id: order.id,
        order_code: order.order_code || order.order_id || orderCode,
        allocation_type: "VENDOR",
        vendor_name: selectedVendor,
        vendor_tracking_code: vendorTrackingCode.trim(),
        vendor_cost: vendorCost,
        vendor_vehicles_count: vendorVehicleCount,
      });

      onAssignSuccess?.({
        ...order,
        ...createdVendorTrip,
        order_id: order.id || order.order_id,
        order_code: orderCode,
        allocation_type: "VENDOR",
        status: "HANDED_OVER_VENDOR",
        vendor: selectedVendor,
        vendor_tracking: vendorTrackingCode.trim(),
        vendor_cost: vendorCost,
        vendor_vehicles_count: vendorVehicleCount,
      });
    } catch (err) {
      console.warn("handleAssignVendor warning:", err.message || err);
      message.error(
        err.message || "Lỗi khi bàn giao đơn hàng cho nhà xe đối tác",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveChange = async () => {
    if (!changeReason.trim()) {
      message.error("Vui lòng nhập lý do thay đổi xe / tài xế!");
      return;
    }
    const cleanPlate =
      currentFleetItem?.plate ||
      String(selectedTruckPlate || "")
        .split(" ")[0]
        .trim();
    const cleanDriver1 = String(selectedDriver1).split("·")[0].trim();

    setSubmitting(true);
    try {
      if (incidentContext?.id || incidentContext?.raw_id) {
        await dispatcherApi.updateIncidentStatus(
          incidentContext.raw_id || incidentContext.id,
          {
            status: "RESOLVED_REPLACED",
            new_truck: cleanPlate,
            new_driver: cleanDriver1,
            replacement_reason: changeReason.trim(),
          },
        );
      }
      onAssignSuccess?.({
        ...order,
        status: "ASSIGNED",
        truck: cleanPlate,
        driver1: cleanDriver1,
        change_reason: changeReason,
      });
      message.success(
        "Đã lưu thay đổi phương tiện và tái cấp vận đơn mới thành công!",
      );
    } catch (err) {
      console.error("handleSaveChange error:", err);
      message.error(err.message || "Lỗi khi lưu thay đổi phương tiện");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onCancel={onCancel}
        footer={null}
        width={1160}
        centered
        closable={false}
        styles={{ body: { padding: "0px" } }}
        className="trip-assignment-modal"
      >
        <div className="bg-white rounded-lg overflow-hidden border border-gray-300 font-sans text-gray-800">
          {/* Header Title theo thiết kế Prototype */}
          <div className="p-4 sm:p-5 border-b border-gray-200 flex items-center justify-between bg-white">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">
                Chọn xe &amp; tài xế – Đơn {orderCode}
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Lộ trình chuẩn theo đơn:{" "}
                <b>{order.pickup_address || order.pickup}</b> →{" "}
                <b>{order.delivery_address || order.dropoff}</b>
              </p>
            </div>
            <Button
              onClick={onCancel}
              className="px-5 h-8 font-medium text-gray-600 border-gray-300 hover:border-gray-500 rounded text-xs"
            >
              Đóng
            </Button>
          </div>

          <div className="p-4 sm:p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            {/* Thông tin chuyến */}
            <div className="p-3 bg-white border border-gray-300 rounded text-xs text-gray-800 leading-relaxed flex flex-wrap items-center justify-between gap-2">
              <div>
                Đơn: <b>{orderCode}</b> · {customerName} ·{" "}
                <b>
                  {order.package_count || 1} {order.package_unit || "kiện"}
                </b>{" "}
                ({order.length_cm || 0}×{order.width_cm || 0}×
                {order.height_cm || 0} cm) · KL thực{" "}
                <b>{actualWeight.toLocaleString()} kg</b> · KL tính cước{" "}
                <b>{chargeableWeight.toLocaleString()} kg</b> · Thể tích{" "}
                <b>{cargoVolume} m³</b>
                <br />
                Trạng thái: <b>Sẵn sàng điều xe</b> · Xuất phát dự kiến:{" "}
                <b>{plannedStart}</b>{" "}
                <input
                  type="date"
                  value={currentStartDateValue}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="inline-block ml-1 px-1.5 py-0.5 text-[11px] font-mono border border-indigo-200 rounded bg-white text-indigo-700"
                  title="Chỉnh ngày khởi hành dự kiến"
                />{" "}
                <input
                  type="time"
                  value={currentStartTimeValue}
                  onChange={(e) => setCustomStartTime(e.target.value)}
                  className="inline-block ml-1 px-1.5 py-0.5 text-[11px] font-mono border border-indigo-200 rounded bg-white text-indigo-700"
                  title="Chỉnh giờ khởi hành dự kiến"
                />{" "}
                · Quãng đường ngắn nhất <b>{routeSummary.distanceKm} km</b> ·
                Thời gian chuyến{" "}
                <b>
                  {Math.floor(routeSummary.durationMins / 60)}h
                  {routeSummary.durationMins % 60}ph
                </b>
              </div>
              <div className="flex items-center gap-1.5">
                <Tag color="indigo" className="m-0 font-bold text-[11px]">
                  Xe đã chốt/đề xuất:{" "}
                  {getVehicleSpecByKey(
                    order.agreed_vehicle_type ||
                      order.proposed_vehicle_type ||
                      vehicleAnalysis?.recommendedVehicleKey ||
                      "3.5T",
                  )?.label || "Xe tải 3.5 tấn"}
                </Tag>
              </div>
            </div>

            {/* Toggle Phương thức vận chuyển */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-4">
                <span className="font-semibold text-gray-700">
                  Phương thức vận chuyển *
                </span>
                <div className="inline-flex rounded border border-gray-300 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setTransportMode("INTERNAL")}
                    className={`px-4 py-1.5 text-xs font-semibold transition ${
                      transportMode === "INTERNAL"
                        ? "bg-blue-900 text-white font-bold"
                        : "bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    Đội xe nội bộ
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransportMode("VENDOR")}
                    className={`px-4 py-1.5 text-xs font-semibold border-l border-gray-300 transition ${
                      transportMode === "VENDOR"
                        ? "bg-blue-900 text-white font-bold"
                        : "bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    Nhà xe đối tác
                  </button>
                </div>
              </div>
              {transportMode === "INTERNAL" && !incidentContext && (
                <Button
                  size="small"
                  type="dashed"
                  onClick={handleAddTripSplitVehicle}
                  disabled={manualSplitVehicles.length >= 10}
                  className="text-xs font-bold text-indigo-700 border-indigo-300 hover:border-indigo-500"
                >
                  + Thêm xe tách chuyến
                </Button>
              )}
            </div>

            {/* Khi chọn Đội xe nội bộ */}
            {transportMode === "INTERNAL" && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 space-y-3.5">
                  {isMultiTruckSplitOrder ? (
                    <div className="p-4 bg-indigo-50/70 rounded-xl border-2 border-indigo-200 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-indigo-950 text-sm">
                            Phân bổ {splitVehicleKeys.length} xe &amp; {splitVehicleKeys.length} tài xế cho đơn {orderCode}
                          </div>
                          <div className="text-[11px] text-indigo-700 mt-0.5">
                            Thứ tự ưu tiên: xếp đầy xe lớn nhất trước → phần dư sang xe tiếp theo (giữ nguyên 1 đơn hàng duy nhất).
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Tag color="indigo" className="m-0 font-bold">
                            {splitVehicleKeys.length} xe tách chuyến
                          </Tag>
                          <Button
                            size="small"
                            danger
                            type="text"
                            onClick={() => handleRemoveTripSplitVehicle(splitVehicleKeys.length - 1)}
                            className="text-[11px] font-semibold px-1.5"
                          >
                            Bớt 1 xe
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {splitVehicleKeys.map((vehKey, idx) => {
                          const slotSpec = getVehicleSpecByKey(vehKey) || VEHICLE_SPECS[1];
                          const currentSlot = splitSlotAssignments[idx] || {};
                          const chosenOtherPlates = new Set(
                            splitSlotAssignments
                              .filter((_, i) => i !== idx)
                              .map((s) => s?.truck_plate)
                              .filter(Boolean),
                          );
                          const chosenOtherDrivers = new Set(
                            splitSlotAssignments
                              .filter((_, i) => i !== idx)
                              .map((s) => s?.driver_name)
                              .filter(Boolean),
                          );
                          const selectableTrucks = trucks.filter(
                            (t) =>
                              !chosenOtherPlates.has(t.plate) &&
                              Math.abs((t.payload_kg || t.allowed_payload || 0) - slotSpec.maxPayloadKg) < 200,
                          );
                          const selectableDrivers = drivers.filter(
                            (d) => !chosenOtherDrivers.has(d.name),
                          );

                          return (
                            <div
                              key={idx}
                              className="p-3 bg-white rounded-xl border border-indigo-200 space-y-2"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-indigo-900">
                                  Xe #{idx + 1}: {slotSpec.label}
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  {slotSpec.boxDimText} · Tải tối đa {slotSpec.maxPayloadKg.toLocaleString("vi-VN")} kg
                                </span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div>
                                  <span className="text-[11px] font-semibold text-slate-600 block mb-1">
                                    Biển số xe #{idx + 1} *
                                  </span>
                                  <Select
                                    className="w-full text-xs"
                                    placeholder={
                                      selectableTrucks.length > 0
                                        ? `Chọn ${slotSpec.shortLabel}...`
                                        : `Hết ${slotSpec.shortLabel} trống`
                                    }
                                    notFoundContent={`Không còn ${slotSpec.shortLabel} khả dụng trong đội xe nội bộ`}
                                    value={currentSlot.truck_plate}
                                    onChange={(val) =>
                                      setSplitSlotAssignments((prev) => {
                                        const next = [...prev];
                                        next[idx] = { ...(next[idx] || {}), truck_plate: val };
                                        return next;
                                      })
                                    }
                                    options={selectableTrucks.map((t) => {
                                      const rawSt = String(t.status || "").toUpperCase();
                                      const isMaint = rawSt === "MAINTENANCE" || rawSt === "INACTIVE";
                                      const activeWin = Array.isArray(t.active_trip_windows) ? t.active_trip_windows[0] : null;
                                      const isBusy =
                                        Boolean(activeWin) ||
                                        ["ON TRIP", "ON_TRIP", "IN_TRANSIT", "IN_PROGRESS", "IN_USE"].includes(rawSt);
                                      const suffix = isMaint
                                        ? " · Bảo dưỡng/Ngưng"
                                        : isBusy
                                          ? ` · Đang chạy${activeWin?.trip_code ? ` (${activeWin.trip_code})` : ""}`
                                          : "";
                                      return {
                                        value: t.plate,
                                        disabled: isMaint || isBusy,
                                        label: `${t.plate} (${t.model || slotSpec.shortLabel} · ${Number(t.payload_kg || t.allowed_payload || 0).toLocaleString("vi-VN")} kg)${suffix}`,
                                      };
                                    })}
                                  />
                                </div>
                                <div>
                                  <span className="text-[11px] font-semibold text-slate-600 block mb-1">
                                    Tài xế xe #{idx + 1} *
                                  </span>
                                  <Select
                                    className="w-full text-xs"
                                    placeholder="Chọn tài xế rảnh..."
                                    value={currentSlot.driver_name}
                                    onChange={(val) =>
                                      setSplitSlotAssignments((prev) => {
                                        const next = [...prev];
                                        next[idx] = { ...(next[idx] || {}), driver_name: val };
                                        return next;
                                      })
                                    }
                                    options={selectableDrivers.map((d) => {
                                      const rawSt = String(d.status || "").toUpperCase();
                                      const isLeave =
                                        ["LEAVE", "RESTING", "INACTIVE", "SUSPENDED"].includes(rawSt) ||
                                        d.is_on_leave_today;
                                      const activeWin = Array.isArray(d.active_trip_windows) ? d.active_trip_windows[0] : null;
                                      const isBusy =
                                        Boolean(activeWin) ||
                                        ["ON_TRIP", "ON_DUTY", "ON TRIP"].includes(rawSt);
                                      const suffix = isLeave
                                        ? " · Nghỉ/Không khả dụng"
                                        : isBusy
                                          ? ` · Đang chạy${activeWin?.trip_code ? ` (${activeWin.trip_code})` : ""}`
                                          : "";
                                      return {
                                        value: d.name,
                                        disabled: isLeave || isBusy,
                                        label: `${d.name}${d.license_class ? ` (Bằng ${d.license_class})` : ""}${suffix}`,
                                      };
                                    })}
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <TripAssignmentFleetConfig
                      order={order}
                      orderCode={orderCode}
                      customerName={customerName}
                      actualWeight={actualWeight}
                      chargeableWeight={chargeableWeight}
                      cargoVolume={cargoVolume}
                      plannedStart={plannedStart}
                      routeSummary={routeSummary}
                      vehicleAnalysis={vehicleAnalysis}
                      transportMode={transportMode}
                      setTransportMode={setTransportMode}
                      multiDropMode={multiDropMode}
                      handleChangeMultiDropMode={handleChangeMultiDropMode}
                      stops={stops}
                      selectedTruckPlate={selectedTruckPlate}
                      setSelectedTruckPlate={setSelectedTruckPlate}
                      selectedTruckSpec={selectedTruckSpec}
                      INTERNAL_FLEET_OPTIONS={filteredFleetOptions}
                      trucks={trucks.filter((t) => {
                        const spec =
                          getVehicleSpecByKey(agreedVehicleSpecKey) ||
                          VEHICLE_SPECS[2];
                        return (
                          Math.abs(
                            (t.payload_kg || t.allowed_payload || 0) -
                              spec.maxPayloadKg,
                          ) < 100
                        );
                      })}
                      driverCount={driverCount}
                      setDriverCount={setDriverCount}
                      totalTripHours={totalTripHours}
                      selectedDriver1={selectedDriver1}
                      setSelectedDriver1={setSelectedDriver1}
                      selectedDriver2={selectedDriver2}
                      setSelectedDriver2={setSelectedDriver2}
                      drivers={drivers}
                    />
                  )}

                  <TripAssignmentStopsList
                    stops={stopsWithLiveEta}
                    multiDropMode={multiDropMode}
                    showAddDropoffInput={showAddDropoffInput}
                    setShowAddDropoffInput={setShowAddDropoffInput}
                    newDropoffAddress={newDropoffAddress}
                    setNewDropoffAddress={setNewDropoffAddress}
                    handleConfirmAddDropoff={handleConfirmAddDropoff}
                    optimizingRoute={optimizingRoute}
                    handleOptimizeShortestRoute={handleOptimizeShortestRoute}
                    draggedIndex={draggedIndex}
                    setDraggedIndex={setDraggedIndex}
                    dragOverIndex={dragOverIndex}
                    setDragOverIndex={setDragOverIndex}
                    handleDragDrop={handleDragDrop}
                    moveStop={moveStop}
                    handleRemoveStop={handleRemoveStop}
                    handleAddBreak={handleAddBreak}
                    routeSummary={routeSummary}
                    trafficSummary={trafficSummary}
                  />
                </div>

                {/* Cột phải: Bản đồ tuyến */}
                <TripAssignmentMapPanel
                  stopsWithLiveEta={stopsWithLiveEta}
                  routePolyline={routePolyline}
                  trafficSegments={trafficSegments}
                  trafficSummary={trafficSummary}
                  loadingRoute={loadingRoute}
                  routeSummary={routeSummary}
                  currentFleetItem={currentFleetItem}
                  selectedTruckSpec={selectedTruckSpec}
                />
              </div>
            )}

            {/* Khi chọn Nhà xe đối tác */}
            {transportMode === "VENDOR" && (
              <TripAssignmentVendorConfig
                selectedVendor={selectedVendor}
                setSelectedVendor={setSelectedVendor}
                vendorVehicleCount={vendorVehicleCount}
                setVendorVehicleCount={setVendorVehicleCount}
                vendorCost={vendorCost}
                setVendorCost={setVendorCost}
                vendorTrackingCode={vendorTrackingCode}
                setVendorTrackingCode={setVendorTrackingCode}
                vendors={vendors}
              />
            )}

            {/* Khung sự cố */}
            {incidentContext && (
              <div className="p-3.5 bg-gray-50 border border-gray-300 rounded space-y-2">
                <div className="font-semibold text-xs text-gray-700">
                  Khi mở từ sự cố (Điều xe thay thế):{" "}
                  <span className="text-gray-400 font-normal">
                    đổi xe hoặc tài xế của chuyến đã tạo
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="flex-1 space-y-1">
                    <label className="text-[11px] text-gray-500 block">
                      Lý do thay đổi * (tối đa 255 ký tự)
                    </label>
                    <Input
                      className="text-xs"
                      value={changeReason}
                      onChange={(e) => setChangeReason(e.target.value)}
                      placeholder="Tài xế Hồ Chí Học báo ốm, đổi sang Tài xế Sức Hải"
                    />
                  </div>
                  <div className="pt-4 sm:pt-4">
                    <Button
                      type="primary"
                      loading={submitting}
                      onClick={handleSaveChange}
                      className="bg-blue-900 hover:bg-blue-800 text-white font-semibold text-xs h-8 px-6 rounded"
                    >
                      Lưu thay đổi
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Footer actions */}
            <div className="pt-3 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <Button
                  onClick={() => setIs3DOpen(true)}
                  icon={<Box size={14} />}
                  className="font-semibold text-xs text-indigo-700 bg-indigo-50 border-indigo-300 hover:border-indigo-500 rounded h-9 px-4"
                >
                  Xem xếp hàng 3D ({order.package_count || 1}{" "}
                  {order.package_unit || "kiện"})
                </Button>

                <a
                  href="#waybill"
                  onClick={(e) => {
                    e.preventDefault();
                    message.info(
                      "Chứng từ chuyến (Giấy vận tải & Hồ sơ khách) sẽ sẵn sàng sau khi chuyến được khởi tạo!",
                    );
                  }}
                  className="text-xs text-blue-700 hover:underline flex items-center gap-1"
                >
                  <ExternalLink size={13} />
                  Chứng từ chuyến{" "}
                  <span className="text-gray-400">(sau khi tạo chuyến)</span>
                </a>
              </div>

              {transportMode === "INTERNAL" ? (
                <div className="flex flex-col items-end">
                  <Button
                    type="primary"
                    loading={submitting}
                    onClick={handleAssignInternal}
                    className="bg-blue-900 hover:bg-blue-800 text-white font-bold text-xs h-9 px-8 rounded shadow-sm"
                  >
                    Giao xe &amp; tạo chuyến
                  </Button>
                  <span className="text-[10px] text-gray-400 mt-0.5">
                    Tạo chuyến, lưu vận tải và gửi chuyến cho tài xế
                  </span>
                </div>
              ) : (
                <Button
                  type="primary"
                  loading={submitting}
                  onClick={handleAssignVendor}
                  className="bg-blue-900 hover:bg-blue-800 text-white font-bold text-xs h-9 px-8 rounded shadow-sm"
                >
                  Xác nhận giao nhà xe đối tác
                </Button>
              )}
            </div>
          </div>
        </div>
      </Modal>

      <LoadPlan3DModal
        open={is3DOpen}
        trip={{
          id: `PREVIEW-${order.id || order.order_id}`,
          trip_code: `XEM-XE-${selectedTruckSpec.key || currentFleetItem?.specKey || ""}`,
          plate: currentFleetItem?.plate || "",
          truck_model: selectedTruckSpec.label,
          box_dim: selectedTruckSpec.boxDimText || selectedTruckSpec.boxText,
          truck_length_cm:
            selectedTruckSpec.length_cm || selectedTruckSpec.lengthCm,
          truck_width_cm:
            selectedTruckSpec.width_cm || selectedTruckSpec.widthCm,
          truck_height_cm:
            selectedTruckSpec.height_cm || selectedTruckSpec.heightCm,
          max_payload: selectedTruckSpec.maxPayloadKg,
          max_volume:
            selectedTruckSpec.volumeM3 || selectedTruckSpec.maxVolumeM3,
          total_weight: actualWeight || chargeableWeight,
          orders_count: 1,
          total_volume: cargoVolume,
          order: isMultiTruckSplitOrder
            ? {
                ...order,
                request_split_trucks: true,
                split_details: {
                  ...(order.split_details || order.web_workflow?.split_details || {}),
                  split_count: splitVehicleKeys.length,
                  vehicle_target: splitVehicleKeys[0],
                  split_vehicles: splitVehicleKeys,
                },
              }
            : order,
          orders: [
            isMultiTruckSplitOrder
              ? {
                  ...order,
                  request_split_trucks: true,
                  split_details: {
                    ...(order.split_details || order.web_workflow?.split_details || {}),
                    split_count: splitVehicleKeys.length,
                    vehicle_target: splitVehicleKeys[0],
                    split_vehicles: splitVehicleKeys,
                  },
                }
              : order,
          ],
          assignment_stops: stops,
          is_multi_drop: multiDropMode === "MULTI_POINTS",
        }}
        onClose={() => setIs3DOpen(false)}
      />
    </>
  );
}
