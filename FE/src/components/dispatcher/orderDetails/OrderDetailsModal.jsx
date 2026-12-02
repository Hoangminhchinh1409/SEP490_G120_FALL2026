'use client';
import { useState, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Modal, Tabs, Tag, message } from 'antd';
import {
  getCoordsFromAddress,
  calculateAlsPricing,
  analyzeVehicleRecommendation,
  sortVehiclesLargestFirst,
  getVehicleSpecByKey,
  VEHICLE_SPECS
} from '../../../data/dispatcherPresets';
import { orderApi } from '../../../api/orderApi';

const CancelOrderModal = dynamic(() => import('./CancelOrderModal'), { ssr: false });
const DocumentAssistantDrawer = dynamic(() => import('./DocumentAssistantDrawer'), { ssr: false });
const LoadPlan3DModal = dynamic(() => import('../loadPlan/LoadPlan3DModal'), { ssr: false });
const SplitOrderModal = dynamic(() => import('./SplitOrderModal'), { ssr: false });

// Subcomponents đã được tách module
import OrderOverviewTab from './OrderOverviewTab';
import OrderDocumentsTab from './OrderDocumentsTab';
import OrderContractTab from './OrderContractTab';
import OrderFinancialTab from './OrderFinancialTab';
import OrderHoldAndRedeliveryTab from './OrderHoldAndRedeliveryTab';
import { RejectDocModal } from './RejectDocModal';
import { useOrderDocumentActions } from './useOrderDocumentActions';
import {
  OrderDetailsModalTitle,
  OrderDetailsModalFooter
} from './OrderDetailsHeaderAndFooter';

// Danh mục phụ phí chuẩn hóa (BR-23)
const EXTRA_FEE_TYPES = [
  { value: 'SURCHARGE', label: 'SURCHARGE — Phụ phí bốc xếp / cầu đường / phát sinh' },
  { value: 'WAITING', label: 'WAITING — Phí chờ đợi quá giờ miễn phí' },
  { value: 'COLLECTION_ON_BEHALF', label: 'COLLECTION_ON_BEHALF — Thu/chi hộ (không VAT)' }
];

export default function OrderDetailsModal({ open, order, onCancel, onUpdateOrder, readOnly = false }) {
  if (!open || !order) return null;

  return (
    <OrderDetailsModalContent
      key={`${order.id || order.order_id}`}
      open={open}
      order={order}
      onCancel={onCancel}
      onUpdateOrder={onUpdateOrder}
      readOnly={readOnly}
    />
  );
}

