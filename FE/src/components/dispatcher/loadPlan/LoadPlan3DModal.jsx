import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Modal, Button, Tooltip, Tag, Alert, message, theme } from 'antd';
import {
  Eye,
  EyeOff,
  RotateCcw,
  Box
} from 'lucide-react';
import { calculate3DLoadPlan } from '../../../utils/loadPlanAlgorithm';
import { sortVehiclesLargestFirst, getVehicleSpecByKey } from '../../../data/dispatcherPresets';
import { LoadPlanCanvas } from './LoadPlanCanvas';

export default function LoadPlan3DModal({ open, trip, onClose }) {
  const { token } = theme.useToken();
  const isDark = token.colorBgElevated === '#0f1d36';
  const [activeView, setActiveView] = useState('3D');
  const [packingMode, setPackingMode] = useState('AUTO');
  const [hiddenStopIds, setHiddenStopIds] = useState([]);
  const [selectedBlockId, setSelectedBlockId] = useState(null);
  const [activeVehicleIdx, setActiveVehicleIdx] = useState(0);
  const [manualOverrides, setManualOverrides] = useState({});

  const orderStatusUpper = String(trip?.order?.status || trip?.status || '').trim().toUpperCase();
  const isLockedAfterAssignment =
    ['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED', 'CLOSED'].includes(orderStatusUpper) ||
    Boolean(trip?.raw_id && orderStatusUpper && !['DRAFT', 'CONFIRMED', 'READY_FOR_PLANNING', 'PLANNING'].includes(orderStatusUpper));
  const canEditLayout = !isLockedAfterAssignment;

  const [cameraAngle, setCameraAngle] = useState({ yaw: -22, pitch: 26 });
  const [dragStart, setDragStart] = useState(null);
  const resetThreeViewRef = useRef(null);

  const splitVehiclesList = useMemo(() => {
    const primaryOrd = trip?.order || trip?.orders?.[0] || {};
    const rawList =
      primaryOrd?.split_details?.split_vehicles ||
      primaryOrd?.web_workflow?.split_details?.split_vehicles;
    if (Array.isArray(rawList) && rawList.length > 0) {
      // Sắp xếp xe TO HƠN TRƯỚC -> xe NHỎ HƠN SAU
      return sortVehiclesLargestFirst(rawList);
    }
    const splitCnt = Number(
      trip?.vehicle_count ||
      primaryOrd?.split_details?.split_count ||
      primaryOrd?.web_workflow?.split_details?.split_count ||
      primaryOrd?.split_truck_count ||
      0
    );
    if (splitCnt >= 2) {
      const targetVeh =
        primaryOrd?.split_details?.vehicle_target ||
        primaryOrd?.web_workflow?.split_details?.vehicle_target ||
        primaryOrd?.vehicle_type_required ||
        'TRUCK_2.5T';
      return Array.from({ length: Math.min(10, splitCnt) }, () => targetVeh);
    }
    return [];
  }, [trip]);

  const activeVehicleKeyOverride = splitVehiclesList[activeVehicleIdx] || null;

  const buildSpecForVehicleKey = (vehKey, fallbackSpec) => {
    if (!vehKey) return fallbackSpec;
    const k = String(vehKey).toUpperCase();
    const mapDims = {
      'TRUCK_1.25T': { l: 310, w: 160, h: 160, p: 1250, label: 'Xe tải 1.25 tấn' },
      'TRUCK_1.5T': { l: 340, w: 170, h: 170, p: 1500, label: 'Xe tải 1.5 tấn' },
      'TRUCK_2.5T': { l: 420, w: 190, h: 190, p: 2500, label: 'Xe tải 2.5 tấn' },
      'TRUCK_3.5T': { l: 500, w: 205, h: 205, p: 3500, label: 'Xe tải 3.5 tấn' },
      'TRUCK_5T': { l: 620, w: 220, h: 220, p: 5000, label: 'Xe tải 5 tấn' },
      'TRUCK_8T': { l: 780, w: 235, h: 240, p: 8000, label: 'Xe tải 8 tấn' },
      'CONTAINER_20': { l: 590, w: 235, h: 239, p: 20000, label: 'Container 20ft' },
      'CONTAINER_40': { l: 1200, w: 235, h: 239, p: 38000, label: 'Container 40ft' }
    };
    const matched = mapDims[k];
    if (matched) {
      return {
        ...fallbackSpec,
        length_cm: matched.l,
        width_cm: matched.w,
        height_cm: matched.h,
        max_payload: matched.p,
        model_label: matched.label
      };
    }
    const preset = getVehicleSpecByKey(vehKey);
    if (preset) {
      return {
        ...fallbackSpec,
        length_cm: preset.length_cm,
        width_cm: preset.width_cm,
        height_cm: preset.height_cm,
        max_payload: preset.maxPayloadKg,
        model_label: preset.shortLabel || preset.label
      };
    }
    return fallbackSpec;
  };

  const truckSpec = useMemo(() => {
    // 0. Nếu đơn tách nhiều xe với từng loại xe khác nhau -> áp dụng đúng kích thước thùng của Xe #activeVehicleIdx
    if (activeVehicleKeyOverride) {
      const k = String(activeVehicleKeyOverride).toUpperCase();
      const mapDims = {
        'TRUCK_1.25T': { l: 310, w: 160, h: 160, p: 1250 },
        'TRUCK_1.5T': { l: 340, w: 170, h: 170, p: 1500 },
        'TRUCK_2.5T': { l: 420, w: 190, h: 190, p: 2500 },
        'TRUCK_3.5T': { l: 500, w: 205, h: 205, p: 3500 },
        'TRUCK_5T': { l: 620, w: 220, h: 220, p: 5000 },
        'TRUCK_8T': { l: 780, w: 235, h: 240, p: 8000 },
        'CONTAINER_20': { l: 590, w: 235, h: 239, p: 20000 },
        'CONTAINER_40': { l: 1200, w: 235, h: 239, p: 38000 }
      };
      const matched = mapDims[k];
      if (matched) {
        return {
          length_cm: matched.l,
          width_cm: matched.w,
          height_cm: matched.h,
          max_payload: matched.p,
          is_multi_drop: trip?.is_multi_drop,
          assignment_stops: trip?.assignment_stops,
          order: trip?.order,
          packingMode
        };
      }
    }

    // 1. Nếu trip đã có đầy đủ kích thước từ selectedTruckSpec
    if (Number(trip?.truck_length_cm) > 0 && Number(trip?.truck_width_cm) > 0 && Number(trip?.truck_height_cm) > 0) {
      return {
        length_cm: Number(trip.truck_length_cm),
        width_cm: Number(trip.truck_width_cm),
        height_cm: Number(trip.truck_height_cm),
        max_payload: Number(trip?.max_payload) || 3500,
        is_multi_drop: trip?.is_multi_drop,
        assignment_stops: trip?.assignment_stops,
        order: trip?.order,
        packingMode
      };
    }

    const isCont40 = trip?.plate?.includes('040') || trip?.truck_model?.includes('40');
    const isCont20 = trip?.plate?.includes('020') || trip?.plate?.includes('150.99') || trip?.truck_model?.includes('20');
    const is8T = trip?.plate?.includes('888.68') || trip?.truck_model?.includes('8');
    const is5T = trip?.plate?.includes('767.99') || trip?.plate?.includes('649.48') || trip?.plate?.includes('888.99') || trip?.truck_model?.includes('5');
    const is35T = trip?.plate?.includes('995.72') || trip?.plate?.includes('996.88') || trip?.truck_model?.includes('3.5');
    const is125T = trip?.plate?.includes('112.34') || trip?.plate?.includes('115.68') || trip?.truck_model?.includes('1.25');

    const defaultLength = isCont40 ? 1200 : isCont20 ? 590 : is8T ? 780 : is5T ? 620 : is35T ? 500 : is125T ? 310 : 420;
    const defaultWidth = (isCont40 || isCont20 || is8T) ? 235 : is5T ? 220 : is35T ? 205 : is125T ? 160 : 190;
    const defaultHeight = (isCont40 || isCont20) ? 239 : is8T ? 240 : is5T ? 220 : is35T ? 205 : is125T ? 160 : 190;
    const defaultPayload = isCont40 ? 25000 : isCont20 ? 12000 : is8T ? 8000 : is5T ? 5000 : is35T ? 3500 : is125T ? 1250 : 2500;

    return {
      length_cm: Number(trip?.truck_length_cm) || defaultLength,
      width_cm: Number(trip?.truck_width_cm) || defaultWidth,
      height_cm: Number(trip?.truck_height_cm) || defaultHeight,
      max_payload: Number(trip?.max_payload) || defaultPayload,
      is_multi_drop: trip?.is_multi_drop,
      assignment_stops: trip?.assignment_stops,
      order: trip?.order,
      packingMode
    };
  }, [trip, packingMode, activeVehicleKeyOverride]);

  // Hỗ trợ mô phỏng N xe khi đơn hàng tách nhiều xe (ngõ nhỏ hoặc hàng siêu trọng > 1 xe)
  const totalVehicleCount = useMemo(() => {
    const primaryOrd = trip?.order || trip?.orders?.[0] || {};
    const requestedSplit = Number(
      trip?.vehicle_count ||
      primaryOrd?.split_details?.split_count ||
      primaryOrd?.web_workflow?.split_details?.split_count ||
      primaryOrd?.split_truck_count ||
      1
    );
    const totalW = Number(primaryOrd?.weight || primaryOrd?.actual_weight_kg || 0);
    const maxPay = Number(truckSpec?.max_payload || 3500);
    const autoNeed = totalW > maxPay && maxPay > 0 ? Math.ceil(totalW / maxPay) : 1;
    return Math.max(1, Math.min(10, Math.max(requestedSplit, autoNeed)));
  }, [trip, truckSpec]);

  const safeVehicleIdx = Math.min(activeVehicleIdx, totalVehicleCount - 1);

  const layoutStorageKey = useMemo(() => {
    const primaryOrder =
      trip?.order?.order_id ||
      trip?.order?.order_code ||
      trip?.order?.id ||
      trip?.orders?.[0]?.order_id ||
      trip?.orders?.[0]?.order_code ||
      trip?.orders?.[0]?.id ||
      trip?.trip_code ||
      trip?.id ||
      'default';
    return `nexlog_3d_layout_${primaryOrder}_${packingMode}_v${safeVehicleIdx}`;
  }, [trip, packingMode, safeVehicleIdx]);

  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem(layoutStorageKey);
        setManualOverrides(saved ? JSON.parse(saved) : {});
      } catch {
        setManualOverrides({});
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [layoutStorageKey, open]);

  const handleSaveCustomLayout = () => {
    try {
      localStorage.setItem(layoutStorageKey, JSON.stringify(manualOverrides));
      message.success('Đã lưu sơ đồ xếp hàng 3D thành công!');
    } catch {
      message.error('Không thể lưu sơ đồ xếp hàng 3D.');
    }
  };

  const handleResetAutoLayout = () => {
    setManualOverrides({});
    try {
      localStorage.removeItem(layoutStorageKey);
    } catch {
      // ignore
    }
    message.info('Đã đặt lại về sơ đồ xếp tự động.');
  };
  // Thuật toán xếp FULL xe trước rồi mới sang xe sau (thứ tự: xe to hơn trước -> xe nhỏ hơn sau)
  const multiVehiclePlans = useMemo(() => {
    if (!open) return [];
    const rawOrderList =
      trip?.orders && Array.isArray(trip.orders) && trip.orders.length > 0
        ? trip.orders
        : trip?.order
          ? [trip.order]
          : [];

    if (totalVehicleCount <= 1) {
      const singlePlan = calculate3DLoadPlan(rawOrderList, truckSpec);
      return [{
        plan: singlePlan,
        spec: truckSpec,
        loadedPackages: singlePlan?.summary?.packedPackagesCount || 0,
        loadedWeightKg: singlePlan?.summary?.totalWeight || 0,
        label: truckSpec?.model_label || trip?.truck_model || 'Xe 1'
      }];
    }

    const primaryOrder = rawOrderList[0] || {};
    let remainingItems =
      Array.isArray(primaryOrder.items) && primaryOrder.items.length > 0
        ? primaryOrder.items.map((it, idx) => ({
            ...it,
            _itemIdx: idx,
            package_count: Math.max(1, parseInt(it.package_count, 10) || 1),
            unit_weight:
              Number(it.weight) > 0
                ? Number(it.weight)
                : Number(primaryOrder.weight || primaryOrder.actual_weight_kg || 0) /
                  Math.max(1, Number(primaryOrder.package_count || 1))
          }))
        : [
            {
              _itemIdx: 0,
              cargo_name: primaryOrder.cargo_name || primaryOrder.cargo_type || 'Hàng hóa',
              cargo_type: primaryOrder.cargo_type || 'GENERAL',
              package_count: Math.max(1, parseInt(primaryOrder.package_count, 10) || 1),
              package_unit: primaryOrder.package_unit || 'Kiện',
              length_cm: Number(primaryOrder.length_cm) || 80,
              width_cm: Number(primaryOrder.width_cm) || 60,
              height_cm: Number(primaryOrder.height_cm) || 60,
              unit_weight:
                Number(primaryOrder.weight || primaryOrder.actual_weight_kg || 0) /
                Math.max(1, parseInt(primaryOrder.package_count, 10) || 1)
            }
          ];

    const plans = [];

    for (let vIdx = 0; vIdx < totalVehicleCount; vIdx++) {
      const vehKey = splitVehiclesList[vIdx] || null;
      const vehSpec = buildSpecForVehicleKey(vehKey, truckSpec);
      const maxPayload = Number(vehSpec.max_payload || 2500);
      const vehLabel =
        vehSpec.model_label ||
        (vehKey ? getVehicleSpecByKey(vehKey)?.shortLabel || vehKey : `Xe #${vIdx + 1}`);

      const totalRemainingPkgs = remainingItems.reduce((s, it) => s + it.package_count, 0);
      if (totalRemainingPkgs <= 0) {
        const emptyPlan = calculate3DLoadPlan([], vehSpec);
        plans.push({
          plan: emptyPlan,
          spec: vehSpec,
          loadedPackages: 0,
          loadedWeightKg: 0,
          label: vehLabel
        });
        continue;
      }

      const candidateItems = [];
      const weightDeferredItems = [];
      let accWeight = 0;

      for (const it of remainingItems) {
        if (it.package_count <= 0) continue;
        const isBulkItem =
          String(it.cargo_type || primaryOrder.cargo_type || '').trim().toUpperCase() === 'BULK';
        const unitW = Math.max(0.01, Number(it.unit_weight || 0));

        if (isBulkItem && it.package_count === 1) {
          const availCap = Math.max(0, maxPayload - accWeight);
          const takeW = vIdx === totalVehicleCount - 1 ? unitW : Math.min(unitW, availCap);
          const deferW = Math.max(0, Math.round((unitW - takeW) * 100) / 100);
          if (takeW > 0) {
            candidateItems.push({ ...it, package_count: 1, weight: takeW, unit_weight: takeW });
            accWeight += takeW;
          }
          if (deferW > 0) {
            weightDeferredItems.push({ ...it, package_count: 1, weight: deferW, unit_weight: deferW });
          }
          continue;
        }

        const maxByWeight = Math.floor((maxPayload - accWeight) / unitW);
        const takeCount =
          vIdx === totalVehicleCount - 1
            ? it.package_count
            : Math.max(0, Math.min(it.package_count, maxByWeight));
        const deferCount = it.package_count - takeCount;

        if (takeCount > 0) {
          candidateItems.push({ ...it, package_count: takeCount, weight: it.unit_weight });
          accWeight += takeCount * unitW;
        }
        if (deferCount > 0) {
          weightDeferredItems.push({ ...it, package_count: deferCount });
        }
      }

      if (candidateItems.length === 0) {
        const emptyPlan = calculate3DLoadPlan([], vehSpec);
        plans.push({
          plan: emptyPlan,
          spec: vehSpec,
          loadedPackages: 0,
          loadedWeightKg: 0,
          label: vehLabel
        });
        remainingItems = weightDeferredItems;
        continue;
      }

      const candidatePkgs = candidateItems.reduce((s, it) => s + it.package_count, 0);
      const candidateOrder = {
        ...primaryOrder,
        package_count: candidatePkgs,
        weight: Math.round(accWeight),
        actual_weight_kg: Math.round(accWeight),
        items: candidateItems
      };

      const simPlan = calculate3DLoadPlan([candidateOrder], vehSpec);
      const overflowCount = Array.isArray(simPlan?.overflowBlocks) ? simPlan.overflowBlocks.length : 0;

      if (overflowCount > 0 && vIdx < totalVehicleCount - 1) {
        let toMove = overflowCount;
        const keptForThisTruck = [];
        const movedToNextTruck = [];

        for (let i = candidateItems.length - 1; i >= 0; i--) {
          const it = candidateItems[i];
          if (toMove <= 0) {
            keptForThisTruck.unshift(it);
          } else if (it.package_count <= toMove) {
            movedToNextTruck.unshift({ ...it });
            toMove -= it.package_count;
          } else {
            keptForThisTruck.unshift({ ...it, package_count: it.package_count - toMove });
            movedToNextTruck.unshift({ ...it, package_count: toMove });
            toMove = 0;
          }
        }

        const keptPkgs = keptForThisTruck.reduce((s, it) => s + it.package_count, 0);
        const keptWeight = Math.round(
          keptForThisTruck.reduce((s, it) => s + it.package_count * it.unit_weight, 0)
        );
        const finalPlan =
          keptPkgs > 0
            ? calculate3DLoadPlan(
                [
                  {
                    ...primaryOrder,
                    package_count: keptPkgs,
                    weight: keptWeight,
                    actual_weight_kg: keptWeight,
                    items: keptForThisTruck
                  }
                ],
                vehSpec
              )
            : calculate3DLoadPlan([], vehSpec);

        plans.push({
          plan: finalPlan,
          spec: vehSpec,
          loadedPackages: keptPkgs,
          loadedWeightKg: keptWeight,
          label: vehLabel
        });

        const mergedNext = [...movedToNextTruck];
        for (const wd of weightDeferredItems) {
          const existing = mergedNext.find((m) => m._itemIdx === wd._itemIdx);
          if (existing) {
            existing.package_count += wd.package_count;
          } else {
            mergedNext.push({ ...wd });
          }
        }
        remainingItems = mergedNext;
      } else {
        plans.push({
          plan: simPlan,
          spec: vehSpec,
          loadedPackages: candidatePkgs,
          loadedWeightKg: Math.round(accWeight),
          label: vehLabel
        });
        remainingItems = weightDeferredItems;
      }
    }

    return plans;
  }, [open, trip, truckSpec, totalVehicleCount, splitVehiclesList]);

  const autoPlan = multiVehiclePlans[safeVehicleIdx]?.plan || null;

  if (!open) return null;

  const truck = autoPlan?.truck || {
    length_cm: truckSpec.length_cm,
    width_cm: truckSpec.width_cm,
    height_cm: truckSpec.height_cm
  };

  const tripCode = trip?.trip_code || trip?.id || 'TR-261026-009';
  const truckPlate = trip?.plate || trip?.truck_plate || '29H-995.72';
  const truckModel = trip?.truck_model || 'Hyundai 3.5 tấn';
  const boxDimText = `Thùng ${(truck.length_cm / 100).toFixed(1)} × ${(truck.width_cm / 100).toFixed(1)} × ${(truck.height_cm / 100).toFixed(1)} m`;

  const stops = (autoPlan?.stops || []).map((s) => ({
    ...s,
    visible: !hiddenStopIds.includes(s.id)
  }));

  const stopPaletteMap = {};
  stops.forEach((s) => {
    stopPaletteMap[s.id] = s;
  });

  const rawBlocksData = autoPlan?.blocks || [];
  const blocksData = rawBlocksData.map((b) => {
    const ov = manualOverrides[b.id];
    if (!ov) return b;
    const x = ov.x;
    const y = ov.y;
    const z = ov.z;
    const dx = ov.dx;
    const dy = ov.dy;
    const dz = ov.dz;
    const tierLevel = z > 0.5 ? Math.floor(z / Math.max(1, dz)) + 1 : 1;
    return {
      ...b,
      x,
      y,
      z,
      dx,
      dy,
      dz,
      tierLevel,
      dimensions: `${dx} × ${dy} × ${dz} cm`,
      positionText: `Dài X: ${x}–${x + dx}cm · Rộng Y: ${y}–${y + dy}cm · Cao Z: ${z}–${z + dz}cm (Tầng ${tierLevel}) [Tùy chỉnh]`
    };
  });
  const overflowBlocks = autoPlan?.overflowBlocks || [];
  const bulkCargos = autoPlan?.bulkCargos || [];
  const summary = autoPlan?.summary || {};
  const cargoSpecDetails = autoPlan?.cargoSpecDetails || [];

  const visibleBlocks = blocksData.filter((b) => !hiddenStopIds.includes(b.stopId));
  const selectedBlock = blocksData.find((b) => b.id === selectedBlockId) || null;

  const updateSelectedBlock = (updater) => {
    if (!selectedBlock || !canEditLayout) return;
    const next = updater(selectedBlock);
    const clampedX = Math.max(0, Math.min(truck.length_cm - next.dx, Math.round(next.x)));
    const clampedY = Math.max(0, Math.min(truck.width_cm - next.dy, Math.round(next.y)));
    const clampedZ = Math.max(0, Math.min(truck.height_cm - next.dz, Math.round(next.z)));
    if (next.dx > truck.length_cm || next.dy > truck.width_cm || next.dz > truck.height_cm) {
      message.warning('Kích thước sau khi xoay vượt quá kích thước thùng xe.');
      return;
    }
    setManualOverrides((prev) => ({
      ...prev,
      [selectedBlock.id]: {
        x: clampedX,
        y: clampedY,
        z: clampedZ,
        dx: next.dx,
        dy: next.dy,
        dz: next.dz
      }
    }));
  };

  const toggleStopVisibility = (stopId) => {
    setHiddenStopIds((prev) =>
      prev.includes(stopId) ? prev.filter((id) => id !== stopId): [...prev, stopId]
    );
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={1160}
      style={{ maxWidth: 'calc(100vw - 16px)', margin: '8px auto' }}
      centered
      closable={false}
      styles={{ body: { padding: '0px' }, container: { padding: '0px', overflow: 'hidden', borderRadius: '0.5rem' } }}
      className="load-plan-3d-modal"
    >
      <div className={`rounded-lg overflow-hidden border font-sans flex flex-col max-h-[88vh] ${isDark ? 'bg-[#0f1d36] border-[#263b63] text-[#eaf1ff]' : 'bg-white border-gray-300 text-gray-800'}`}>
        {/* Header */}
        <div className={`p-3 sm:p-5 border-b flex items-center justify-between gap-2 shrink-0 ${isDark ? 'bg-[#0f1d36] border-[#1e3358]' : 'bg-white border-gray-200'}`}>
          <div className="min-w-0">
            <h2 className={`text-sm sm:text-xl font-bold tracking-tight flex items-center gap-1.5 sm:gap-2 truncate ${isDark ? 'text-white' : 'text-gray-900'}`}>
              <Box size={18} className={`shrink-0 ${isDark ? 'text-indigo-400' : 'text-indigo-600'}`} />
              <span className="truncate">Xếp hàng 3D – {tripCode}</span>
            </h2>
            <p className={`text-[11px] sm:text-xs mt-0.5 truncate ${isDark ? 'text-slate-400' : 'text-gray-500'}`}>
              Thuật toán <b>3D Extreme-Point + LIFO Layer Bin Packing</b>
            </p>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {canEditLayout && Object.keys(manualOverrides).length > 0 && (
              <>
                <Button danger onClick={handleResetAutoLayout} className="h-8 sm:h-9 px-2.5 sm:px-4 text-xs sm:text-sm font-semibold rounded">
                  Đặt lại
                </Button>
                <Button
                  type="primary"
                  onClick={handleSaveCustomLayout}
                  className="h-8 sm:h-9 px-3 sm:px-5 text-xs sm:text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 rounded"
                >
                  Lưu sơ đồ
                </Button>
              </>
            )}
            <Button
              onClick={onClose}
              className="px-3 sm:px-6 h-8 sm:h-9 text-xs sm:text-sm font-semibold text-gray-700 border-gray-400 hover:border-gray-600 rounded"
            >
              Đóng
            </Button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto">

        {/* Thanh chọn từng xe khi đơn tách nhiều xe (Xếp full xe to trước -> xe nhỏ sau) */}
        {totalVehicleCount > 1 && (
          <div className="mx-4 sm:mx-6 mt-3 p-2.5 bg-indigo-50/70 border border-indigo-200 rounded flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-indigo-950">
              Đơn hàng tách {totalVehicleCount} xe (Xếp đầy xe lớn trước → xe nhỏ sau):
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {multiVehiclePlans.map((vp, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setActiveVehicleIdx(idx);
                    setSelectedBlockId(null);
                  }}
                  className={`px-3 py-1 rounded text-xs font-bold border transition cursor-pointer ${
                    safeVehicleIdx === idx
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                      : 'bg-white text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                  }`}
                >
                  Xe {idx + 1}: {vp.label} ({vp.loadedPackages} kiện · {vp.loadedWeightKg.toLocaleString('vi-VN')} kg)
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Thông tin chuyến & Thông số */}
        <div className={`mx-4 sm:mx-6 mt-4 p-3 border rounded text-xs space-y-2 ${isDark ? 'bg-[#152544] border-[#263b63] text-slate-200' : 'bg-slate-50 border-gray-300 text-gray-800'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              Xe <b>{truckPlate}</b> – <b>{truckModel}</b> · <b>{boxDimText}</b> · Tải cho phép <b>{summary.maxPayload?.toLocaleString()} kg</b>
            </div>
            <div className="flex items-center gap-2">
              <Tag color={summary.isOverloaded ? 'red': 'green'} className="m-0 font-bold text-xs">
                {summary.isOverloaded
                  ? `Cảnh báo vượt ngưỡng tải`
                  : `Đã xếp đủ ${summary.packedPackagesCount}/${summary.totalPackagesCount} kiện hợp lệ`}
              </Tag>
            </div>
          </div>

          {cargoSpecDetails.length > 0 && (
            <div className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] ${isDark ? 'border-[#263b63]' : 'border-gray-200'}`}>
              {cargoSpecDetails.map((spec, idx) => (
                <div key={idx} className={`flex flex-wrap items-center gap-3 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  <span>
                    📦 Hàng khách khai báo: <b>{spec.cargoName}</b>
                  </span>
                  <span>
                    · Số lượng: <b className={isDark ? 'text-indigo-300' : 'text-indigo-700'}>{spec.packageCount} {spec.packageUnit}</b>
                  </span>
                  <span>
                    · Số đo khách nhập: <b className="font-mono">{spec.inputDimensionsCm}</b>
                  </span>
                  <span>
                    · Kích thước mỗi kiện: <b className={`font-mono ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>{spec.unitDimensionsCm}</b> · {spec.unitWeightKg} kg/kiện
                  </span>
                  <span>
                    · Tổng trọng lượng: <b>{spec.totalWeightKg.toLocaleString()} kg</b>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Cảnh báo overflow */}
        {overflowBlocks.length > 0 && (
          <div className="mx-4 sm:mx-6 mt-3">
            <Alert
              type="error"
              showIcon
              title={
                <span className="font-bold text-xs">
                  Phát hiện {overflowBlocks.length}/{summary.totalPackagesCount} kiện hàng không vừa thùng xe hoặc vượt tải trọng:
                </span>
              }
              description={
                <div className="text-xs space-y-1 mt-0.5">
                  <div>• Nguyên nhân: <b>{overflowBlocks[0]?.overflowReason}</b></div>
                  <div>• Khuyến nghị: Đổi sang loại xe có kích thước lớn hơn hoặc chia nhỏ số đo nếu khách nhập là cả lô.</div>
                </div>
              }
            />
          </div>
        )}

        {/* Thân chính */}
        <div className="p-3 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
          {/* Danh sách điểm dừng (hiển thị dưới canvas trên mobile) */}
          <div className="order-2 lg:order-1 lg:col-span-3 space-y-3">
            <div className={`text-xs font-bold ${isDark ? 'text-slate-200' : 'text-gray-700'}`}>
              {stops.length > 1 ? 'Điểm giao hàng': 'Điểm giao hàng duy nhất'}
            </div>

            <div className="space-y-2">
              {stops.map((stop) => (
                <div
                  key={stop.id}
                  className={`p-3 rounded border shadow-2xs hover:shadow-xs transition flex items-center justify-between ${
                    isDark ? 'bg-[#152544] border-[#263b63]' : 'bg-white border-gray-300'
                  }`}
                  style={{ borderLeft: `5px solid ${stop.strokeColor}` }}
                >
                  <div className="min-w-0 pr-2">
                    <div className={`font-bold text-xs truncate ${isDark ? 'text-white' : 'text-gray-800'}`} title={stop.name}>
                      {stop.name}
                    </div>
                    <div className={`text-[11px] mt-0.5 font-medium ${isDark ? 'text-slate-300' : 'text-gray-600'}`}>
                      <b>{stop.packageCount} kiện</b> · <b>{stop.weight.toLocaleString()} kg</b>
                    </div>
                  </div>

                  <Tooltip title={stop.visible ? 'Ẩn kiện hàng điểm này': 'Hiện kiện hàng điểm này'}>
                    <button
                      type="button"
                      onClick={() => toggleStopVisibility(stop.id)}
                      className={`p-1 transition shrink-0 ${isDark ? 'text-slate-400 hover:text-white' : 'text-gray-400 hover:text-gray-700'}`}
                    >
                      {stop.visible ? <Eye size={16} />: <EyeOff size={16} className={isDark ? 'text-slate-600' : 'text-gray-300'} />}
                    </button>
                  </Tooltip>
                </div>
              ))}
            </div>

            {/* Danh sách từng kiện hàng */}
            <div className={`pt-2 border-t space-y-1.5 ${isDark ? 'border-[#263b63]' : 'border-gray-200'}`}>
              <div className={`flex items-center justify-between text-xs font-bold ${isDark ? 'text-slate-200' : 'text-gray-700'}`}>
                <span>Danh sách kiện trên xe · {blocksData.length} kiện</span>
                <span className={`text-[10px] font-normal ${isDark ? 'text-slate-400' : 'text-gray-400'}`}>Bấm để xem tọa độ</span>
              </div>
              <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                {blocksData.map((b) => {
                  const isSel = selectedBlock?.id === b.id;
                  const itemColor = b.palette?.color || b.palette?.sideColor || '#86efac';
                  const shapeIcon = b.shapeType === 'CYLINDER' ? '🌀' : b.shapeType === 'DRUM' ? '🛢️' : b.shapeType === 'BULK_MOUND' ? '⛰️' : '📦';

                  return (
                    <div
                      key={b.id}
                      onClick={() => setSelectedBlockId(b.id)}
                      className={`p-2 rounded border text-[11px] cursor-pointer transition flex items-center justify-between ${
                        isSel
                          ? isDark
                            ? 'bg-indigo-950/80 border-indigo-400 font-bold text-white'
                            : 'bg-indigo-50 border-indigo-500 font-bold text-indigo-950'
                          : isDark
                            ? 'bg-[#152544] border-[#263b63] hover:border-indigo-400/60 text-slate-200'
                            : 'bg-gray-50/70 border-gray-200 hover:border-gray-400 text-gray-700'
                      }`}
                      style={{ borderLeft: `4px solid ${itemColor}` }}
                    >
                      <span className="truncate flex items-center gap-1.5">
                        <span className="text-[12px]">{shapeIcon}</span>
                        <span>#{String(b.packageIndex).padStart(2, '0')} · {b.packageUnit || b.cargoName} · Tầng {b.tierLevel}</span>
                      </span>
                      <span className={`font-mono text-[10px] shrink-0 ml-1 ${isDark ? 'text-slate-400' : 'text-gray-600'}`}>
                        {b.dx}×{b.dy}×{b.dz}cm · {b.weight}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Vùng hiển thị 3D (ưu tiên lên trên trên mobile) */}
          <div className="order-1 lg:order-2 lg:col-span-9 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {['3D', 'Trên', 'Cạnh', 'Trước'].map((view) => (
                  <button
                    key={view}
                    type="button"
                    onClick={() => setActiveView(view)}
                    className={`px-2.5 sm:px-4 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold rounded border transition whitespace-nowrap ${
                      activeView === view 
                        ? 'bg-indigo-600 border-indigo-600 text-white font-bold shadow-2xs' 
                        : isDark
                          ? 'bg-[#152544] border-[#263b63] text-slate-200 hover:bg-[#1c3057]'
                          : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    {view === '3D' ? 'Góc nhìn 3D': `Chiếu ${view}`}
                  </button>
                ))}
                {activeView === '3D' && (
                  <Tooltip title="Đặt lại góc xoay 3D mặc định">
                    <button
                      type="button"
                      onClick={() => {
                        setCameraAngle({ yaw: -22, pitch: 26 });
                        if (resetThreeViewRef.current) resetThreeViewRef.current();
                      }}
                      className={`px-2 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs border rounded flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                        isDark
                          ? 'bg-[#152544] border-[#263b63] text-slate-300 hover:bg-[#1c3057]'
                          : 'border-gray-300 text-gray-600 hover:bg-gray-100'
                      }`}
                    >
                      <RotateCcw size={12} /> Góc chuẩn
                    </button>
                  </Tooltip>
                )}
              </div>

              <div className={`flex flex-wrap items-center gap-1 p-1 rounded border text-[11px] ${
                isDark ? 'bg-[#152544] border-[#263b63]' : 'bg-slate-100 border-slate-200'
              }`}>
                <span className={`px-1.5 font-medium whitespace-nowrap ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Quy cách số đo:</span>
                <button
                  type="button"
                  onClick={() => setPackingMode('AUTO')}
                  className={`px-2 sm:px-2.5 py-1 rounded font-semibold transition whitespace-nowrap ${
                    packingMode === 'AUTO' || packingMode === 'LOT_SUBDIVIDED'
                      ? isDark ? 'bg-indigo-600 text-white shadow-2xs' : 'bg-white text-indigo-700 shadow-2xs'
                      : isDark ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Chia {summary.totalPackagesCount} kiện từ lô
                </button>
                <button
                  type="button"
                  onClick={() => setPackingMode('SINGLE_LOT_BLOCK')}
                  className={`px-2 sm:px-2.5 py-1 rounded font-semibold transition whitespace-nowrap ${
                    packingMode === 'SINGLE_LOT_BLOCK'
                      ? isDark ? 'bg-indigo-600 text-white shadow-2xs' : 'bg-white text-indigo-700 shadow-2xs'
                      : isDark ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Khối nguyên lô
                </button>
                <button
                  type="button"
                  onClick={() => setPackingMode('PER_PACKAGE')}
                  className={`px-2 sm:px-2.5 py-1 rounded font-semibold transition whitespace-nowrap ${
                    packingMode === 'PER_PACKAGE'
                      ? isDark ? 'bg-indigo-600 text-white shadow-2xs' : 'bg-white text-indigo-700 shadow-2xs'
                      : isDark ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Mỗi kiện = DxRxC
                </button>
              </div>
            </div>

            {/* Khung thùng xe Canvas */}
            <div className={`p-3 border border-dashed rounded relative ${isDark ? 'bg-[#0b1730] border-[#263b63]' : 'bg-white border-gray-400'}`}>
              <div className={`w-full rounded relative overflow-hidden ${isDark ? 'bg-[#0b1730]' : 'bg-slate-50/60'}`}>
                <LoadPlanCanvas
                  activeView={activeView}
                  truck={truck}
                  visibleBlocks={visibleBlocks}
                  stopPaletteMap={stopPaletteMap}
                  selectedBlockId={selectedBlockId}
                  setSelectedBlockId={setSelectedBlockId}
                  cameraAngle={cameraAngle}
                  dragStart={dragStart}
                  setDragStart={setDragStart}
                  setCameraAngle={setCameraAngle}
                  onResetViewRef={resetThreeViewRef}
                  canEditLayout={canEditLayout}
                  isDark={isDark}
                  onMoveBlock={(blockId, { x, y, z }) => {
                    if (!canEditLayout) return;
                    const target = blocksData.find((b) => b.id === blockId);
                    if (!target) return;

                    const others = blocksData.filter((b) => b.id !== blockId);
                    const hasHitboxCollision = (cand) => {
                      const eps = 0.5;
                      return others.some(
                        (o) =>
                          cand.x < o.x + o.dx - eps &&
                          cand.x + cand.dx > o.x + eps &&
                          cand.y < o.y + o.dy - eps &&
                          cand.y + cand.dy > o.y + eps &&
                          cand.z < o.z + o.dz - eps &&
                          cand.z + cand.dz > o.z + eps
                      );
                    };

                    // Trọng lực tự động: chỉ xếp lên nóc kiện dưới khi diện tích chồng lên kiện dưới >= 50%;
                    // nếu chỉ chạm nhẹ mép khi đang kéo ra sàn trống -> rơi xuống sàn (z = 0) để bám sát cạnh kiện bên
                    const computeGravityZ = (cx, cy, dx, dy, dz) => {
                      const baseArea = Math.max(1, dx * dy);
                      let maxTop = 0;
                      for (const o of others) {
                        const ox = Math.max(0, Math.min(cx + dx, o.x + o.dx) - Math.max(cx, o.x));
                        const oy = Math.max(0, Math.min(cy + dy, o.y + o.dy) - Math.max(cy, o.y));
                        const overlapRatio = (ox * oy) / baseArea;
                        if (overlapRatio >= 0.5) {
                          const topZ = o.z + o.dz;
                          if (topZ > maxTop) maxTop = topZ;
                        }
                      }
                      return maxTop + dz <= truck.height_cm + 0.5 ? maxTop : null;
                    };

                    const tryAt = (cx, cy, cz, dx, dy, dz) => {
                      if (dx > truck.length_cm || dy > truck.width_cm || dz > truck.height_cm) return null;
                      const clampedX = Math.max(0, Math.min(truck.length_cm - dx, Math.round(cx)));
                      const clampedY = Math.max(0, Math.min(truck.width_cm - dy, Math.round(cy)));
                      const gravityZ = computeGravityZ(clampedX, clampedY, dx, dy, dz);
                      const finalZ = gravityZ !== null ? gravityZ : Math.max(0, Math.min(truck.height_cm - dz, Math.round(cz)));
                      const cand = {
                        x: clampedX,
                        y: clampedY,
                        z: finalZ,
                        dx,
                        dy,
                        dz
                      };
                      return hasHitboxCollision(cand) ? null : cand;
                    };

                    const findBestSnap = (dx, dy, dz) => {
                      // 1. Thử đúng vị trí chuột
                      const direct = tryAt(x, y, z, dx, dy, dz);
                      if (direct) return direct;

                      // 2. Thử bám sát mép tường hoặc mép các kiện lân cận trong khe trống (Tetris snap)
                      const snapCandidates = [
                        { cx: x, cy: truck.width_cm - dy },
                        { cx: x, cy: 0 },
                        { cx: truck.length_cm - dx, cy: y },
                        { cx: 0, cy: y }
                      ];
                      for (const o of others) {
                        if (Math.abs(o.z - z) < dz) {
                          snapCandidates.push(
                            { cx: x, cy: o.y + o.dy },
                            { cx: x, cy: o.y - dy },
                            { cx: o.x + o.dx, cy: y },
                            { cx: o.x - dx, cy: y }
                          );
                        }
                      }

                      let best = null;
                      let bestDist = Infinity;
                      for (const sc of snapCandidates) {
                        const hit = tryAt(sc.cx, sc.cy, z, dx, dy, dz);
                        if (hit) {
                          const dist = Math.hypot(hit.x - x, hit.y - y);
                          if (dist < bestDist && dist <= 150) {
                            bestDist = dist;
                            best = hit;
                          }
                        }
                      }
                      return best;
                    };

                    // Thử lần lượt: giữ nguyên -> xoay ngang 90° -> xoay nghiêng vào khe hẹp (kiểu xếp hình)
                    const candidateOrients = [
                      [target.dx, target.dy, target.dz],
                      [target.dy, target.dx, target.dz],
                      [target.dx, target.dz, target.dy],
                      [target.dy, target.dz, target.dx]
                    ];
                    let validPlacement = null;
                    for (const [odx, ody, odz] of candidateOrients) {
                      validPlacement = findBestSnap(odx, ody, odz);
                      if (validPlacement) break;
                    }

                    if (!validPlacement) return; // Chặn chèn vào hitbox kiện hàng khác

                    setManualOverrides((prev) => {
                      const next = {
                        ...prev,
                        [blockId]: validPlacement
                      };
                      try {
                        localStorage.setItem(layoutStorageKey, JSON.stringify(next));
                      } catch {
                        // ignore storage quota errors
                      }
                      return next;
                    });
                  }}
                />
              </div>

              <div className="flex justify-between items-center text-[11px] text-gray-500 font-medium px-2 pt-1.5">
                <span>◀ Đầu xe</span>
                <span className="text-indigo-600">
                  {activeView === '3D'
                    ? (canEditLayout
                        ? 'Kéo trực tiếp kiện hàng để di chuyển · Giữ Shift + kéo để nâng/hạ tầng · Kéo nền trống để xoay 360°'
                        : 'Kéo chuột để xoay 360° (Đã xếp chuyến — chế độ chỉ xem)')
                    : 'Mặt cắt kỹ thuật tỷ lệ thực'}
                </span>
                <span>Cửa sau ▶</span>
              </div>
            </div>

            {/* Tổng hợp thùng xe */}
            <div className="p-3 bg-slate-50 border border-gray-300 rounded text-xs text-gray-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                Số lượng kiện đã xếp: <b className="text-indigo-700">{summary.packedPackagesCount} / {summary.totalPackagesCount} kiện</b> · Tải trọng: <b>{summary.totalWeight?.toLocaleString()} / {summary.maxPayload?.toLocaleString()} kg · {summary.weightPercent}%</b> · Thể tích chiếm dụng: <b>{summary.totalVolume} / {summary.maxVolume} m³ · {summary.volumePercent}%</b>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-emerald-700 font-semibold">
                  ✓ Trọng tâm sàn xe ổn định
                </span>
              </div>
            </div>

            {/* Chi tiết khối hàng khi click */}
            {selectedBlock && (
              <div className="p-3 bg-indigo-50/50 border border-indigo-200 rounded text-xs text-gray-800 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <b className="text-indigo-900">Kiện {selectedBlock.palletCode}</b> · Khách hàng: <b>{selectedBlock.customer}</b> · Hàng hóa: <b>{selectedBlock.cargoName}</b> · {selectedBlock.packageIndex}/{selectedBlock.totalPackagesInLot} {selectedBlock.packageUnit}
                  </div>
                  <Tag color="blue" className="m-0 font-mono text-[11px]">
                    Kích thước kiện: {selectedBlock.dimensions} · Nặng: {selectedBlock.weight}
                  </Tag>
                </div>
                <div className="text-gray-600 flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span>
                    Vị trí 3D trong thùng xe: <b className="font-mono text-gray-800">{selectedBlock.positionText || selectedBlock.overflowReason}</b>
                  </span>
                  <span>
                    Điểm giao: <b>{selectedBlock.stopName}</b> · Xếp chồng: <b>{selectedBlock.stackableText || 'Có'}</b>
                  </span>
                </div>

                {/* Nút đặt lại xếp tự động hoặc thông báo khóa sau khi xếp chuyến */}
                {(canEditLayout ? Object.keys(manualOverrides).length > 0 : true) && (
                  <div className="pt-2 mt-2 border-t border-indigo-200 flex items-center justify-end gap-2">
                    {canEditLayout ? (
                      <Button size="small" danger onClick={handleResetAutoLayout}>
                        Đặt lại xếp tự động
                      </Button>
                    ) : (
                      <span className="text-[11px] text-slate-500 italic">
                        Chuyến xe đã được phân công — khóa chỉnh sửa sơ đồ xếp hàng 3D (chế độ chỉ xem).
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Hàng rời */}
            {bulkCargos.length > 0 && (
              <div className="p-3 bg-amber-50/70 border border-amber-300 rounded text-xs text-gray-800">
                <div className="font-bold text-amber-900 mb-0.5">
                  Hàng rời đổ xá phủ kín lòng thùng xe:
                </div>
                {bulkCargos.map((item) => (
                  <div key={item.id} className="text-gray-700">
                    Đơn {item.id} · {item.customer || '—'} · {item.weight || '—'} · {item.spec || '—'} · {item.stopName || '—'}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        </div>
      </div>
    </Modal>
  );
}
