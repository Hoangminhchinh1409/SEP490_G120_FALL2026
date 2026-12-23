import { useState, useMemo, useEffect, useRef } from 'react';
import { Modal, Form, Input, message } from 'antd';
import { FileText } from 'lucide-react';
import { 
  calculateRouteEstimate, 
  calculateAlsPricing,
  calculateExportPickupSuggestion,
  getCoordsFromAddress,
  analyzeVehicleRecommendation,
  getVehicleSpecByKey,
  BASIC_CUSTOMS_DOCUMENTS,
  SPECIALIZED_CARGO_CATEGORIES,
  DEFAULT_ALS_WAREHOUSE
} from '../../../data/dispatcherPresets';
import { dispatcherApi } from '../../../api/dispatcherApi';
import { uploadApi } from '../../../api/uploadApi';
import DocumentAssistantDrawer from '../orderDetails/DocumentAssistantDrawer';

// Các module chức năng đã được tách gọn
import OrderFormCustomerSection from './OrderFormCustomerSection';
import OrderFormRouteSection from './OrderFormRouteSection';
import OrderFormVehicleSection, { OrderFormVehicleRecommendationSection } from './OrderFormVehicleSection';
import OrderFormCargoSection from './OrderFormCargoSection';
import OrderFormPricingSection from './OrderFormPricingSection';
import OrderFormDocumentsSection from './OrderFormDocumentsSection';
import { validateVietnamAddressText } from '../../common/inputs/LocationSearchInput';