function OrderDetailsModalContent({ open, order, onCancel, onUpdateOrder, readOnly = false }) {
  const router = useRouter();
  const isClosed = order.status === 'CANCELLED' || order.status === 'CLOSED';
  const isLocked =
    isClosed ||
    [
      'READY_FOR_PLANNING',
      'ASSIGNED',
      'ACCEPTED',
      'PICKED_UP',
      'IN_TRANSIT',
      'HANDED_OVER_VENDOR',
      'DELIVERED',
      'DELIVERED_EXCEPTION'
    ].includes(order.status);

  // Xác định tab mặc định dựa trên trạng thái đơn hàng
  const defaultTab =
    order.targetTab ||
    (order.status === 'DRAFT' ? '1' : order.status === 'CONFIRMED' ? '2' : '1');

  const [activeTab, setActiveTab] = useState(defaultTab);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [splitModalOpen, setSplitModalOpen] = useState(false);
  const [savingPrice, setSavingPrice] = useState(false);

  // State Giá thỏa thuận, Phương án xe đề xuất, Lý do điều chỉnh lại giá
  const [currentAgreedPrice, setCurrentAgreedPrice] = useState(order.agreed_price || 0);
  const [adjustmentReason, setAdjustmentReason] = useState('');
  const [proposedVehicleType, setProposedVehicleType] = useState(
    order.proposed_vehicle_type ||
      order.web_workflow?.proposed_vehicle_type ||
      order.vehicle_type_required ||
      'TRUCK_2.5T'
  );
  const [vehicleAnalysisNote, setVehicleAnalysisNote] = useState(
    order.vehicle_analysis_note || order.web_workflow?.vehicle_analysis_note || ''
  );
  const [proposedSplitVehicles, setProposedSplitVehicles] = useState(() => {
    const rawSplit = order.split_details || order.web_workflow?.split_details || null;
    if (Array.isArray(rawSplit?.split_vehicles) && rawSplit.split_vehicles.length >= 2) {
      return sortVehiclesLargestFirst(rawSplit.split_vehicles);
    }
    if (Number(rawSplit?.split_count) >= 2) {
      const target = rawSplit.vehicle_target || order.vehicle_type_required || 'TRUCK_2.5T';
      return Array.from({ length: Number(rawSplit.split_count) }, () => target);
    }
    return [];
  });

  // State Modal mô phỏng xếp xe 3D
  const [is3DModalOpen, setIs3DModalOpen] = useState(false);
  const [selected3DVehicleType, setSelected3DVehicleType] = useState(null);

  // State Tuyến đường & Ước tính
  const [routeInfo, setRouteInfo] = useState({
    distanceKm: order.estimated_distance_km || 35.5,
    durationMins: order.estimated_duration_mins || 45
  });

  const [assistantDrawerOpen, setAssistantDrawerOpen] = useState(false);

  // Custom hook quản lý chứng từ & đính kèm hợp đồng
  const {
    documents,
    setDocuments,
    hasRejectedDocs,
    isDocsApprovedStage,
    confirmingDocs,
    rejectDocModalOpen,
    setRejectDocModalOpen,
    rejectingDocKey,
    setRejectingDocKey,
    rejectDocReason,
    setRejectDocReason,
    submittingRejectDoc,
    contractUploaded,
    uploadingContract,
    newDocName,
    setNewDocName,
    selectedSpecializedDoc,
    setSelectedSpecializedDoc,
    fileInputRef,
    contractInputRef,
    triggerUploadDoc,
    handleFileChange,
    handleContractFileChange,
    handleApproveDoc,
    handleRejectDoc,
    handleConfirmRejectDoc,
    handleAddCustomDoc,
    handleApplyAssistantRecommendations,
    handleDeleteCustomDoc,
    handleConfirmAllDocuments
  } = useOrderDocumentActions({
    order,
    onUpdateOrder,
    currentAgreedPrice
  });

  // State Phụ phí phát sinh (sync theo prop không dùng setState trong useEffect)
  const [extraFees, setExtraFees] = useState(order.extra_fees_list || []);
  const [prevOrderKey, setPrevOrderKey] = useState(`${order.id || order.order_id}_${(order.extra_fees_list || []).length}`);
  const curOrderKey = `${order.id || order.order_id}_${(order.extra_fees_list || []).length}`;
  if (curOrderKey !== prevOrderKey) {
    setPrevOrderKey(curOrderKey);
    setExtraFees(order.extra_fees_list || []);
  }
  const [newFeeType, setNewFeeType] = useState(EXTRA_FEE_TYPES[0].value);
  const [newFeeAmount, setNewFeeAmount] = useState(0);
  const [newFeeReason, setNewFeeReason] = useState('');

  // Phân tích gợi ý chọn xe (nếu đơn tách nhiều xe -> đánh giá theo tổng sức chứa N xe)
  const vehicleRecommendation = useMemo(() => {
    const splitVehicles =
      Array.isArray(proposedSplitVehicles) && proposedSplitVehicles.length >= 2
        ? sortVehiclesLargestFirst(proposedSplitVehicles)
        : [];
    return analyzeVehicleRecommendation({
      actualWeightKg: parseFloat(order.weight || order.weight_kg || 0),
      chargeableWeightKg: parseFloat(
        order.chargeable || order.chargeable_weight || order.weight || 0
      ),
      length_cm: parseFloat(order.length_cm || 0),
      width_cm: parseFloat(order.width_cm || 0),
      height_cm: parseFloat(order.height_cm || 0),
      package_count: parseInt(order.package_count, 10) || 1,
      items: order.items || [],
      customerRequestedVehicle:
        order.customer_requested_vehicle || order.vehicle_type_required || 'TRUCK_2.5T',
      splitVehicles
    });
  }, [order, proposedSplitVehicles]);

  // Tính giá cước sàn gợi ý (nếu tách N xe -> cộng cước vận tải của đủ N xe + 1 lần phí hải quan/bốc xếp của đơn)
  const pricingBreakdown = useMemo(() => {
    const dist = parseFloat(routeInfo.distanceKm) || 35.5;
    const weight = parseFloat(
      order.chargeable || order.chargeable_weight || order.weight || 1000
    );
    const vehicleType =
      proposedVehicleType || order.vehicle_type_required || order.vehicle_type || 'TRUCK_2.5T';
    const timeSlot = order.operating_time_slot || 'FULL_DAY';
    const isUnloading = order.loading_unloading_required === true;
    const isCustoms = order.customs_service_required === true;

    const sortedSplit =
      Array.isArray(proposedSplitVehicles) && proposedSplitVehicles.length >= 2
        ? sortVehiclesLargestFirst(proposedSplitVehicles)
        : [];

    if (sortedSplit.length >= 2) {
      const perTruckBreakdown = sortedSplit.map((vKey, idx) => {
        const res = calculateAlsPricing({
          distanceKm: dist,
          chargeableWeightKg: Math.round(weight / sortedSplit.length),
          vehicleType: vKey,
          timeSlot,
          pickupAddress: order.pickup || order.pickup_address || '',
          deliveryAddress: order.dropoff || order.delivery_address || '',
          loadingUnloadingRequired: idx === 0 ? isUnloading : false,
          customsServiceRequired: idx === 0 ? isCustoms : false
        });
        const spec = getVehicleSpecByKey(vKey);
        return {
          index: idx + 1,
          vehicleType: vKey,
          label: spec?.label || vKey,
          shortLabel: spec?.shortLabel || spec?.label || vKey,
          baseFare: res.baseTransportFee,
          isFixedRoute: res.isFixedRoute,
          routeName: res.routeName,
          loadingFee: res.loadingFee,
          customsFee: res.customsFee
        };
      });
      const totalBaseFare = perTruckBreakdown.reduce((s, t) => s + (t.baseFare || 0), 0);
      const loadingFee = perTruckBreakdown[0]?.loadingFee || 0;
      const customsFee = perTruckBreakdown[0]?.customsFee || 0;
      const totalRate = totalBaseFare + loadingFee + customsFee;

      return {
        dist,
        weight,
        vehicleType: sortedSplit[0],
        timeSlot,
        isMultiTruck: true,
        splitCount: sortedSplit.length,
        splitSummaryLabel: perTruckBreakdown.map((t) => t.shortLabel).join(' + '),
        perTruckBreakdown,
        isFixedRoute: perTruckBreakdown[0]?.isFixedRoute || false,
        routeName: perTruckBreakdown[0]?.routeName || '',
        baseFare: totalBaseFare,
        loadingFee,
        customsFee,
        totalRaw: totalRate,
        totalRounded: totalRate
      };
    }

    const alsPricing = calculateAlsPricing({
      distanceKm: dist,
      chargeableWeightKg: weight,
      vehicleType,
      timeSlot,
      pickupAddress: order.pickup || order.pickup_address || '',
      deliveryAddress: order.dropoff || order.delivery_address || '',
      loadingUnloadingRequired: isUnloading,
      customsServiceRequired: isCustoms
    });

    return {
      dist,
      weight,
      vehicleType,
      timeSlot,
      isMultiTruck: false,
      splitCount: 1,
      splitSummaryLabel: '',
      perTruckBreakdown: [],
      isFixedRoute: alsPricing.isFixedRoute,
      routeName: alsPricing.routeName,
      baseFare: alsPricing.baseTransportFee,
      loadingFee: alsPricing.loadingFee,
      customsFee: alsPricing.customsFee,
      totalRaw: alsPricing.totalRate,
      totalRounded: alsPricing.totalRate
    };
  }, [routeInfo, order, proposedVehicleType, proposedSplitVehicles]);

  const estimatedBaselineRate = pricingBreakdown.totalRounded;

  // Tổng các khoản phụ phí phát sinh (chỉ cộng các khoản đã xác nhận, không cộng Proposed / Rejected)
  const totalExtraFees = useMemo(() => {
    return extraFees
      .filter(
        (item) => !['PROPOSED', 'REJECTED'].includes(String(item.status || '').toUpperCase())
      )
      .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  }, [extraFees]);

  // Chuẩn hóa địa chỉ điểm lấy và điểm giao
  const pickupAddress = useMemo(() => {
    return (
      order.pickup ||
      order.pickup_address ||
      order.pickup_location?.address ||
      'Kho ALS Cảng HKQT Nội Bài'
    );
  }, [order]);

  const deliveryAddress = useMemo(() => {
    return (
      order.dropoff ||
      order.delivery_address ||
      order.delivery_location?.address ||
      'KCN Tiên Sơn, Bắc Ninh'
    );
  }, [order]);

  // Tọa độ
  const pickupCoords = useMemo(() => {
    if (order.pickup_coords?.lat && order.pickup_coords?.lng) return order.pickup_coords;
    if (order.pickup_location?.lat && order.pickup_location?.lng) {
      return {
        lat: parseFloat(order.pickup_location.lat),
        lng: parseFloat(order.pickup_location.lng)
      };
    }
    return getCoordsFromAddress(pickupAddress, 'A');
  }, [order, pickupAddress]);

  const deliveryCoords = useMemo(() => {
    if (order.dropoff_coords?.lat && order.dropoff_coords?.lng) return order.dropoff_coords;
    if (order.delivery_coords?.lat && order.delivery_coords?.lng) return order.delivery_coords;
    if (order.delivery_location?.lat && order.delivery_location?.lng) {
      return {
        lat: parseFloat(order.delivery_location.lat),
        lng: parseFloat(order.delivery_location.lng)
      };
    }
    return getCoordsFromAddress(deliveryAddress, 'B');
  }, [order, deliveryAddress]);

  // 1. Chốt giá cước thỏa thuận
  const handleConfirmPriceAndOrder = async () => {
    if (!currentAgreedPrice || currentAgreedPrice <= 0) {
      message.error('Vui lòng nhập giá cước thỏa thuận đã chốt với khách hàng (> 0 VNĐ)!');
      return;
    }
    const previousQuotedPrice = Number(order.web_workflow?.agreed_price || order.agreed_price || 0);
    if (previousQuotedPrice > 0 && currentAgreedPrice !== previousQuotedPrice && !adjustmentReason.trim()) {
      message.error('Vui lòng nhập lý do điều chỉnh giá cước so với báo giá đã gửi khách hàng.');
      return;
    }

    try {
      setSavingPrice(true);
      await orderApi
        .uploadOrderDocuments(order.id || order.order_id, documents)
        .catch(console.error);

      const sortedSplit =
        Array.isArray(proposedSplitVehicles) && proposedSplitVehicles.length >= 2
          ? sortVehiclesLargestFirst(proposedSplitVehicles)
          : [];
      const isSplitPlan = sortedSplit.length >= 2;
      const finalSplitDetails = isSplitPlan
        ? {
            split_count: sortedSplit.length,
            vehicle_target: sortedSplit[0],
            split_vehicles: sortedSplit,
            reason:
              (order.split_details || order.web_workflow?.split_details)?.reason ||
              'Điều phối viên bổ sung phương án tách nhiều xe'
          }
        : null;
      const primaryVehicleType = isSplitPlan ? sortedSplit[0] : proposedVehicleType;

      const res = await orderApi.updateAgreedPrice(
        order.id || order.order_id,
        currentAgreedPrice,
        adjustmentReason.trim(),
        {
          proposed_vehicle_type: primaryVehicleType,
          vehicle_analysis_note: vehicleAnalysisNote.trim(),
          request_split_trucks: isSplitPlan,
          split_details: finalSplitDetails
        }
      );

      const isWebOrder = order.source === 'HOMEPAGE' || Boolean(order.customer_email);
      const selectedSpec = getVehicleSpecByKey(primaryVehicleType) || VEHICLE_SPECS[1];
      const updatedOrder = {
        ...order,
        status: isWebOrder ? 'DRAFT' : 'CONFIRMED',
        agreed_price: currentAgreedPrice,
        vehicle_type_required: primaryVehicleType,
        proposed_vehicle_type: primaryVehicleType,
        vehicle_analysis_note: vehicleAnalysisNote.trim(),
        request_split_trucks: isSplitPlan,
        split_details: finalSplitDetails,
        documents: documents,
        web_workflow: res?.web_workflow || {
          ...(order.web_workflow || {}),
          stage: 'PRICE_AGREED_BY_DISPATCHER',
          agreed_price: currentAgreedPrice,
          proposed_vehicle_type: primaryVehicleType,
          vehicle_analysis_note: vehicleAnalysisNote.trim(),
          request_split_trucks: isSplitPlan,
          split_details: finalSplitDetails,
          adjustment_reason: adjustmentReason.trim() || order.web_workflow?.adjustment_reason
        }
      };

      onUpdateOrder?.(updatedOrder);
      if (isWebOrder) {
        message.success(
          `Đã chốt phương án ${selectedSpec.label} & giá ${currentAgreedPrice.toLocaleString('vi-VN')} đ, đồng thời gửi email báo giá và yêu cầu chứng từ cho khách hàng!`
        );
      } else {
        message.success(
          `Đã chốt phương án ${selectedSpec.label} & giá ${currentAgreedPrice.toLocaleString('vi-VN')} đ! Đơn đã chuyển sang trạng thái Cần xác nhận chứng từ.`
        );
        setActiveTab('2');
      }
    } catch (err) {
      console.error(err);
      message.error(err.message || 'Lỗi khi cập nhật giá cước lên máy chủ');
    } finally {
      setSavingPrice(false);
    }
  };

  // 6. Thêm phụ phí phát sinh (lưu trực tiếp xuống BE)
  const handleAddExtraFee = async () => {
    if (!newFeeAmount || newFeeAmount <= 0) {
      message.error('Vui lòng nhập số tiền phụ phí hợp lệ (> 0)!');
      return;
    }

    try {
      const targetOrderId = order.id || order.order_id;
      const res = await orderApi.addOrderExtraFee(targetOrderId, {
        fee_type: newFeeType,
        amount: newFeeAmount,
        reason: newFeeReason || 'Phát sinh trong quá trình vận hành'
      });
      const savedFee = res?.extra_fee || {};
      const newFee = {
        id: savedFee.id || Date.now(),
        type: savedFee.fee_type || newFeeType,
        fee_type: savedFee.fee_type || newFeeType,
        amount: Number(savedFee.amount || newFeeAmount),
        reason: savedFee.reason || newFeeReason || 'Phát sinh trong quá trình vận hành',
        status: savedFee.status || 'Confirmed',
        created_at: savedFee.created_at || new Date().toISOString()
      };

      const updatedList = [...extraFees, newFee];
      setExtraFees(updatedList);
      setNewFeeAmount(0);
      setNewFeeReason('');

      onUpdateOrder?.({
        ...order,
        extra_fees_list: updatedList,
        extra_fees_surcharge: updatedList
          .filter((f) => String(f.status || '').toUpperCase() !== 'REJECTED')
          .reduce((s, f) => s + Number(f.amount || 0), 0)
      });
      message.success(res?.message || `Đã thêm phụ phí: ${newFee.type} (${newFee.amount.toLocaleString()} đ)`);
    } catch (err) {
      console.error('handleAddExtraFee Error:', err);
      message.error(err?.message || 'Lỗi khi lưu phụ phí lên máy chủ');
    }
  };

  // 7. Xử lý Hủy đơn hàng
  const handleExecuteCancel = async (cancelData) => {
    try {
      await orderApi.cancelOrder(order.id || order.order_id, cancelData);
    } catch (err) {
      console.error('cancelOrder error:', err);
      throw err;
    }
    onUpdateOrder?.({
      ...order,
      status: 'CANCELLED',
      cancellation_reason: cancelData.cancellation_reason,
      cancellation_fee: cancelData.cancellation_fee,
      cancelled_at: cancelData.cancelled_at
    });
    setCancelModalOpen(false);
  };

  const isWebOrder = order.source === 'HOMEPAGE';
  const effectiveReadOnly = readOnly || isClosed;

  // Cấu hình Tabs
  const tabItems = [
    {
      key: '1',
      label: <span className="font-semibold text-xs">Tổng quan &amp; Hàng hóa</span>,
      children: (
        <OrderOverviewTab
          order={order}
          readOnly={effectiveReadOnly}
          onUpdateOrder={onUpdateOrder}
          routeInfo={routeInfo}
          setRouteInfo={setRouteInfo}
          pickupAddress={pickupAddress}
          deliveryAddress={deliveryAddress}
          pickupCoords={pickupCoords}
          deliveryCoords={deliveryCoords}
          pricingBreakdown={pricingBreakdown}
          estimatedBaselineRate={estimatedBaselineRate}
          currentAgreedPrice={currentAgreedPrice}
          setCurrentAgreedPrice={setCurrentAgreedPrice}
          adjustmentReason={adjustmentReason}
          setAdjustmentReason={setAdjustmentReason}
          proposedVehicleType={proposedVehicleType}
          setProposedVehicleType={setProposedVehicleType}
          proposedSplitVehicles={proposedSplitVehicles}
          setProposedSplitVehicles={setProposedSplitVehicles}
          vehicleAnalysisNote={vehicleAnalysisNote}
          setVehicleAnalysisNote={setVehicleAnalysisNote}
          vehicleRecommendation={vehicleRecommendation}
          savingPrice={savingPrice}
          handleConfirmPriceAndOrder={handleConfirmPriceAndOrder}
          documents={documents}
          setDocuments={setDocuments}
          onOpenAssistant={!effectiveReadOnly ? () => setAssistantDrawerOpen(true) : null}
          onOpen3DModal={(vType) => {
            setSelected3DVehicleType(vType || proposedVehicleType);
            setIs3DModalOpen(true);
          }}
          onOpenSplitModal={
            !effectiveReadOnly && !isLocked && !isClosed && order.status === 'DRAFT'
              ? () => setSplitModalOpen(true)
              : null
          }
        />
      )
    }
  ];

  if (order.status !== 'DRAFT') {
    tabItems.push({
      key: '2',
      label: <span className="font-semibold text-xs">Kiểm duyệt Chứng từ</span>,
      children: (
        <OrderDocumentsTab
          order={order}
          readOnly={effectiveReadOnly}
          isWebOrder={isWebOrder}
          documents={documents}
          setDocuments={setDocuments}
          selectedSpecializedDoc={selectedSpecializedDoc}
          setSelectedSpecializedDoc={setSelectedSpecializedDoc}
          newDocName={newDocName}
          setNewDocName={setNewDocName}
          setAssistantDrawerOpen={setAssistantDrawerOpen}
          handleAddCustomDoc={handleAddCustomDoc}
          handleDeleteCustomDoc={handleDeleteCustomDoc}
          handleApproveDoc={handleApproveDoc}
          handleRejectDoc={handleRejectDoc}
          triggerUploadDoc={triggerUploadDoc}
          handleConfirmAllDocuments={handleConfirmAllDocuments}
          confirmingDocs={confirmingDocs}
        />
      )
    });

    tabItems.push({
      key: '3',
      label: (
        <span className="font-semibold text-xs flex items-center gap-1">
          <span>Hợp đồng vận tải</span>
          {order.contract_hardcopy_received && (
            <Tag color="green" className="m-0 text-[9px] px-1 py-0">
              Bản cứng
            </Tag>
          )}
        </span>
      ),
      children: (
        <OrderContractTab
          order={order}
          readOnly={effectiveReadOnly}
          currentAgreedPrice={currentAgreedPrice}
          proposedVehicleType={proposedVehicleType}
          currentProposedSpec={getVehicleSpecByKey(proposedVehicleType) || VEHICLE_SPECS[1]}
          onUpdateOrder={onUpdateOrder}
        />
      )
    });

    tabItems.push({
      key: '4',
      label: <span className="font-semibold text-xs">Tài chính &amp; Phụ phí</span>,
      children: (
        <OrderFinancialTab
          order={order}
          readOnly={effectiveReadOnly}
          currentAgreedPrice={currentAgreedPrice}
          totalExtraFees={totalExtraFees}
          extraFees={extraFees}
          setExtraFees={setExtraFees}
          newFeeType={newFeeType}
          setNewFeeType={setNewFeeType}
          newFeeAmount={newFeeAmount}
          setNewFeeAmount={setNewFeeAmount}
          newFeeReason={newFeeReason}
          setNewFeeReason={setNewFeeReason}
          extraFeeTypes={EXTRA_FEE_TYPES}
          handleAddExtraFee={handleAddExtraFee}
        />
      )
    });

    if (['CUSTOMS_HOLD', 'STORED_IN_WAREHOUSE', 'DELIVERED_EXCEPTION'].includes(order.status)) {
      tabItems.push({
        key: '6',
        label: <span className="font-semibold text-xs">Thông quan / Lưu kho &amp; Giao lại</span>,
        children: (
          <OrderHoldAndRedeliveryTab
            order={order}
            readOnly={effectiveReadOnly}
            onOrderUpdated={() => {
              onUpdateOrder?.();
            }}
          />
        )
      });
    }
  }

  const rejectingDocObj = documents.find((d) => d.key === rejectingDocKey);

  return (
    <>
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        className="hidden"
        accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx"
      />

      <input
        type="file"
        ref={contractInputRef}
        onChange={handleContractFileChange}
        className="hidden"
        accept=".pdf"
      />

      <Modal
        title={
          <OrderDetailsModalTitle
            order={order}
            hasRejectedDocs={hasRejectedDocs}
            isDocsApprovedStage={isDocsApprovedStage}
          />
        }
        open={open}
        onCancel={onCancel}
        width={980}
        footer={
          <OrderDetailsModalFooter
            order={order}
            isClosed={isClosed}
            readOnly={readOnly}
            onCancel={onCancel}
            savingPrice={savingPrice}
            handleConfirmPriceAndOrder={handleConfirmPriceAndOrder}
            isDocsApprovedStage={isDocsApprovedStage}
            confirmingDocs={confirmingDocs}
            hasRejectedDocs={hasRejectedDocs}
            handleConfirmAllDocuments={handleConfirmAllDocuments}
            contractUploaded={contractUploaded}
            uploadingContract={uploadingContract}
            onClickUploadScannedContract={() => {
              setActiveTab('3');
              if (order.source === 'HOMEPAGE' || order.source === 'Web') {
                return;
              }
              if (typeof window !== 'undefined') {
                setTimeout(() => {
                  if (contractInputRef.current) {
                    contractInputRef.current.value = '';
                    contractInputRef.current.click();
                  }
                }, 0);
              }
            }}
            onClickPlanTrip={() => {
              onCancel();
              router.push('/dispatcher/trips');
            }}
            onClickCancelOrder={() => setCancelModalOpen(true)}
          />
        }
      >
        <div className="py-1">
          <Tabs activeKey={activeTab} onChange={setActiveTab} items={tabItems} />
        </div>
      </Modal>

      {/* Modal nhập lý do từ chối chứng từ */}
      <RejectDocModal
        open={rejectDocModalOpen}
        onCancel={() => {
          setRejectDocModalOpen(false);
          setRejectingDocKey(null);
        }}
        rejectingDocObj={rejectingDocObj}
        rejectDocReason={rejectDocReason}
        setRejectDocReason={setRejectDocReason}
        onConfirm={handleConfirmRejectDoc}
        confirmLoading={submittingRejectDoc}
      />

      <CancelOrderModal
        open={cancelModalOpen}
        order={order}
        onCancel={() => setCancelModalOpen(false)}
        onConfirmCancel={handleExecuteCancel}
      />

      {/* Modal Tách đơn sang nhiều xe nhỏ theo chuẩn BR-29 */}
      {splitModalOpen && (
        <SplitOrderModal
          open={splitModalOpen}
          order={order}
          onCancel={() => setSplitModalOpen(false)}
          onSuccess={() => {
            onCancel?.();
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('nexlog_orders_updated'));
            }
          }}
        />
      )}

      <DocumentAssistantDrawer
        open={assistantDrawerOpen}
        onClose={() => setAssistantDrawerOpen(false)}
        onApplyRecommendations={handleApplyAssistantRecommendations}
        currentCargo={order.cargo_name || order.cargo_type || ''}
        order={order}
      />

      {/* Modal Mô phỏng xếp hàng 3D trong bước chốt xe với khách */}
      {is3DModalOpen && (() => {
        const sortedSplit3D =
          Array.isArray(proposedSplitVehicles) && proposedSplitVehicles.length >= 2
            ? sortVehiclesLargestFirst(proposedSplitVehicles)
            : [];
        const previewOrder =
          sortedSplit3D.length >= 2
            ? {
                ...order,
                request_split_trucks: true,
                split_details: {
                  ...(order.split_details || order.web_workflow?.split_details || {}),
                  split_count: sortedSplit3D.length,
                  vehicle_target: sortedSplit3D[0],
                  split_vehicles: sortedSplit3D
                }
              }
            : {
                ...order,
                request_split_trucks: false,
                split_details: null
              };
        const previewPrimaryVeh = sortedSplit3D[0] || selected3DVehicleType || proposedVehicleType;
        return (
          <LoadPlan3DModal
            open={is3DModalOpen}
            onClose={() => setIs3DModalOpen(false)}
            trip={{
              id: `PREVIEW-${order.id || order.order_id}`,
              trip_code: `XEM-XE-${previewPrimaryVeh}`,
              truck_model:
                getVehicleSpecByKey(previewPrimaryVeh)?.label ||
                'Xe tải ALS',
              plate: 'XE-DU-KIEN',
              truck_length_cm:
                getVehicleSpecByKey(previewPrimaryVeh)?.length_cm || 420,
              truck_width_cm:
                getVehicleSpecByKey(previewPrimaryVeh)?.width_cm || 190,
              truck_height_cm:
                getVehicleSpecByKey(previewPrimaryVeh)?.height_cm || 190,
              max_payload:
                getVehicleSpecByKey(previewPrimaryVeh)?.maxPayloadKg ||
                2500,
              order: previewOrder
            }}
          />
        );
      })()}
    </>
  );
}
