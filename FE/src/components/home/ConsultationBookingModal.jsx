import { useState, useMemo, useEffect } from 'react';
import { Modal, Form, Input, Checkbox, Button, message, Result } from 'antd';
import { Send, User, ShieldCheck } from 'lucide-react';
import { orderApi } from '../../api/orderApi';
import { 
  calculateRouteEstimate, 
  calculateAlsPricing, 
  calculateExportPickupSuggestion, 
  analyzeVehicleRecommendation,
  getVehicleSpecByKey,
  DEFAULT_ALS_WAREHOUSE
} from '../../data/dispatcherPresets';
import { ConsultationRouteSection, getLocalTodayYmd } from './consultation/ConsultationRouteSection';
import {
  ConsultationReceiverSection,
  ConsultationCargoSection,
  PUBLIC_FORM_MAX_ACTUAL_WEIGHT_KG,
  MSG52_TEXT
} from './consultation/ConsultationSections';
import {
  validateCargoItems,
  clearCargoFieldError,
  clampPackageCount,
  getItemUnit
} from './consultation/cargoValidation';
// Không đặt maxLength trên các ô này: trình duyệt sẽ cắt chuỗi dán vào trước khi kịp lọc
import { normalizePhoneInput, normalizeTaxCode } from './consultation/inputNormalizers';
import { validateVietnamAddressText } from '../common/inputs/LocationSearchInput';
import { checkAddressLocated } from '../../utils/addressValidation';

const CUSTOMS_SERVICE_FEE = 500000;
const NOTES_MAX_LENGTH = 1000;
const EMAIL_MAX_LENGTH = 100;