const OrderFormModal = ({ open, onCancel, onSubmit }) => {
  const [form] = Form.useForm();
  const [dbLocations, setDbLocations] = useState([]);

  // Chế độ chọn kho bãi: 'PRESET' hoặc 'CUSTOM'
  const [pickupMode, setPickupMode] = useState('PRESET');
  const [deliveryMode, setDeliveryMode] = useState('CUSTOM');
  const [selectedPickupPreset, setSelectedPickupPreset] = useState(undefined);
  const [selectedDeliveryPreset, setSelectedDeliveryPreset] = useState(undefined);

  const [pickupCoords, setPickupCoords] = useState(null);
  const [deliveryCoords, setDeliveryCoords] = useState(null);

  // State Hồ sơ chứng từ đính kèm (khách gửi qua Zalo / Hotline)
  const [documents, setDocuments] = useState(() => {
    return BASIC_CUSTOMS_DOCUMENTS.map((doc, idx) => ({
      key: `doc-basic-${idx + 1}`,
      name: doc.name,
      description: doc.description,
      file: 'Chờ tải lên',
      status: 'WAITING_UPLOAD',
      size: '-',
      uploadDate: '-',
      isBasic: true,
      isCustom: false
    }));
  });
  const [assistantDrawerOpen, setAssistantDrawerOpen] = useState(false);
  const [uploadingDocKey, setUploadingDocKey] = useState(null);
  const [selectedSpecializedDoc, setSelectedSpecializedDoc] = useState('');
  const [newCustomDocName, setNewCustomDocName] = useState('');
  const fileInputRef = useRef(null);

  // Tải danh sách kho thực tế của ALS từ database
  useEffect(() => {
    let active = true;
    const fetchLocations = async () => {
      try {
        const locs = await dispatcherApi.getAlsWarehouses();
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
        console.error('Không tải được danh sách kho ALS:', err);
      }
    };
    if (open) {
      fetchLocations();
    }
    return () => { active = false; };
  }, [open, form]);

  // Danh sách mặt hàng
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
  const [cargoErrors, setCargoErrors] = useState({});

  const [shippingDirection, setShippingDirection] = useState('IMPORT');

  // Khởi tạo địa chỉ theo chiều vận chuyển
  const applyDirectionPreset = (direction) => {
    setShippingDirection(direction);
    form.setFieldsValue({ shipping_direction: direction });
    const custAddr = form.getFieldValue('customer_address') || '';
    const alsLocs = dbLocations.filter(l => l.is_als_hub === true);
    const defaultAls = alsLocs.find(l => Number(l.raw_id) === 1) || alsLocs[0] || DEFAULT_ALS_WAREHOUSE;

    if (direction === 'IMPORT') {
      setPickupMode('PRESET');
      setSelectedPickupPreset(defaultAls.raw_id || defaultAls.id);
      form.setFieldsValue({
        pickup_address: defaultAls.address || defaultAls.name,
        delivery_address: custAddr || ''
      });
      setPickupCoords({ lat: defaultAls.lat || 21.2187, lng: defaultAls.lng || 105.8042 });
      if (custAddr) {
        setDeliveryMode('CUSTOM');
        setDeliveryCoords(getCoordsFromAddress(custAddr, 'B'));
      } else {
        setDeliveryCoords(null);
      }
    } else {
      setDeliveryMode('PRESET');
      setSelectedDeliveryPreset(defaultAls.raw_id || defaultAls.id);
      form.setFieldsValue({
        pickup_address: custAddr || '',
        delivery_address: defaultAls.address || defaultAls.name
      });
      setDeliveryCoords({ lat: defaultAls.lat || 21.2187, lng: defaultAls.lng || 105.8042 });
      if (custAddr) {
        setPickupMode('CUSTOM');
        setPickupCoords(getCoordsFromAddress(custAddr, 'A'));
      } else {
        setPickupCoords(null);
      }
    }
  };

  const handleSelectPickupPreset = (val) => {
    setSelectedPickupPreset(val);
    setPickupMode('PRESET');
    const found = dbLocations.find(l => (l.raw_id || l.id) === val);
    if (found) {
      form.setFieldsValue({ pickup_address: found.address || found.name });
      setPickupCoords(found.lat && found.lng ? { lat: parseFloat(found.lat), lng: parseFloat(found.lng) } : null);
    }
  };

  const handleSelectDeliveryPreset = (val) => {
    setSelectedDeliveryPreset(val);
    setDeliveryMode('PRESET');
    const found = dbLocations.find(l => (l.raw_id || l.id) === val);
    if (found) {
      form.setFieldsValue({ delivery_address: found.address || found.name });
      setDeliveryCoords(found.lat && found.lng ? { lat: parseFloat(found.lat), lng: parseFloat(found.lng) } : null);
    }
  };

  const addCargoItem = () => {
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

  const removeCargoItem = (id) => {
    if (cargoItems.length <= 1) return;
    setCargoItems(prev => prev.filter(it => it.id !== id));
    setCargoErrors(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const updateCargoItem = (id, field, value) => {
    if (cargoErrors[id]?.[field]) {
      setCargoErrors(prev => {
        const next = { ...prev };
        if (next[id]) {
          const itemErr = { ...next[id] };
          delete itemErr[field];
          if (Object.keys(itemErr).length === 0) delete next[id];
          else next[id] = itemErr;
        }
        return next;
      });
    }
    setCargoItems(prev => prev.map(it => {
      if (it.id === id) {
        const updated = { ...it, [field]: value };
        if (field === 'cargo_type' && value === 'BULK') {
          updated.length_cm = null;
          updated.width_cm = null;
          updated.height_cm = null;
        }
        return updated;
      }
      return it;
    }));
  };

  const validateCargoItems = () => {
    const errors = {};
    let hasError = false;
    for (let i = 0; i < cargoItems.length; i++) {
      const it = cargoItems[i];
      const itemErr = {};
      if (!it.cargo_name?.trim()) {
        itemErr.cargo_name = 'Vui lòng nhập tên hàng hóa';
        hasError = true;
      }
      if (!it.cargo_type) {
        itemErr.cargo_type = 'Vui lòng chọn loại hàng';
        hasError = true;
      }
      if (!it.weight || Number(it.weight) <= 0) {
        itemErr.weight = 'Vui lòng nhập trọng lượng (> 0 kg)';
        hasError = true;
      }
      if (it.declared_value !== null && it.declared_value !== undefined && String(it.declared_value).trim() !== '') {
        const dv = Number(it.declared_value);
        if (!Number.isFinite(dv) || !Number.isInteger(dv)) {
          itemErr.declared_value = 'Giá trị hàng khai báo phải là số nguyên VNĐ hợp lệ';
          hasError = true;
        } else if (dv < 100000) {
          itemErr.declared_value = 'Giá trị khai báo tối thiểu 100.000 VNĐ (hoặc để trống)';
          hasError = true;
        } else if (dv > 100000000000) {
          itemErr.declared_value = 'Giá trị khai báo tối đa 100 tỷ VNĐ';
          hasError = true;
        }
      }
      if (Object.keys(itemErr).length > 0) {
        errors[it.id] = itemErr;
      }
    }
    setCargoErrors(errors);
    return !hasError;
  };

  // Tính tổng hàng hóa theo chuẩn logistics (1 m3 = 200 kg)
  const totals = useMemo(() => {
    let totalCount = 0;
    let actualWeight = 0;
    let chargeableWeight = 0;

    cargoItems.forEach(it => {
      const cnt = Math.max(1, parseInt(it.package_count, 10) || 1);
      const unitW = Number(it.weight) || 0;
      const totalItemWeight = unitW * cnt;
      totalCount += cnt;
      actualWeight += totalItemWeight;

      if (it.cargo_type === 'BULK') {
        chargeableWeight += totalItemWeight;
      } else {
        const l = Number(it.length_cm) || 0;
        const width = Number(it.width_cm) || 0;
        const h = Number(it.height_cm) || 0;
        // Quy đổi thể tích chuẩn IATA / Vận tải đường bộ: (D x R x C cm) / 5000
        const itemVolWeight = ((l * width * h) / 5000) * cnt;
        chargeableWeight += Math.max(totalItemWeight, itemVolWeight);
      }
    });

    return {
      totalCount,
      actualWeight: actualWeight.toFixed(2),
      chargeableWeight: chargeableWeight.toFixed(2)
    };
  }, [cargoItems]);

  const watchedValues = Form.useWatch([], form);

  // Phân tích loại xe tối ưu theo tải trọng & kích thước hàng (hỗ trợ tổng sức chứa N xe nếu tách xe)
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
      items: cargoItems,
      customerRequestedVehicle: watchedValues?.vehicle_type_required || 'TRUCK_2.5T',
      splitVehicles
    });
  }, [totals.actualWeight, totals.chargeableWeight, cargoItems, watchedValues]);

  // Tính lộ trình & cước phí
  const routeInfo = useMemo(() => {
    const pCoords = pickupCoords || getCoordsFromAddress(watchedValues?.pickup_address, 'A');
    const dCoords = deliveryCoords || getCoordsFromAddress(watchedValues?.delivery_address, 'B');
    if (!pCoords || !dCoords) {
      return { distanceKm: 0, durationMins: 0, isDefault: true };
    }
    return calculateRouteEstimate(pCoords.lat, pCoords.lng, dCoords.lat, dCoords.lng);
  }, [pickupCoords, deliveryCoords, watchedValues?.pickup_address, watchedValues?.delivery_address]);

  const hasBothLocations = Boolean(
    (pickupCoords || watchedValues?.pickup_address) && 
    (deliveryCoords || watchedValues?.delivery_address) && 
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
      pickupAddress: watchedValues?.pickup_address || '',
      deliveryAddress: watchedValues?.delivery_address || '',
      loadingUnloadingRequired: watchedValues?.loading_unloading_required === true
    });
  }, [
    hasBothLocations,
    routeInfo.distanceKm,
    totals.chargeableWeight,
    watchedValues
  ]);

  const estimatedBaselineRate = estimatedPricing.totalRate || 0;

  const flightDatetime = watchedValues?.flight_datetime;
  const exportPickupSuggestion = useMemo(() => {
    if (shippingDirection !== 'EXPORT' || !flightDatetime) return null;
    return calculateExportPickupSuggestion(flightDatetime, routeInfo.distanceKm || 30);
  }, [shippingDirection, flightDatetime, routeInfo.distanceKm]);

  useEffect(() => {
    if (estimatedBaselineRate > 0) {
      form.setFieldsValue({ agreed_price: estimatedBaselineRate });
    }
  }, [estimatedBaselineRate, form]);

  const handleTriggerAiSuggestDocs = () => {
    setAssistantDrawerOpen(true);
  };

  const handleApplyAssistantDocs = (newDocList) => {
    setDocuments(newDocList);
    setAssistantDrawerOpen(false);
    message.success(`Đã cập nhật ${newDocList.length} loại chứng từ theo tư vấn của Gemini AI!`);
  };

  const triggerUploadDoc = (docKey) => {
    setUploadingDocKey(docKey);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleDocFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !uploadingDocKey) return;

    const fileSizeStr = file.size > 1024 * 1024
      ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.round(file.size / 1024)} KB`;

    const now = new Date();
    const dateStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')} ${now.getDate()}/${now.getMonth() + 1}`;
    const targetDocKey = uploadingDocKey;

    try {
      const uploaded = await uploadApi.uploadToCloudinary(file, 'nexlog/orders/new/docs');
      setDocuments(prev => prev.map(d => {
        if (d.key === targetDocKey) {
          return {
            ...d,
            file: file.name,
            file_url: uploaded.url,
            file_data: uploaded.url,
            size: fileSizeStr,
            uploadDate: dateStr,
            status: 'APPROVED'
          };
        }
        return d;
      }));
      message.success(`Đã tải lên Cloudinary và đính kèm tệp "${file.name}" cho chứng từ!`);
    } catch (err) {
      message.error(err.message || 'Không thể tải tệp chứng từ lên Cloudinary.');
    } finally {
      setUploadingDocKey(null);
    }
  };

  const handleAddDirectCustomDoc = () => {
    const title = (newCustomDocName || selectedSpecializedDoc || '').trim();
    if (!title) {
      message.warning('Vui lòng chọn hoặc nhập tên loại chứng từ cần thêm!');
      return;
    }

    if (documents.some(d => d.name.toLowerCase() === title.toLowerCase())) {
      message.warning('Loại chứng từ này đã có trong danh mục của đơn!');
      return;
    }

    let docDesc = 'Chứng từ chuyên ngành bổ sung theo yêu cầu hàng hóa/khách hàng.';
    let catName = 'Chứng từ bổ sung';
    for (const cat of SPECIALIZED_CARGO_CATEGORIES) {
      const match = cat.specializedDocs.find(d => d.name === title);
      if (match) {
        docDesc = match.description;
        catName = cat.categoryName;
        break;
      }
    }

    const newKey = `custom-direct-doc-${Date.now()}`;
    const newDoc = {
      key: newKey,
      name: title,
      description: docDesc,
      file: 'Chờ tải lên',
      status: 'WAITING_UPLOAD',
      size: '-',
      uploadDate: '-',
      isBasic: false,
      isCustom: true,
      categoryName: catName
    };

    setDocuments(prev => [...prev, newDoc]);
    setNewCustomDocName('');
    setSelectedSpecializedDoc('');
    message.success(`Đã thêm chứng từ: "${newDoc.name}"`);
  };

  const handleDeleteDirectDoc = (docKey) => {
    setDocuments(prev => prev.filter(d => d.key !== docKey));
    message.info('Đã xóa loại chứng từ khỏi danh mục.');
  };

  const handleReset = () => {
    form.resetFields();
    setCargoItems([{ id: 1, cargo_name: '', cargo_type: undefined, package_count: null, package_unit: '', length_cm: null, width_cm: null, height_cm: null, weight: null }]);
    setPickupCoords(null);
    setDeliveryCoords(null);
    setPickupMode('PRESET');
    setDeliveryMode('CUSTOM');
    const alsLocs = dbLocations.filter(l => l.is_als_hub === true);
    const defaultAls = alsLocs.find(l => Number(l.raw_id) === 1) || alsLocs[0];
    const defaultAlsId = defaultAls ? (defaultAls.raw_id || defaultAls.id) : undefined;
    setSelectedPickupPreset(defaultAlsId);
    setSelectedDeliveryPreset(defaultAlsId);
    setCargoErrors({});
    onCancel();
  };

  const handleOk = () => {
    const isCargoValid = validateCargoItems();
    form.validateFields().then((fieldValues) => {
      if (!isCargoValid) {
        message.error('Vui lòng kiểm tra lại thông tin hàng hóa còn trống hoặc chưa hợp lệ!');
        return;
      }
      // Validate tải trọng: Nếu đi 1 xe thì kiểm tra tải trọng 1 xe; nếu tách N xe thì kiểm tra theo tổng sức chứa N xe ở vehicleRecommendation
      const selectedVehicleKey = fieldValues.vehicle_type_required || 'TRUCK_2.5T';
      const vehicleSpec = getVehicleSpecByKey(selectedVehicleKey);
      const effectiveWeight = Math.max(parseFloat(totals.actualWeight) || 0, parseFloat(totals.chargeableWeight) || 0);

      if (!fieldValues.request_split_trucks && vehicleSpec && effectiveWeight > vehicleSpec.maxPayloadKg) {
        const recommendedName = vehicleRecommendation?.recommendedSpec?.label || 'loại xe có tải trọng lớn hơn';
        message.error(
          `Lô hàng (${effectiveWeight.toLocaleString('vi-VN')} kg) vượt quá tải trọng tối đa của ${vehicleSpec.label} (${vehicleSpec.maxPayloadKg.toLocaleString('vi-VN')} kg). Vui lòng chọn ${recommendedName} phù hợp hơn!`
        );
        return;
      }

      // Validate kích thước lòng thùng & thể tích xếp hàng 3D (hỗ trợ cả đơn 1 xe và đơn tách N xe)
      if (vehicleRecommendation && vehicleRecommendation.status === 'UNDER_CAPACITY') {
        message.error(
          vehicleRecommendation.isMultiTruck
            ? vehicleRecommendation.reason
            : `Loại xe đã chọn (${vehicleRecommendation.customerSpec.label}) không đủ không gian chứa toàn bộ các kiện hàng. Vui lòng chọn ${vehicleRecommendation.recommendedSpec.label} để đảm bảo xếp đủ hàng!`
        );
        return;
      }

      // Kiểm tra bắt buộc đủ Địa chỉ cụ thể hợp nghĩa + Phường/Xã + Tỉnh/Thành phố + VietMap (2026)
      if (fieldValues.customer_address && String(fieldValues.customer_address).trim()) {
        const custCheck = validateVietnamAddressText(fieldValues.customer_address, { requireVietmap: true });
        if (!custCheck.valid) {
          message.error(`Địa chỉ trụ sở / kho của khách hàng không hợp lệ: ${custCheck.reason}`);
          return;
        }
      }

      if (pickupMode === 'CUSTOM' || shippingDirection === 'EXPORT') {
        const pickupCheck = validateVietnamAddressText(fieldValues.pickup_address || '', { requireVietmap: true });
        if (!pickupCheck.valid) {
          message.error(`Điểm lấy hàng (A): ${pickupCheck.reason}`);
          return;
        }
      }

      if (deliveryMode === 'CUSTOM' || shippingDirection === 'IMPORT') {
        const deliveryCheck = validateVietnamAddressText(fieldValues.delivery_address || '', { requireVietmap: true });
        if (!deliveryCheck.valid) {
          message.error(`Điểm giao hàng (B): ${deliveryCheck.reason}`);
          return;
        }
      }

      const primaryItem = cargoItems[0] || {};
      const cargoDescription = cargoItems
        .map(it => `${it.cargo_name}${it.package_count ? ` (${it.package_count} ${it.package_unit || 'kiện'})` : ''}`)
        .join(', ');

      let currentDispatcherId = null;
      try {
        const cached = typeof window !== 'undefined' ? window.sessionStorage.getItem('nexlog_cached_user') : null;
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && parsed.id && !isNaN(Number(parsed.id))) {
            currentDispatcherId = Number(parsed.id);
          }
        }
      } catch (e) {
        // ignore
      }

      onSubmit({
        ...fieldValues,
        dispatcher_id: currentDispatcherId,
        required_pickup_date: shippingDirection === 'IMPORT'
          ? (fieldValues.flight_arrival_date || fieldValues.required_pickup_date || null)
          : (fieldValues.required_pickup_date || null),
        required_delivery_date: fieldValues.required_delivery_date || fieldValues.required_pickup_date || null,
        flight_arrival_date: fieldValues.flight_arrival_date || null,
        flight_arrival_time: fieldValues.flight_arrival_time || null,
        flight_datetime: fieldValues.flight_datetime || null,
        export_pickup_suggestion: exportPickupSuggestion?.latestPickupFormatted || null,
        shipping_direction: shippingDirection,
        customs_service_required: false,
        customs_fee: 0,
        items: cargoItems,
        cargo_name: cargoDescription,
        cargo_type: primaryItem.cargo_type || 'GENERAL',
        package_count: totals.totalCount || 1,
        package_unit: cargoItems.length > 1 ? 'Loại hàng kết hợp' : (primaryItem.package_unit || 'Kiện'),
        length_cm: primaryItem.cargo_type === 'BULK' ? 0 : (primaryItem.length_cm || 0),
        width_cm: primaryItem.cargo_type === 'BULK' ? 0 : (primaryItem.width_cm || 0),
        height_cm: primaryItem.cargo_type === 'BULK' ? 0 : (primaryItem.height_cm || 0),
        weight_kg: parseFloat(totals.actualWeight) || 0,
        chargeable_weight: parseFloat(totals.chargeableWeight) || 0,
        pickup_location_id: shippingDirection === 'IMPORT' && typeof selectedPickupPreset === 'number' ? selectedPickupPreset : null,
        delivery_location_id: shippingDirection === 'EXPORT' && typeof selectedDeliveryPreset === 'number' ? selectedDeliveryPreset : null,
        pickup_coords: pickupCoords,
        delivery_coords: deliveryCoords,
        estimated_distance_km: routeInfo.distanceKm,
        estimated_duration_mins: routeInfo.durationMins,
        estimated_baseline_rate: estimatedBaselineRate,
        documents: documents,
        request_split_trucks: Boolean(fieldValues.request_split_trucks),
        split_details: fieldValues.request_split_trucks ? (() => {
          const cnt = Math.max(2, Math.min(10, Number(fieldValues.split_truck_count) || 2));
          const fallbackVeh = fieldValues.split_target_vehicle || 'TRUCK_2.5T';
          const rawList = Array.isArray(fieldValues.split_vehicles) ? fieldValues.split_vehicles : [];
          const splitVehicles = Array.from({ length: cnt }, (_, idx) => rawList[idx] || fallbackVeh);
          return {
            split_count: cnt,
            vehicle_target: splitVehicles[0] || fallbackVeh,
            split_vehicles: splitVehicles,
            vehicle_target_label: splitVehicles.map((k, idx) => `Xe ${idx + 1}: ${getVehicleSpecByKey(k)?.shortLabel || k}`).join(', '),
            reason: fieldValues.split_reason || 'Đường kho hẹp/cấm xe tải lớn'
          };
        })() : null,
        created_at: new Date().toISOString()
      });
      handleReset();
    }).catch(() => {
      if (!isCargoValid) {
        message.error('Vui lòng điền đầy đủ các thông tin bắt buộc còn trống!');
      }
    });
  };

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => {
        applyDirectionPreset('IMPORT');
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [open]);

  return (
    <Modal
      title={
        <div className="flex items-center gap-2 pb-2 border-b border-gray-100">
          <div className="p-2 bg-indigo-50 text-[#7367f0] rounded-lg">
            <FileText size={20} />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-800">Tạo đơn vận chuyển</h3>
            <p className="text-xs text-gray-500 font-normal">Điều phối viên tạo đơn trực tiếp</p>
          </div>
        </div>
      }
      open={open}
      destroyOnHidden={true}
      onOk={handleOk}
      onCancel={handleReset}
      width={960}
      okText="Xác nhận tạo đơn"
      cancelText="Đóng"
      okButtonProps={{ className: "bg-[#7367f0] hover:bg-[#5e50ee] font-semibold h-9 px-5" }}
      cancelButtonProps={{ className: "h-9 px-4" }}
    >
      <div className="pt-2"></div>

      <Form 
        form={form} 
        layout="vertical" 
        initialValues={{ 
          source: 'HOTLINE',
          status: 'CONFIRMED',
          is_new_customer: false,
          address_same_as_customer: false,
          pickup_address: '',
          delivery_address: '',
          customer_address: '',
          vehicle_type_required: 'TRUCK_2.5T',
          operating_time_slot: 'FULL_DAY',
          loading_unloading_required: false
        }}
      >
        <OrderFormCustomerSection
          form={form}
          shippingDirection={shippingDirection}
          setPickupCoords={setPickupCoords}
          setDeliveryCoords={setDeliveryCoords}
        />

        <OrderFormRouteSection
          form={form}
          shippingDirection={shippingDirection}
          applyDirectionPreset={applyDirectionPreset}
          pickupMode={pickupMode}
          deliveryMode={deliveryMode}
          selectedPickupPreset={selectedPickupPreset}
          selectedDeliveryPreset={selectedDeliveryPreset}
          handleSelectPickupPreset={handleSelectPickupPreset}
          handleSelectDeliveryPreset={handleSelectDeliveryPreset}
          pickupCoords={pickupCoords}
          deliveryCoords={deliveryCoords}
          setPickupCoords={setPickupCoords}
          setDeliveryCoords={setDeliveryCoords}
          dbLocations={dbLocations}
          routeInfo={routeInfo}
          exportPickupSuggestion={exportPickupSuggestion}
        />

        <OrderFormVehicleSection
          shippingDirection={shippingDirection}
          estimatedPricing={estimatedPricing}
          routeInfo={routeInfo}
        />

        <OrderFormCargoSection
          cargoItems={cargoItems}
          updateCargoItem={updateCargoItem}
          removeCargoItem={removeCargoItem}
          addCargoItem={addCargoItem}
          totals={totals}
          cargoErrors={cargoErrors}
        />

        <OrderFormVehicleRecommendationSection
          totals={totals}
          vehicleRecommendation={vehicleRecommendation}
          form={form}
          watchedValues={watchedValues}
        />

        <OrderFormPricingSection
          estimatedPricing={estimatedPricing}
          estimatedBaselineRate={estimatedBaselineRate}
          routeInfo={routeInfo}
        />

        {/* Ghi chú vận hành */}
        <Form.Item label="Ghi chú vận hành" name="order_notes" className="mb-4">
          <Input.TextArea rows={2} placeholder="Ghi chú cho tài xế, yêu cầu đặc biệt về bốc xếp, nhiệt độ bảo quản..." />
        </Form.Item>

        <OrderFormDocumentsSection
          documents={documents}
          handleTriggerAiSuggestDocs={handleTriggerAiSuggestDocs}
          triggerUploadDoc={triggerUploadDoc}
          handleDeleteDirectDoc={handleDeleteDirectDoc}
          selectedSpecializedDoc={selectedSpecializedDoc}
          setSelectedSpecializedDoc={setSelectedSpecializedDoc}
          newCustomDocName={newCustomDocName}
          setNewCustomDocName={setNewCustomDocName}
          handleAddDirectCustomDoc={handleAddDirectCustomDoc}
        />
      </Form>

      <input
        type="file"
        ref={fileInputRef}
        onChange={handleDocFileChange}
        className="hidden"
        accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx"
      />

      <DocumentAssistantDrawer
        open={assistantDrawerOpen}
        onClose={() => setAssistantDrawerOpen(false)}
        currentCargo={cargoItems.map(it => it.cargo_name).filter(Boolean).join(', ') || 'Hàng hóa xuất nhập khẩu'}
        cargoItems={cargoItems}
        order={{
          shipping_direction: shippingDirection,
          pickup_address: watchedValues?.pickup_address || '',
          delivery_address: watchedValues?.delivery_address || '',
          weight: parseFloat(totals.actualWeight) || 0,
          chargeable_weight: parseFloat(totals.chargeableWeight) || 0,
          package_count: totals.totalCount || 0,
          items: cargoItems
        }}
        onApplyRecommendations={handleApplyAssistantDocs}
      />
    </Modal>
  );
};

export default OrderFormModal;