const ConsultationBookingModal = ({ open, onCancel, onSuccess }) => {
  const [form] = Form.useForm();
  const [submittedOrder, setSubmittedOrder] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [cargoErrors, setCargoErrors] = useState({});
  const [dbLocations, setDbLocations] = useState([]);
  
  // Quản lý chế độ chọn địa điểm: 'PRESET' hoặc 'CUSTOM'
  const [pickupMode, setPickupMode] = useState('PRESET');
  const [deliveryMode, setDeliveryMode] = useState('CUSTOM');
  const [selectedPickupPreset, setSelectedPickupPreset] = useState(undefined);
  const [selectedDeliveryPreset, setSelectedDeliveryPreset] = useState(undefined);
  const [customsServiceRequired, setCustomsServiceRequired] = useState(false);
  
  // Khởi tạo tọa độ mặc định ban đầu: Ga ALS Nội Bài
  const [pickupCoords, setPickupCoords] = useState({ lat: 21.2187, lng: 105.8042 });
  const [deliveryCoords, setDeliveryCoords] = useState(null);

  // Tải danh sách kho thực tế của ALS công khai (không cần đăng nhập tài khoản nhân viên)
  useEffect(() => {
    let active = true;
    const fetchLocations = async () => {
      try {
        const locs = await orderApi.getPublicLocations();
        const alsLocs = Array.isArray(locs) ? locs.filter(l => l.is_als_hub === true) : [];
        if (active && alsLocs.length > 0) {
          setDbLocations(alsLocs);
          const defaultAls = alsLocs.find(l => Number(l.raw_id) === 1) || alsLocs[0];
          const defaultAlsId = defaultAls.raw_id || defaultAls.id;
          const alsAddr = defaultAls.address || defaultAls.name;
          const alsCoords = {
            lat: defaultAls.lat || DEFAULT_ALS_WAREHOUSE.lat,
            lng: defaultAls.lng || DEFAULT_ALS_WAREHOUSE.lng
          };
          setSelectedPickupPreset(defaultAlsId);
          setSelectedDeliveryPreset(defaultAlsId);
          const currentDir = form.getFieldValue('shipping_direction') || 'IMPORT';
          if (currentDir === 'EXPORT') {
            form.setFieldsValue({ delivery_address: alsAddr });
            setDeliveryCoords(alsCoords);
          } else {
            form.setFieldsValue({ pickup_address: alsAddr });
            setPickupCoords(alsCoords);
          }
        }
      } catch (err) {
        console.warn('Không tải được danh sách kho ALS công khai:', err);
      }
    };
    if (open) {
      fetchLocations();
    }
    return () => { active = false; };
  }, [open, form]);

  // Danh sách nhiều loại hàng hóa (Multiple Cargo Items)
  const [cargoItems, setCargoItems] = useState([
    {
      id: 1,
      cargo_name: '',
      cargo_type: undefined,
      package_count: null,
      package_unit: '',
      length_cm: null,
      width_cm: null,
      height_cm: null,
      weight: null
    }
  ]);

  // Chiều vận chuyển: IMPORT hoặc EXPORT
  const [shippingDirection, setShippingDirection] = useState('IMPORT');

  const handleDirectionChange = (val) => {
    setShippingDirection(val);
    form.setFieldsValue({ shipping_direction: val });
    const alsLocs = dbLocations.filter(l => l.is_als_hub === true);
    const defaultAls = alsLocs.find(l => Number(l.raw_id) === 1) || alsLocs[0] || DEFAULT_ALS_WAREHOUSE;

    if (val === 'IMPORT') {
      setPickupMode('PRESET');
      setSelectedPickupPreset(defaultAls.raw_id || defaultAls.id);
      form.setFieldsValue({
        pickup_address: defaultAls.address || defaultAls.name,
        delivery_address: ''
      });
      setPickupCoords({ lat: defaultAls.lat || 21.2187, lng: defaultAls.lng || 105.8042 });
      setDeliveryCoords(null);
      setDeliveryMode('CUSTOM');
    } else {
      setDeliveryMode('PRESET');
      setSelectedDeliveryPreset(defaultAls.raw_id || defaultAls.id);
      form.setFieldsValue({
        pickup_address: '',
        delivery_address: defaultAls.address || defaultAls.name
      });
      setPickupCoords(null);
      setDeliveryCoords({ lat: defaultAls.lat || 21.2187, lng: defaultAls.lng || 105.8042 });
      setPickupMode('CUSTOM');
    }
  };

  const handleSelectPickupPreset = (val) => {
    setSelectedPickupPreset(val);
    setPickupMode('PRESET');
    const matched = dbLocations.find(l => (l.raw_id || l.id) === val);
    if (matched) {
      form.setFieldsValue({ pickup_address: matched.address || matched.name });
      setPickupCoords({ lat: matched.lat || 21.2187, lng: matched.lng || 105.8042 });
    }
  };

  const handleSelectDeliveryPreset = (val) => {
    setSelectedDeliveryPreset(val);
    setDeliveryMode('PRESET');
    const matched = dbLocations.find(l => (l.raw_id || l.id) === val);
    if (matched) {
      form.setFieldsValue({ delivery_address: matched.address || matched.name });
      setDeliveryCoords({ lat: matched.lat || 21.2187, lng: matched.lng || 105.8042 });
    }
  };

  // Ước tính cự ly ngầm khi có tọa độ
  const routeInfo = useMemo(() => {
    if (pickupCoords?.lat && pickupCoords?.lng && deliveryCoords?.lat && deliveryCoords?.lng) {
      return calculateRouteEstimate(pickupCoords.lat, pickupCoords.lng, deliveryCoords.lat, deliveryCoords.lng);
    }
    return { distanceKm: 0, durationMins: 0 };
  }, [pickupCoords, deliveryCoords]);

  // Tính tổng trọng lượng thực & trọng lượng tính cước theo chuẩn IATA / Vận tải đường bộ
  const totals = useMemo(() => {
    let totalActual = 0;
    let totalChargeable = 0;
    let totalCount = 0;

    cargoItems.forEach(item => {
      const unitW = Number(item.weight) || 0;
      const count = clampPackageCount(item.package_count);
      const totalItemWeight = unitW * count;
      totalActual += totalItemWeight;
      totalCount += count;

      if (item.cargo_type === 'BULK') {
        // Hàng rời tính theo trọng lượng thực
        totalChargeable += totalItemWeight;
      } else {
        const l = Number(item.length_cm) || 0;
        const wid = Number(item.width_cm) || 0;
        const h = Number(item.height_cm) || 0;
        // Quy đổi thể tích chuẩn IATA / Vận tải đường bộ hàng không: 1 m3 = 200 kg <=> (D x R x C cm) / 5000
        const itemVolWeight = ((l * wid * h) / 5000) * count;
        totalChargeable += Math.max(totalItemWeight, itemVolWeight);
      }
    });

    return {
      actualWeight: totalActual.toFixed(2),
      chargeableWeight: totalChargeable.toFixed(2),
      totalCount
    };
  }, [cargoItems]);

  const watchedValues = Form.useWatch([], form);

  // Phân tích gợi ý loại xe tự động (nếu khách chọn tách N xe -> đánh giá theo TỔNG sức chứa N xe)
  const vehicleRecommendation = useMemo(() => {
    const isSplit = Boolean(watchedValues?.request_split_trucks);
    const splitCnt = Math.max(2, Math.min(10, Number(watchedValues?.split_truck_count) || 2));
    const fallbackVeh = watchedValues?.split_target_vehicle || watchedValues?.vehicle_type_required || 'TRUCK_2.5T';
    const rawSplitList = Array.isArray(watchedValues?.split_vehicles) ? watchedValues.split_vehicles : [];
    const splitVehicles = isSplit
      ? Array.from({ length: splitCnt }, (_, idx) => rawSplitList[idx] || fallbackVeh)
      : [];
    return analyzeVehicleRecommendation({
      actualWeightKg: parseFloat(totals.actualWeight) || 0,
      chargeableWeightKg: parseFloat(totals.chargeableWeight) || 0,
      items: cargoItems.map((it) => ({ ...it, package_count: clampPackageCount(it.package_count) })),
      customerRequestedVehicle: watchedValues?.vehicle_type_required || 'TRUCK_2.5T',
      isCustomerContext: true,
      splitVehicles
    });
  }, [
    totals.actualWeight,
    totals.chargeableWeight,
    cargoItems,
    watchedValues?.vehicle_type_required,
    watchedValues?.request_split_trucks,
    watchedValues?.split_truck_count,
    watchedValues?.split_target_vehicle,
    watchedValues?.split_vehicles
  ]);

  // Ước tính giá cước chính xác theo Biểu giá chuẩn ALS
  const hasBothLocations = Boolean(
    (pickupCoords || form.getFieldValue('pickup_address')) && 
    (deliveryCoords || form.getFieldValue('delivery_address')) && 
    routeInfo.distanceKm > 0
  );

  const estimatedPricing = useMemo(() => {
    if (!hasBothLocations) {
      return { baseTransportFee: 0, loadingFee: 0, customsFee: 0, totalRate: 0, isFixedRoute: false };
    }
    return calculateAlsPricing({
      distanceKm: routeInfo.distanceKm,
      chargeableWeightKg: parseFloat(totals.chargeableWeight) || 0,
      vehicleType: watchedValues?.vehicle_type_required || 'TRUCK_2.5T',
      timeSlot: watchedValues?.operating_time_slot || 'FULL_DAY',
      pickupAddress: watchedValues?.pickup_address || (form.getFieldValue('pickup_address') || ''),
      deliveryAddress: watchedValues?.delivery_address || (form.getFieldValue('delivery_address') || ''),
      loadingUnloadingRequired: watchedValues?.loading_unloading_required === true,
      customsServiceRequired: customsServiceRequired
    });
  }, [
    hasBothLocations,
    routeInfo.distanceKm,
    totals.chargeableWeight,
    watchedValues?.vehicle_type_required,
    watchedValues?.operating_time_slot,
    watchedValues?.pickup_address,
    watchedValues?.delivery_address,
    watchedValues?.loading_unloading_required,
    customsServiceRequired,
    form
  ]);

  const flightDatetime = watchedValues?.flight_datetime;
  const exportPickupSuggestion = useMemo(() => {
    if (shippingDirection !== 'EXPORT' || !flightDatetime) return null;
    return calculateExportPickupSuggestion(flightDatetime, routeInfo.distanceKm || 30);
  }, [shippingDirection, flightDatetime, routeInfo.distanceKm]);

  const handleAddCargoItem = () => {
    setCargoItems(prev => [
      ...prev,
      {
        id: Date.now(),
        cargo_name: '',
        cargo_type: undefined,
        package_count: null,
        package_unit: '',
        length_cm: null,
        width_cm: null,
        height_cm: null,
        weight: null
      }
    ]);
  };

  const handleRemoveCargoItem = (id) => {
    if (cargoItems.length <= 1) {
      message.warning('Đơn hàng cần tối thiểu 1 loại hàng hóa!');
      return;
    }
    setCargoItems(prev => prev.filter(it => it.id !== id));
    setCargoErrors(prev => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleUpdateCargoItem = (id, field, value) => {
    setCargoItems(prev => prev.map(it => {
      if (it.id !== id) return it;
      const next = { ...it, [field]: value };
      // Hàng rời tính theo chuyến: tự điền đơn vị nếu khách chưa chọn
      if (field === 'cargo_type' && value === 'BULK' && !it.package_unit) next.package_unit = 'Chuyến';
      return next;
    }));
    setCargoErrors(prev => {
      let next = clearCargoFieldError(prev, id, field);
      // Đổi sang hàng rời thì không còn kiểm tra kích thước
      if (field === 'cargo_type' && value === 'BULK') next = clearCargoFieldError(next, id, 'dimensions');
      return next;
    });
  };

  const handleSubmit = async () => {
    // Kiểm tra hàng hóa trước để lỗi của form và của từng mặt hàng hiện cùng lúc
    const nextCargoErrors = validateCargoItems(cargoItems);
    setCargoErrors(nextCargoErrors);
    const firstErrorItem = cargoItems.find((it) => nextCargoErrors[it.id]);

    try {
      let formValues;
      try {
        formValues = await form.validateFields();
      } catch (validationErr) {
        if (validationErr?.errorFields) {
          form.scrollToField(validationErr.errorFields[0]?.name, { behavior: 'smooth', block: 'center' });
          message.error('Vui lòng kiểm tra lại các ô được đánh dấu đỏ');
          return;
        }
        throw validationErr;
      }

      if (firstErrorItem) {
        const idx = cargoItems.indexOf(firstErrorItem);
        document.getElementById(`cargo-item-${firstErrorItem.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        message.error(`Mặt hàng #${idx + 1} chưa hợp lệ, vui lòng kiểm tra các ô được đánh dấu đỏ`);
        return;
      }

      const phoneRegex = /^(0[35789])[0-9]{8}$/;
      const cleanCustomerPhone = String(formValues.customer_phone || '').trim().replace(/[\s.-]/g, '');
      if (!phoneRegex.test(cleanCustomerPhone)) {
        message.error('Số điện thoại khách hàng không hợp lệ (gồm 10 chữ số, bắt đầu bằng 03/05/07/08/09)');
        return;
      }
      const cleanReceiverPhone = String(formValues.receiver_phone || '').trim().replace(/[\s.-]/g, '');
      if (!phoneRegex.test(cleanReceiverPhone)) {
        message.error('Số điện thoại người nhận hàng không hợp lệ (gồm 10 chữ số, bắt đầu bằng 03/05/07/08/09)');
        return;
      }
      if (formValues.customer_tax_code && String(formValues.customer_tax_code).trim()) {
        const cleanTax = String(formValues.customer_tax_code).trim();
        if (!/^[0-9]{10}(-[0-9]{3})?$|^[0-9]{13}$/.test(cleanTax)) {
          message.error('Mã số thuế phải gồm 10 hoặc 13 chữ số');
          return;
        }
      }
      if (shippingDirection === 'IMPORT' && formValues.flight_arrival_date
        && String(formValues.flight_arrival_date) < getLocalTodayYmd()) {
        message.error('Ngày máy bay hạ cánh không được ở quá khứ');
        return;
      }
      if (shippingDirection === 'EXPORT' && formValues.flight_datetime) {
        const flightDt = new Date(formValues.flight_datetime);
        if (Number.isNaN(flightDt.getTime()) || flightDt.getTime() < Date.now()) {
          message.error('Lịch bay dự kiến của đơn xuất khẩu không được ở quá khứ');
          return;
        }
      }

      const effectiveWeight = Math.max(parseFloat(totals.actualWeight) || 0, parseFloat(totals.chargeableWeight) || 0);
      if (effectiveWeight <= 0) {
        message.error('Tổng khối lượng đơn hàng phải lớn hơn 0 kg.');
        return;
      }
      // BR-01 / MSG52: form công khai tối đa 4.000 kg khối lượng thực; lô lớn hơn do Điều phối viên tạo trực tiếp
      if ((parseFloat(totals.actualWeight) || 0) > PUBLIC_FORM_MAX_ACTUAL_WEIGHT_KG) {
        message.error(MSG52_TEXT);
        return;
      }

      setSubmitting(true);

      const resolvedPickupAddr =
        formValues.pickup_address ||
        form.getFieldValue('pickup_address') ||
        (shippingDirection === 'IMPORT' ? DEFAULT_ALS_WAREHOUSE.address : '');
      const resolvedDeliveryAddr =
        formValues.delivery_address ||
        form.getFieldValue('delivery_address') ||
        (shippingDirection === 'EXPORT' ? DEFAULT_ALS_WAREHOUSE.address : '');

      // Kiểm tra nghiêm ngặt địa chỉ khách nhập: phải có đủ Địa chỉ cụ thể hợp nghĩa + Phường/Xã + Tỉnh/TP + VietMap
      if (pickupMode === 'CUSTOM' || shippingDirection === 'EXPORT') {
        const pickupCheck = validateVietnamAddressText(resolvedPickupAddr || '', { requireVietmap: true });
        if (!pickupCheck.valid) {
          message.error(`Điểm lấy hàng (A): ${pickupCheck.reason}`);
          setSubmitting(false);
          return;
        }
        // Bắt buộc có tọa độ VietMap (trừ khi VietMap lỗi mạng → BE gắn cờ "chưa định vị")
        const pickupLocated = checkAddressLocated(resolvedPickupAddr, pickupCoords);
        if (!pickupLocated.ok) {
          message.error(`Điểm lấy hàng (A): ${pickupLocated.reason}`);
          setSubmitting(false);
          return;
        }
      }

      if (deliveryMode === 'CUSTOM' || shippingDirection === 'IMPORT') {
        const deliveryCheck = validateVietnamAddressText(resolvedDeliveryAddr || '', { requireVietmap: true });
        if (!deliveryCheck.valid) {
          message.error(`Điểm nhận hàng (B): ${deliveryCheck.reason}`);
          setSubmitting(false);
          return;
        }
        const deliveryLocated = checkAddressLocated(resolvedDeliveryAddr, deliveryCoords);
        if (!deliveryLocated.ok) {
          message.error(`Điểm nhận hàng (B): ${deliveryLocated.reason}`);
          setSubmitting(false);
          return;
        }
      }

      const payload = {
        ...formValues,
        pickup_address: resolvedPickupAddr,
        delivery_address: resolvedDeliveryAddr,
        required_pickup_date: shippingDirection === 'IMPORT' 
          ? (formValues.flight_arrival_date || formValues.required_pickup_date || null)
          : (formValues.required_pickup_date || null),
        required_delivery_date: formValues.required_pickup_date || null,
        flight_arrival_date: formValues.flight_arrival_date || null,
        flight_arrival_time: formValues.flight_arrival_time || null,
        flight_datetime: formValues.flight_datetime || null,
        export_pickup_suggestion: exportPickupSuggestion?.latestPickupFormatted || null,
        shipping_direction: shippingDirection,
        customs_service_required: customsServiceRequired,
        customs_fee: customsServiceRequired ? CUSTOMS_SERVICE_FEE : 0,
        estimated_price: estimatedPricing.totalRate,
        items: cargoItems.map((it) => ({
          ...it,
          package_count: it.package_count ?? 1,
          package_unit: getItemUnit(it),
          length_cm: it.length_cm || null,
          width_cm: it.width_cm || null,
          height_cm: it.height_cm || null,
          declared_value: it.declared_value ?? null,
        })),
        cargo_name: cargoItems.map(it => `${it.cargo_name} (${it.package_count || 1} ${getItemUnit(it)})`).join(', '),
        cargo_type: cargoItems[0]?.cargo_type || 'GENERAL',
        package_count: totals.totalCount,
        package_unit: cargoItems.length > 1 ? 'Loại hàng kết hợp' : getItemUnit(cargoItems[0]),
        weight: parseFloat(totals.actualWeight),
        chargeable_weight: parseFloat(totals.chargeableWeight),
        length_cm: cargoItems[0]?.length_cm || null,
        width_cm: cargoItems[0]?.width_cm || null,
        height_cm: cargoItems[0]?.height_cm || null,
        pickup_location_id: shippingDirection === 'IMPORT' && typeof selectedPickupPreset === 'number' ? selectedPickupPreset : null,
        delivery_location_id: shippingDirection === 'EXPORT' && typeof selectedDeliveryPreset === 'number' ? selectedDeliveryPreset : null,
        pickup_coords: pickupCoords,
        delivery_coords: deliveryCoords,
        estimated_distance_km: routeInfo.distanceKm,
        estimated_duration_mins: routeInfo.durationMins,
        request_split_trucks: Boolean(formValues.request_split_trucks),
        split_details: formValues.request_split_trucks ? (() => {
          const cnt = Math.max(2, Math.min(10, Number(formValues.split_truck_count) || 2));
          const fallbackVeh = formValues.split_target_vehicle || 'TRUCK_2.5T';
          const rawList = Array.isArray(formValues.split_vehicles) ? formValues.split_vehicles : [];
          const splitVehicles = Array.from({ length: cnt }, (_, idx) => rawList[idx] || fallbackVeh);
          return {
            split_count: cnt,
            vehicle_target: splitVehicles[0] || fallbackVeh,
            split_vehicles: splitVehicles,
            vehicle_target_label: splitVehicles.map((k, idx) => `Xe ${idx + 1}: ${getVehicleSpecByKey(k)?.shortLabel || k}`).join(', '),
            reason: formValues.split_reason || 'Đường kho hẹp/cấm xe tải trọng lớn'
          };
        })() : null
      };

      const newOrder = await orderApi.createConsultationOrder(payload);
      setSubmittedOrder(newOrder);
      if (onSuccess) onSuccess(newOrder);
      window.dispatchEvent(new Event('nexlog_orders_updated'));
      message.success('Đã gửi yêu cầu tư vấn thành công tới hệ thống!');
    } catch (err) {
      console.error('Submit error:', err);
      message.error(err.message || 'Không thể gửi yêu cầu tư vấn');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    form.resetFields();
    setShippingDirection('IMPORT');
    setPickupMode('PRESET');
    setDeliveryMode('CUSTOM');
    const alsLocs = dbLocations.filter(l => l.is_als_hub === true);
    const defaultAls = alsLocs.find(l => Number(l.raw_id) === 1) || alsLocs[0];
    const defaultAlsId = defaultAls ? (defaultAls.raw_id || defaultAls.id) : undefined;
    setSelectedPickupPreset(defaultAlsId);
    setSelectedDeliveryPreset(defaultAlsId);
    setCustomsServiceRequired(false);
    setPickupCoords({ lat: 21.2187, lng: 105.8042 });
    setDeliveryCoords(null);
    setCargoItems([
      {
        id: 1,
        cargo_name: '',
        cargo_type: undefined,
        package_count: null,
        package_unit: '',
        length_cm: null,
        width_cm: null,
        height_cm: null,
        weight: null
      }
    ]);
    setCargoErrors({});
    setSubmittedOrder(null);
    onCancel();
  };

  return (
    <Modal
      open={open}
      onCancel={handleReset}
      destroyOnHidden={true}
      footer={null}
      width={880}
      centered
      className="consultation-modal"
    >
      {submittedOrder ? (
        <div className="py-6 text-center">
          <Result
            status="success"
            title={<span className="text-xl font-bold text-gray-800">Gửi Yêu Cầu Vận Chuyển Thành Công!</span>}
            subTitle={
              <div className="text-sm text-gray-600 max-w-md mx-auto space-y-2 mt-2">
                <p className="bg-indigo-50 p-3 rounded-lg text-indigo-900 text-xs">
                  Yêu cầu của bạn đã được chuyển tới Điều phối viên NEXLOG. Chúng tôi sẽ liên hệ lại qua SĐT <b>{submittedOrder.customer_phone}</b> để tư vấn lộ trình và chốt giá cước trong ít phút!
                </p>
                {submittedOrder.confirmation_email_sent ? (
                  <p className="text-xs text-emerald-700">
                    Đã gửi email xác nhận tới <b>{submittedOrder.customer_email}</b>. Vui lòng kiểm tra cả hộp thư Spam/Quảng cáo.
                  </p>
                ) : (
                  <p className="text-xs text-amber-700">
                    Chưa gửi được email xác nhận. Yêu cầu của bạn vẫn đã được ghi nhận, vui lòng lưu lại mã đơn hàng bên dưới.
                  </p>
                )}
                <p className="text-xs text-gray-400">
                  Mã đơn hàng: <b className="font-mono text-indigo-600">{submittedOrder.order_id}</b>
                </p>
              </div>
            }
            extra={[
              <Button type="primary" key="close" className="bg-[#7367f0] px-6 h-9" onClick={handleReset}>
                Hoàn tất
              </Button>
            ]}
          />
        </div>
      ) : (
        <div className="py-2">
          {/* Header */}
          <div className="border-b border-gray-100 pb-3 mb-4">
            <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
              <span className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg"><Send size={18} /></span>
              Đăng ký nhận tư vấn &amp; Báo giá vận chuyển
            </h3>
            <p className="text-xs text-gray-500 mt-1">
              Điền thông tin lô hàng để điều phối viên liên hệ tư vấn lộ trình và báo giá ưu đãi
            </p>
          </div>

          <Form
            form={form}
            layout="vertical"
            initialValues={{
              shipping_direction: 'IMPORT',
              pickup_address: DEFAULT_ALS_WAREHOUSE.address,
              delivery_address: '',
              customer_tax_code: '',
              vehicle_type_required: 'TRUCK_2.5T',
              operating_time_slot: 'FULL_DAY',
              loading_unloading_required: false
            }}
          >
            {/* ── PHẦN 1: Thông tin liên hệ & Doanh nghiệp ── */}
            <div className="text-xs font-bold text-gray-700 uppercase mb-2 flex items-center gap-1.5">
              <User size={14} className="text-indigo-600" /> 1. Thông tin liên hệ &amp; Doanh nghiệp
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-gray-50 p-3 rounded-xl border border-gray-100 mb-4">
              <Form.Item
                label="Họ tên / Doanh nghiệp"
                name="customer_name"
                rules={[
                  { required: true, whitespace: true, message: 'Vui lòng nhập tên' },
                  { max: 255, message: 'Tên tối đa 255 ký tự' }
                ]}
                className="mb-0"
              >
                <Input placeholder="VD: Công ty TNHH ADTEK" maxLength={255} className="text-xs" />
              </Form.Item>
              <Form.Item
                label="Mã số thuế"
                name="customer_tax_code"
                normalize={normalizeTaxCode}
                rules={[
                  {
                    validator: (_, val) => {
                      const clean = String(val || '').trim();
                      if (!clean || /^[0-9]{10}(-[0-9]{3})?$|^[0-9]{13}$/.test(clean)) return Promise.resolve();
                      return Promise.reject(new Error('Mã số thuế phải gồm 10 hoặc 13 chữ số'));
                    }
                  }
                ]}
                className="mb-0"
              >
                <Input
                  placeholder="VD: 0101234567"
                  inputMode="numeric"
                  autoComplete="off"
                  className="text-xs font-mono"
                />
              </Form.Item>
              <Form.Item
                label="Số điện thoại"
                name="customer_phone"
                normalize={normalizePhoneInput}
                rules={[
                  { required: true, whitespace: true, message: 'Nhập số điện thoại' },
                  {
                    validator: (_, val) => {
                      if (!val || !String(val).trim()) return Promise.resolve();
                      const clean = String(val).trim().replace(/[\s.-]/g, '');
                      return /^(0[35789])[0-9]{8}$/.test(clean)
                        ? Promise.resolve()
                        : Promise.reject(new Error('SĐT gồm 10 số, bắt đầu bằng 03/05/07/08/09'));
                    }
                  }
                ]}
                className="mb-0"
              >
                <Input
                  placeholder="VD: 0988123456"
                  type="tel"
                  inputMode="numeric"
                  className="text-xs font-semibold"
                />
              </Form.Item>
              <Form.Item
                label="Email"
                name="customer_email"
                normalize={(v) => (typeof v === 'string' ? v.trim() : v)}
                rules={[
                  { required: true, whitespace: true, message: 'Vui lòng nhập email để nhận hợp đồng' },
                  { type: 'email', message: 'Email không hợp lệ' },
                  { max: EMAIL_MAX_LENGTH, message: `Email tối đa ${EMAIL_MAX_LENGTH} ký tự` }
                ]}
                className="mb-0"
              >
                <Input placeholder="contact@company.com" maxLength={EMAIL_MAX_LENGTH} className="text-xs" />
              </Form.Item>
            </div>

            {/* ── PHẦN 2: Luồng vận chuyển & Địa điểm ── */}
            <ConsultationRouteSection
              shippingDirection={shippingDirection}
              handleDirectionChange={handleDirectionChange}
              selectedPickupPreset={selectedPickupPreset}
              handleSelectPickupPreset={handleSelectPickupPreset}
              dbLocations={dbLocations}
              pickupMode={pickupMode}
              form={form}
              setPickupCoords={setPickupCoords}
              selectedDeliveryPreset={selectedDeliveryPreset}
              handleSelectDeliveryPreset={handleSelectDeliveryPreset}
              deliveryMode={deliveryMode}
              setDeliveryCoords={setDeliveryCoords}
            />

            {/* ── PHẦN 3: Thông tin Người nhận & Loại xe ── */}
            <ConsultationReceiverSection
              watchedValues={watchedValues}
              totals={totals}
              vehicleRecommendation={vehicleRecommendation}
              form={form}
            />

            {/* ── PHẦN 4: Danh mục hàng hóa ── */}
            <ConsultationCargoSection
              cargoItems={cargoItems}
              totals={totals}
              handleAddCargoItem={handleAddCargoItem}
              handleRemoveCargoItem={handleRemoveCargoItem}
              handleUpdateCargoItem={handleUpdateCargoItem}
              cargoErrors={cargoErrors}
            />

            {/* ── PHẦN 5: Dịch vụ Hải quan ── */}
            <div className="bg-gradient-to-r from-blue-50/70 to-indigo-50/70 p-3 rounded-xl border border-blue-200 mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 bg-blue-600 text-white rounded-lg">
                  <ShieldCheck size={16} />
                </div>
                <span className="text-xs font-bold text-gray-800">
                  Dịch vụ làm thủ tục hải quan
                </span>
              </div>

              <div>
                <Checkbox checked={customsServiceRequired} onChange={(e) => setCustomsServiceRequired(e.target.checked)} />
              </div>
            </div>

            {/* Ghi chú thêm */}
            <Form.Item
              label="Ghi chú yêu cầu đặc biệt (nếu có):"
              name="notes"
              rules={[{ max: NOTES_MAX_LENGTH, message: `Ghi chú tối đa ${NOTES_MAX_LENGTH} ký tự` }]}
              className="mb-4"
            >
              <Input.TextArea rows={2} maxLength={NOTES_MAX_LENGTH} showCount placeholder="Thời gian lấy hàng mong muốn, yêu cầu nhiệt độ bảo quản, ghi chú lộ trình... (để trống nếu không có)" className="text-xs" />
            </Form.Item>

            {/* Nút hành động */}
            <div className="flex justify-end items-center gap-2 pt-2 border-t border-gray-100">
              <Button onClick={handleReset}>Đóng</Button>
              <Button 
                type="primary" 
                onClick={handleSubmit} 
                loading={submitting}
                icon={<Send size={15} />} 
                className="bg-[#7367f0] hover:bg-[#5e50ee] font-semibold px-6"
              >
                Gửi yêu cầu vận chuyển
              </Button>
            </div>
          </Form>
        </div>
      )}
    </Modal>
  );
};

export default ConsultationBookingModal;
