const {
  resolveAlsLocationIdIfValid,
  getOrCreateLocation,
  getNextDispatcherForWebOrder,
} = require("../../services/orderHelperService");
const {
  validateVietnamAddressText,
  validateStructuredVietnamAddress,
} = require("../../utils/addressValidator");
const { calculateHaversineKm } = require("../../utils/drivingMetricsHelper");

const toDateObj = (val) => {
  if (!val) return null;
  if (val instanceof Date) return val;
  const s = String(val).split("T")[0].trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  return new Date(`${s}T00:00:00.000Z`);
};

// Bảng thông số tải trọng xe chuẩn ALS
const VEHICLE_MAX_PAYLOAD = {
  "TRUCK_1.25T": 1250,
  "TRUCK_2.5T": 2500,
  "TRUCK_3.5T": 3500,
  TRUCK_5T: 5000,
  CONTAINER_20: 12000,
  CONTAINER_40: 25000,
};

const getVehicleMaxPayload = (vKey) => {
  if (!vKey) return 2500;
  const normalized = String(vKey).toUpperCase().trim();
  if (VEHICLE_MAX_PAYLOAD[normalized]) return VEHICLE_MAX_PAYLOAD[normalized];
  if (VEHICLE_MAX_PAYLOAD[`TRUCK_${normalized}`])
    return VEHICLE_MAX_PAYLOAD[`TRUCK_${normalized}`];
  if (normalized.includes("1.25")) return 1250;
  if (normalized.includes("2.5")) return 2500;
  if (normalized.includes("3.5")) return 3500;
  if (normalized.includes("5")) return 5000;
  if (normalized.includes("20")) return 12000;
  if (normalized.includes("40")) return 25000;
  return 2500;
};

const resolveOrderPickupAndDeliveryLocations = async ({
  pickupLocationIdInput,
  deliveryLocationIdInput,
  finalPickupAddress,
  finalDeliveryAddress,
  pickupCustomerId = null,
  deliveryCustomerId = null,
  pickupCoords,
  deliveryCoords,
  contactName,
  contactPhone,
  isNewCustomer,
  db,
  throwOnError = false,
}) => {
  const validatedPickupAlsId = await resolveAlsLocationIdIfValid(
    pickupLocationIdInput,
    db,
  );
  const pickupLocationId =
    validatedPickupAlsId ||
    (await getOrCreateLocation({
      name: finalPickupAddress,
      address: finalPickupAddress,
      customerId: pickupCustomerId,
      type: "CUSTOMER_SITE",
      lat: pickupCoords?.lat,
      lng: pickupCoords?.lng,
      contactName,
      contactPhone,
      isNewCustomer,
      db,
      throwOnError,
    }));

  const validatedDeliveryAlsId = await resolveAlsLocationIdIfValid(
    deliveryLocationIdInput,
    db,
  );
  const deliveryLocationId =
    validatedDeliveryAlsId ||
    (await getOrCreateLocation({
      name: finalDeliveryAddress,
      address: finalDeliveryAddress,
      customerId: deliveryCustomerId,
      type: "CUSTOMER_SITE",
      lat: deliveryCoords?.lat,
      lng: deliveryCoords?.lng,
      contactName,
      contactPhone,
      isNewCustomer,
      db,
      throwOnError,
    }));

  return { pickupLocationId, deliveryLocationId };
};

const normalizeCargoType = (rawType) => {
  const raw = String(rawType || "").trim();
  if (!raw) return "General";
  const upper = raw.toUpperCase();
  if (upper === "BULK") return "Bulk";
  if (upper === "PALLET") return "Pallet";
  if (upper === "FRAGILE") return "Fragile";
  if (upper === "VALUABLE") return "Valuable";
  if (upper === "PERISHABLE") return "Perishable";
  if (upper === "GENERAL") return "General";
  return raw.slice(0, 50);
};

const parseStrictDimension = (val, label) => {
  if (val === undefined || val === null || String(val).trim() === "") {
    return { value: null };
  }
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0 || num > 99999) {
    return { error: `${label} không hợp lệ (phải từ 1 đến 99.999 cm)` };
  }
  if (num === 0) return { value: null };
  return { value: Number(num.toFixed(1)) };
};

// Form công khai: tối đa 10.000 kiện/mặt hàng (khớp FE cargoValidation CARGO_PACKAGE_COUNT_MAX)
const CONSULTATION_PACKAGE_COUNT_MAX = 10000;
const CONSULTATION_UNIT_OPTIONS = ["Kiện", "Thùng", "Hộp", "Pallet", "Bao", "Cuộn", "Chiếc", "Bộ", "Chuyến"];
const CONSULTATION_CARGO_TYPES = ["GENERAL", "PALLET", "BULK", "FRAGILE", "VALUABLE", "PERISHABLE"];

const parseStrictPackageCount = (rawQty, itemLabel) => {
  if (rawQty === undefined || rawQty === null || String(rawQty).trim() === "") {
    return { value: 1 };
  }
  const num = Number(rawQty);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1) {
    return {
      error: `Số lượng ${itemLabel} không hợp lệ (phải là số nguyên >= 1)`,
    };
  }
  if (num > CONSULTATION_PACKAGE_COUNT_MAX) {
    return {
      error: `Số lượng ${itemLabel} tối đa ${CONSULTATION_PACKAGE_COUNT_MAX.toLocaleString("vi-VN")}`,
    };
  }
  return { value: num };
};

const validateConsultationUnit = (rawUnit, itemLabel) => {
  const clean = rawUnit !== undefined && rawUnit !== null ? String(rawUnit).trim() : "";
  if (clean && !CONSULTATION_UNIT_OPTIONS.includes(clean)) {
    return { error: `Đơn vị tính của ${itemLabel} không hợp lệ (chọn: ${CONSULTATION_UNIT_OPTIONS.join(", ")})` };
  }
  return { value: clean };
};

const isValidCalendarDateYmd = (dateStr) => {
  const m = String(dateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
};

const parseFlightDatetime = (val) => {
  const raw = String(val || "").trim();
  if (!raw) return null;
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const dt = new Date(hasTz ? raw : `${raw}+07:00`);
  return Number.isNaN(dt.getTime()) ? null : dt;
};

const DANGEROUS_CARGO_REGEX =
  /(?:chất\s*nổ|vật\s*liệu\s*nổ|phóng\s*xạ|hóa\s*chất\s*độc\s*hại|chất\s*độc|dễ\s*cháy\s*nổ|thuốc\s*nổ|pháo\s*nổ|axit\s*đặc|explosive|radioactive|hazmat|dangerous\s*goods)/i;

const containsDangerousCargo = (body = {}) => {
  if (body.is_dangerous_cargo === true || body.is_dangerous_cargo === "true") {
    return true;
  }
  const topType = String(body.cargo_type || body.category || "").trim().toUpperCase();
  if (topType === "DANGEROUS" || topType === "HAZMAT") {
    return true;
  }
  const topTexts = [body.cargo_name, body.cargo_description, body.notes, body.order_notes];
  if (topTexts.some((t) => t && DANGEROUS_CARGO_REGEX.test(String(t)))) {
    return true;
  }
  if (Array.isArray(body.items)) {
    for (const it of body.items) {
      if (!it) continue;
      const t = String(it.cargo_type || it.category || "").trim().toUpperCase();
      if (it.is_dangerous === true || t === "DANGEROUS" || t === "HAZMAT") {
        return true;
      }
      if (
        DANGEROUS_CARGO_REGEX.test(String(it.cargo_name || it.name || "")) ||
        DANGEROUS_CARGO_REGEX.test(String(it.note || ""))
      ) {
        return true;
      }
    }
  }
  return false;
};

const toDeclaredValueBigInt = (vndInput, usdInput) => {
  if (vndInput !== undefined && vndInput !== null && String(vndInput).trim() !== "") {
    const vnd = Number(String(vndInput).replace(/,/g, ""));
    if (Number.isFinite(vnd) && vnd > 0) return BigInt(Math.round(vnd));
  }
  if (usdInput !== undefined && usdInput !== null && String(usdInput).trim() !== "") {
    const usd = Number(usdInput);
    if (Number.isFinite(usd) && usd > 0) return BigInt(Math.round(usd * 25000));
  }
  return 0n;
};

const PUBLIC_FORM_MAX_ACTUAL_WEIGHT_KG = 4000;
const CONSULTATION_NOTES_MAX_LENGTH = 1000;
const SPLIT_REASON_MAX_LENGTH = 255;
const SPLIT_TRUCK_MIN = 2;
const SPLIT_TRUCK_MAX = 10;
const DECLARED_VALUE_MAX_VND = 1000000000000; // 1.000 tỷ VNĐ
// Phí dịch vụ hải quan cố định của form công khai; không nhận số tiền do client gửi lên
const CONSULTATION_CUSTOMS_FEE_VND = 500000;
const CONSULTATION_VEHICLE_KEYS = Object.keys(VEHICLE_MAX_PAYLOAD);
const CONSULTATION_VEHICLE_LABELS = {
  "TRUCK_1.25T": "Xe tải 1.25 tấn",
  "TRUCK_2.5T": "Xe tải 2.5 tấn",
  "TRUCK_3.5T": "Xe tải 3.5 tấn",
  TRUCK_5T: "Xe tải 5 tấn",
  CONTAINER_20: "Container 20ft",
  CONTAINER_40: "Container 40ft",
};

const getTodayYmdGMT7 = () =>
  new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

const isBlankInput = (val) =>
  val === undefined || val === null || String(val).trim() === "";

const parseDeclaredValueVnd = (val, label) => {
  if (isBlankInput(val)) return { value: null };
  const num = Number(String(val).replace(/,/g, "").trim());
  if (!Number.isFinite(num) || num < 0 || num > DECLARED_VALUE_MAX_VND) {
    return {
      error: `Giá trị khai báo ${label} không hợp lệ (từ 0 đến 1.000.000.000.000 VNĐ)`,
    };
  }
  return { value: Math.round(num) };
};

const normalizeConsultationVehicleKey = (val) => {
  if (isBlankInput(val)) return { value: null };
  const key = String(val).trim().toUpperCase();
  if (!CONSULTATION_VEHICLE_KEYS.includes(key)) {
    return { error: "Loại xe yêu cầu không hợp lệ" };
  }
  return { value: key };
};

const validateConsultationSplitDetails = (requestSplit, rawDetails, fallbackVehicle) => {
  const isRequested = requestSplit === true || requestSplit === "true";
  if (!isRequested) return { value: null };
  if (rawDetails !== undefined && rawDetails !== null && (typeof rawDetails !== "object" || Array.isArray(rawDetails))) {
    return { error: "Thông tin tách xe không hợp lệ" };
  }
  const details = rawDetails || {};

  const rawCount = isBlankInput(details.split_count) ? SPLIT_TRUCK_MIN : Number(details.split_count);
  if (!Number.isInteger(rawCount) || rawCount < SPLIT_TRUCK_MIN || rawCount > SPLIT_TRUCK_MAX) {
    return { error: `Số lượng xe cần tách phải là số nguyên từ ${SPLIT_TRUCK_MIN} đến ${SPLIT_TRUCK_MAX}` };
  }

  const targetCheck = normalizeConsultationVehicleKey(details.vehicle_target);
  if (targetCheck.error) return { error: "Loại xe tách mặc định không hợp lệ" };
  const defaultVehicle = targetCheck.value || fallbackVehicle;

  if (details.split_vehicles !== undefined && details.split_vehicles !== null && !Array.isArray(details.split_vehicles)) {
    return { error: "Danh sách loại xe tách không hợp lệ" };
  }
  const rawList = Array.isArray(details.split_vehicles) ? details.split_vehicles : [];
  if (rawList.length > rawCount) {
    return { error: "Danh sách loại xe tách nhiều hơn số lượng xe cần tách" };
  }
  const splitVehicles = [];
  for (let i = 0; i < rawCount; i += 1) {
    const vCheck = normalizeConsultationVehicleKey(rawList[i]);
    if (vCheck.error) return { error: `Loại xe tách #${i + 1} không hợp lệ` };
    splitVehicles.push(vCheck.value || defaultVehicle);
  }

  const reason = isBlankInput(details.reason) ? "Đường kho hẹp/cấm xe tải trọng lớn" : String(details.reason).trim();
  if (reason.length > SPLIT_REASON_MAX_LENGTH) {
    return { error: `Lý do tách xe quá dài (tối đa ${SPLIT_REASON_MAX_LENGTH} ký tự)` };
  }

  return {
    value: {
      split_count: rawCount,
      vehicle_target: splitVehicles[0],
      split_vehicles: splitVehicles,
      vehicle_target_label: splitVehicles
        .map((k, idx) => `Xe ${idx + 1}: ${CONSULTATION_VEHICLE_LABELS[k] || k}`)
        .join(", "),
      reason,
    },
  };
};

// Khung lãnh thổ Việt Nam (kể cả Hoàng Sa, Trường Sa) để loại tọa độ giả/sai
const VN_BOUNDS = { minLat: 8, maxLat: 24, minLng: 102, maxLng: 118 };

const parseVietnamCoords = (raw, label) => {
  if (raw === undefined || raw === null) return { value: null };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { error: `Tọa độ ${label} không hợp lệ` };
  }
  if (isBlankInput(raw.lat) && isBlankInput(raw.lng)) return { value: null };
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  if (
    !Number.isFinite(lat) || !Number.isFinite(lng) ||
    lat < VN_BOUNDS.minLat || lat > VN_BOUNDS.maxLat ||
    lng < VN_BOUNDS.minLng || lng > VN_BOUNDS.maxLng
  ) {
    return { error: `Tọa độ ${label} không hợp lệ hoặc nằm ngoài lãnh thổ Việt Nam` };
  }
  return { value: { lat, lng } };
};

// Khoảng cách đường bộ ước tính: khớp FE calculateRouteEstimate (Haversine × 1.32, tối thiểu 5 km, 45 km/h + 10 phút)
const estimateRoadRoute = (from, to) => {
  if (!from || !to) return { distanceKm: 0, durationMins: 0 };
  const straightKm = calculateHaversineKm(from.lat, from.lng, to.lat, to.lng);
  const roadKm = Math.max(5, straightKm * 1.32);
  return {
    distanceKm: Number(roadKm.toFixed(1)),
    durationMins: Math.round((roadKm / 45) * 60) + 10,
  };
};

const validateConsultationOrderInput = (body = {}) => {
  const {
    customer_name,
    customer_phone,
    customer_email,
    customer_tax_code,
    accounting_email,
    pickup_location_id,
    delivery_location_id,
    pickup_address,
    delivery_address,
    receiver_name,
    receiver_phone,
    shipping_direction,
    flight_arrival_date,
    flight_arrival_time,
    flight_datetime,
    required_pickup_date,
    declared_value_usd,
    items,
    cargo_name,
    cargo_type,
    package_count,
    quantity,
    package_unit,
    unit,
    length_cm,
    width_cm,
    height_cm,
    weight,
    weight_kg,
  } = body;

  const cleanCustomerName = String(customer_name || "").trim();
  if (!cleanCustomerName) {
    return { error: "Vui lòng nhập tên khách hàng / tên công ty" };
  }
  if (cleanCustomerName.length > 255) {
    return { error: "Tên khách hàng quá dài (tối đa 255 ký tự)" };
  }

  const phoneRegex = /^(0[35789])[0-9]{8}$/;
  const cleanCustomerPhone = String(customer_phone || "")
    .trim()
    .replace(/[\s.-]/g, "");
  if (!cleanCustomerPhone) {
    return { error: "Vui lòng nhập số điện thoại khách hàng" };
  }
  if (!phoneRegex.test(cleanCustomerPhone)) {
    return {
      error:
        "Số điện thoại khách hàng không hợp lệ (gồm 10 chữ số, bắt đầu bằng 03/05/07/08/09)",
    };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const cleanCustomerEmail = String(customer_email || "").trim().toLowerCase();
  if (!cleanCustomerEmail) {
    return { error: "Vui lòng nhập email khách hàng" };
  }
  if (cleanCustomerEmail.length > 100 || !emailRegex.test(cleanCustomerEmail)) {
    return { error: "Email khách hàng không hợp lệ (tối đa 100 ký tự)" };
  }

  let cleanTaxCode = null;
  if (customer_tax_code !== undefined && customer_tax_code !== null && String(customer_tax_code).trim()) {
    cleanTaxCode = String(customer_tax_code).trim();
    const taxCodeRegex = /^[0-9]{10}(-[0-9]{3})?$|^[0-9]{13}$/;
    if (!taxCodeRegex.test(cleanTaxCode)) {
      return {
        error:
          "Mã số thuế không đúng định dạng (gồm 10 hoặc 13 chữ số, ví dụ 0101234567 hoặc 0101234567-001)",
      };
    }
  }

  let cleanAccountingEmail = null;
  if (accounting_email !== undefined && accounting_email !== null && String(accounting_email).trim()) {
    cleanAccountingEmail = String(accounting_email).trim().toLowerCase();
    if (cleanAccountingEmail.length > 100 || !emailRegex.test(cleanAccountingEmail)) {
      return { error: "Email kế toán không hợp lệ" };
    }
  }

  const hasPickupLocId =
    pickup_location_id !== undefined &&
    pickup_location_id !== null &&
    String(pickup_location_id).trim() !== "";
  const cleanPickupAddress = String(pickup_address || "").trim();
  if (!hasPickupLocId && !cleanPickupAddress) {
    return { error: "Vui lòng chọn hoặc nhập điểm lấy hàng" };
  }
  if (hasPickupLocId) {
    const pid = Number(pickup_location_id);
    if (!Number.isInteger(pid) || pid <= 0) {
      return { error: "Mã kho lấy hàng không hợp lệ" };
    }
  }
  if (cleanPickupAddress) {
    if (cleanPickupAddress.length > 255) {
      return { error: "Địa chỉ điểm lấy hàng quá dài (tối đa 255 ký tự)" };
    }
    if (!hasPickupLocId) {
      const pCheck = validateStructuredVietnamAddress(cleanPickupAddress);
      if (!pCheck.valid) {
        return { error: `Điểm lấy hàng không hợp lệ: ${pCheck.reason}` };
      }
    }
  }

  const hasDeliveryLocId =
    delivery_location_id !== undefined &&
    delivery_location_id !== null &&
    String(delivery_location_id).trim() !== "";
  const cleanDeliveryAddress = String(delivery_address || "").trim();
  if (!hasDeliveryLocId && !cleanDeliveryAddress) {
    return { error: "Vui lòng chọn hoặc nhập điểm giao hàng" };
  }
  if (hasDeliveryLocId) {
    const did = Number(delivery_location_id);
    if (!Number.isInteger(did) || did <= 0) {
      return { error: "Mã kho giao hàng không hợp lệ" };
    }
  }
  if (cleanDeliveryAddress) {
    if (cleanDeliveryAddress.length > 255) {
      return { error: "Địa chỉ điểm giao hàng quá dài (tối đa 255 ký tự)" };
    }
    if (!hasDeliveryLocId) {
      const dCheck = validateStructuredVietnamAddress(cleanDeliveryAddress);
      if (!dCheck.valid) {
        return { error: `Điểm giao hàng không hợp lệ: ${dCheck.reason}` };
      }
    }
  }

  const pickupCoordsCheck = parseVietnamCoords(body.pickup_coords, "điểm lấy hàng");
  if (pickupCoordsCheck.error) return { error: pickupCoordsCheck.error };
  const deliveryCoordsCheck = parseVietnamCoords(body.delivery_coords, "điểm giao hàng");
  if (deliveryCoordsCheck.error) return { error: deliveryCoordsCheck.error };
  const cleanPickupCoords = pickupCoordsCheck.value;
  const cleanDeliveryCoords = deliveryCoordsCheck.value;
  // Địa chỉ khách tự nhập mà chưa có tọa độ (VietMap lỗi mạng) → vẫn nhận đơn nhưng gắn cờ cho Điều phối
  const pickupNeedsGeocode = !hasPickupLocId && !cleanPickupCoords;
  const deliveryNeedsGeocode = !hasDeliveryLocId && !cleanDeliveryCoords;

  const cleanReceiverName = String(receiver_name || "").trim();
  if (!cleanReceiverName) {
    return { error: "Vui lòng nhập tên người nhận hàng" };
  }
  if (cleanReceiverName.length > 100) {
    return { error: "Tên người nhận quá dài (tối đa 100 ký tự)" };
  }

  const cleanReceiverPhone = String(receiver_phone || "")
    .trim()
    .replace(/[\s.-]/g, "");
  if (!cleanReceiverPhone) {
    return { error: "Vui lòng nhập số điện thoại người nhận hàng" };
  }
  if (!phoneRegex.test(cleanReceiverPhone)) {
    return {
      error:
        "Số điện thoại người nhận hàng không hợp lệ (gồm 10 chữ số, bắt đầu bằng 03/05/07/08/09)",
    };
  }

  const normalizedDirection = String(shipping_direction || "IMPORT")
    .trim()
    .toUpperCase();
  if (normalizedDirection !== "IMPORT" && normalizedDirection !== "EXPORT") {
    return { error: "Chiều vận chuyển không hợp lệ (IMPORT hoặc EXPORT)" };
  }

  if (normalizedDirection === "IMPORT") {
    const arrivalDate = String(flight_arrival_date || "").trim();
    const arrivalTime = String(flight_arrival_time || "").trim();
    if (!arrivalDate) {
      return { error: "Vui lòng chọn ngày hàng xuống khỏi máy bay" };
    }
    if (!isValidCalendarDateYmd(arrivalDate)) {
      return { error: "Ngày máy bay hạ cánh không hợp lệ" };
    }
    if (arrivalDate < getTodayYmdGMT7()) {
      return { error: "Ngày máy bay hạ cánh không được ở quá khứ" };
    }
    if (!arrivalTime) {
      return { error: "Vui lòng nhập giờ hàng xuống khỏi máy bay" };
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(arrivalTime)) {
      return { error: "Giờ máy bay hạ cánh không hợp lệ (HH:mm)" };
    }
  } else {
    const rawFlightDt = String(flight_datetime || "").trim();
    if (!rawFlightDt) {
      return { error: "Vui lòng chọn ngày giờ bay dự kiến của lô hàng xuất khẩu" };
    }
    const flightDt = parseFlightDatetime(rawFlightDt);
    if (!flightDt) {
      return { error: "Ngày giờ bay dự kiến không hợp lệ" };
    }
    if (flightDt.getTime() < Date.now()) {
      return {
        error: "Lịch bay dự kiến của đơn xuất khẩu không được ở quá khứ",
      };
    }
  }

  if (containsDangerousCargo(body)) {
    return {
      error: "Hệ thống không tiếp nhận hàng nguy hiểm theo quy định an toàn vận tải (BR-01).",
    };
  }

  if (required_pickup_date !== undefined && required_pickup_date !== null && String(required_pickup_date).trim()) {
    if (!isValidCalendarDateYmd(required_pickup_date)) {
      return { error: "Ngày lấy hàng yêu cầu không hợp lệ" };
    }
  }

  if (declared_value_usd !== undefined && declared_value_usd !== null && String(declared_value_usd).trim() !== "") {
    const valUsd = Number(declared_value_usd);
    if (!Number.isFinite(valUsd) || valUsd < 0) {
      return { error: "Giá trị khai báo hàng hóa không hợp lệ" };
    }
  }

  const topDeclaredCheck = parseDeclaredValueVnd(body.declared_value, "hàng hóa");
  if (topDeclaredCheck.error) return { error: topDeclaredCheck.error };
  const cleanDeclaredValue = topDeclaredCheck.value;

  let cleanNotes = null;
  if (!isBlankInput(body.notes)) {
    if (typeof body.notes !== "string") {
      return { error: "Ghi chú không hợp lệ" };
    }
    cleanNotes = body.notes.trim();
    if (cleanNotes.length > CONSULTATION_NOTES_MAX_LENGTH) {
      return { error: `Ghi chú quá dài (tối đa ${CONSULTATION_NOTES_MAX_LENGTH} ký tự)` };
    }
  }

  const vehicleCheck = normalizeConsultationVehicleKey(body.vehicle_type_required);
  if (vehicleCheck.error) return { error: vehicleCheck.error };
  const cleanVehicleType = vehicleCheck.value || "TRUCK_2.5T";

  const splitCheck = validateConsultationSplitDetails(
    body.request_split_trucks,
    body.split_details,
    cleanVehicleType,
  );
  if (splitCheck.error) return { error: splitCheck.error };
  const cleanSplitDetails = splitCheck.value;

  const normalizedItems = [];
  if (items !== undefined && items !== null) {
    if (!Array.isArray(items) || items.length === 0) {
      return { error: "Vui lòng nhập ít nhất 1 mặt hàng vận chuyển" };
    }
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i] || {};
      const itemLabel = `mặt hàng #${i + 1}`;
      const name = String(it.cargo_name || it.name || "").trim();
      if (!name) {
        return { error: `Vui lòng nhập tên hàng hóa cho ${itemLabel}` };
      }
      if (name.length > 255) {
        return { error: `Tên hàng hóa cho ${itemLabel} quá dài (tối đa 255 ký tự)` };
      }

      const rawUnitWeight = it.weight ?? it.weight_kg ?? it.actual_weight;
      if (rawUnitWeight === undefined || rawUnitWeight === null || String(rawUnitWeight).trim() === "") {
        return { error: `Vui lòng nhập trọng lượng cho ${itemLabel}` };
      }
      const unitWeight = Number(rawUnitWeight);
      if (!Number.isFinite(unitWeight) || unitWeight <= 0) {
        return { error: `Trọng lượng của ${itemLabel} không hợp lệ (phải lớn hơn 0 kg)` };
      }

      const qtyCheck = parseStrictPackageCount(it.package_count ?? it.quantity, itemLabel);
      if (qtyCheck.error) return { error: qtyCheck.error };
      const qty = qtyCheck.value;

      const unitCheck = validateConsultationUnit(it.package_unit ?? it.unit, itemLabel);
      if (unitCheck.error) return { error: unitCheck.error };
      const cleanUnit = unitCheck.value;

      const rawType = it.cargo_type || it.category || "GENERAL";
      if (!CONSULTATION_CARGO_TYPES.includes(String(rawType).trim().toUpperCase())) {
        return { error: `Loại hàng của ${itemLabel} không hợp lệ` };
      }
      const isBulk = String(rawType).trim().toUpperCase() === "BULK";

      const lCheck = parseStrictDimension(it.length_cm ?? it.length, `Chiều dài ${itemLabel}`);
      if (lCheck.error) return { error: lCheck.error };
      const wCheck = parseStrictDimension(it.width_cm ?? it.width, `Chiều rộng ${itemLabel}`);
      if (wCheck.error) return { error: wCheck.error };
      const hCheck = parseStrictDimension(it.height_cm ?? it.height, `Chiều cao ${itemLabel}`);
      if (hCheck.error) return { error: hCheck.error };

      const itemLength = isBulk ? null : lCheck.value;
      const itemWidth = isBulk ? null : wCheck.value;
      const itemHeight = isBulk ? null : hCheck.value;
      const dimCount = [itemLength, itemWidth, itemHeight].filter((d) => d !== null).length;
      if (dimCount > 0 && dimCount < 3) {
        return { error: `Vui lòng nhập đủ cả Dài, Rộng, Cao cho ${itemLabel} (hoặc để trống cả ba)` };
      }

      const itemDeclaredCheck = parseDeclaredValueVnd(it.declared_value, itemLabel);
      if (itemDeclaredCheck.error) return { error: itemDeclaredCheck.error };

      const actualWeightKg = Number((unitWeight * qty).toFixed(2));
      const hasAllDims = !isBulk && itemLength !== null && itemWidth !== null && itemHeight !== null;
      const volWeightKg = hasAllDims
        ? ((itemLength * itemWidth * itemHeight) / 5000) * qty
        : 0;
      const chargeableWeightKg = Number(Math.max(actualWeightKg, volWeightKg).toFixed(2));

      normalizedItems.push({
        cargo_name: name,
        cargo_type: normalizeCargoType(rawType),
        raw_cargo_type: String(rawType).trim().toUpperCase(),
        is_bulk: isBulk,
        package_count: qty,
        package_unit: cleanUnit || (isBulk ? "Chuyến" : "Kiện"),
        unit_weight_kg: unitWeight,
        actual_weight_kg: actualWeightKg,
        chargeable_weight_kg: chargeableWeightKg,
        length_cm: itemLength,
        width_cm: itemWidth,
        height_cm: itemHeight,
        stackable: !isBulk && it.stackable !== false,
        declared_value: itemDeclaredCheck.value,
        declared_value_usd: it.declared_value_usd ?? null,
        note: it.note ? String(it.note).trim() : null,
      });
    }
  } else {
    const cleanCargoName = String(cargo_name || "").trim();
    if (!cleanCargoName) {
      return { error: "Vui lòng nhập tên mặt hàng vận chuyển" };
    }
    if (cleanCargoName.length > 255) {
      return { error: "Tên mặt hàng quá dài (tối đa 255 ký tự)" };
    }

    const rawWeight = weight ?? weight_kg;
    if (rawWeight === undefined || rawWeight === null || String(rawWeight).trim() === "") {
      return { error: "Vui lòng nhập trọng lượng hàng hóa" };
    }
    const parsedWeight = Number(rawWeight);
    if (!Number.isFinite(parsedWeight) || parsedWeight <= 0) {
      return { error: "Trọng lượng hàng hóa không hợp lệ (phải lớn hơn 0 kg)" };
    }

    const qtyCheck = parseStrictPackageCount(package_count ?? quantity, "hàng hóa");
    if (qtyCheck.error) return { error: qtyCheck.error };
    const qty = qtyCheck.value;

    const unitCheck = validateConsultationUnit(package_unit ?? unit, "hàng hóa");
    if (unitCheck.error) return { error: unitCheck.error };
    const cleanUnit = unitCheck.value;

    const rawType = cargo_type || "GENERAL";
    if (!CONSULTATION_CARGO_TYPES.includes(String(rawType).trim().toUpperCase())) {
      return { error: "Loại hàng không hợp lệ" };
    }
    const isBulk = String(rawType).trim().toUpperCase() === "BULK";

    const lCheck = parseStrictDimension(length_cm, "Chiều dài");
    if (lCheck.error) return { error: lCheck.error };
    const wCheck = parseStrictDimension(width_cm, "Chiều rộng");
    if (wCheck.error) return { error: wCheck.error };
    const hCheck = parseStrictDimension(height_cm, "Chiều cao");
    if (hCheck.error) return { error: hCheck.error };

    const itemLength = isBulk ? null : lCheck.value;
    const itemWidth = isBulk ? null : wCheck.value;
    const itemHeight = isBulk ? null : hCheck.value;
    const dimCount = [itemLength, itemWidth, itemHeight].filter((d) => d !== null).length;
    if (dimCount > 0 && dimCount < 3) {
      return { error: "Vui lòng nhập đủ cả Dài, Rộng, Cao (hoặc để trống cả ba)" };
    }
    const actualWeightKg = Number(parsedWeight.toFixed(2));
    const hasAllDims = !isBulk && itemLength !== null && itemWidth !== null && itemHeight !== null;
    const volWeightKg = hasAllDims
      ? ((itemLength * itemWidth * itemHeight) / 5000) * qty
      : 0;
    const chargeableWeightKg = Number(Math.max(actualWeightKg, volWeightKg).toFixed(2));

    normalizedItems.push({
      cargo_name: cleanCargoName,
      cargo_type: normalizeCargoType(rawType),
      raw_cargo_type: String(rawType).trim().toUpperCase(),
      is_bulk: isBulk,
      package_count: qty,
      package_unit: cleanUnit || (isBulk ? "Chuyến" : "Kiện"),
      unit_weight_kg: Number((actualWeightKg / qty).toFixed(2)),
      actual_weight_kg: actualWeightKg,
      chargeable_weight_kg: chargeableWeightKg,
      length_cm: itemLength,
      width_cm: itemWidth,
      height_cm: itemHeight,
      stackable: !isBulk,
      declared_value_usd: null,
      note: null,
    });
  }

  const totalActualWeight = Number(
    normalizedItems.reduce((sum, it) => sum + it.actual_weight_kg, 0).toFixed(2),
  );
  const totalChargeableWeight = Number(
    normalizedItems.reduce((sum, it) => sum + it.chargeable_weight_kg, 0).toFixed(2),
  );
  const totalPackages = normalizedItems.reduce((sum, it) => sum + it.package_count, 0);
  const effectiveWeight = Math.max(totalActualWeight, totalChargeableWeight);

  if (effectiveWeight <= 0) {
    return { error: "Trọng lượng hàng hóa không hợp lệ (phải lớn hơn 0 kg)" };
  }
  // BR-01 / MSG52: form công khai chỉ nhận tổng khối lượng thực ≤ 4.000 kg (chốt 01/12).
  // Đơn lớn hơn (tách nhiều xe, tới 500 tấn) do Dispatcher tạo trực tiếp qua validateDirectOrderInput.
  if (totalActualWeight > PUBLIC_FORM_MAX_ACTUAL_WEIGHT_KG) {
    return {
      error: "Đơn hàng trên 4.000 kg. Vui lòng liên hệ trực tiếp điều phối viên để bố trí phương án vận chuyển.",
      code: "MSG52",
    };
  }

  return {
    cleanCustomerName,
    cleanCustomerPhone,
    cleanCustomerEmail,
    cleanTaxCode,
    cleanAccountingEmail,
    hasPickupLocId,
    hasDeliveryLocId,
    cleanPickupAddress,
    cleanDeliveryAddress,
    cleanReceiverName,
    cleanReceiverPhone,
    normalizedDirection,
    items: normalizedItems,
    totalActualWeight,
    totalChargeableWeight,
    totalPackages,
    effectiveWeight,
    cleanDeclaredValue,
    cleanNotes,
    cleanVehicleType,
    cleanSplitDetails,
    cleanPickupCoords,
    cleanDeliveryCoords,
    pickupNeedsGeocode,
    deliveryNeedsGeocode,
  };
};

const buildConsultationCargoRows = (orderId, normalizedItems, { declared_value, declared_value_usd, notes } = {}) => {
  const rows = [];
  for (let i = 0; i < normalizedItems.length; i += 1) {
    const it = normalizedItems[i];
    const itemDeclaredVnd = it.declared_value ?? (i === 0 ? declared_value : null);
    const itemDeclaredUsd = it.declared_value_usd ?? (i === 0 ? declared_value_usd : null);
    rows.push({
      order_id: orderId,
      cargo_type: it.cargo_type,
      cargo_name: it.cargo_name,
      quantity: it.package_count,
      unit: it.package_unit,
      actual_weight_kg: it.actual_weight_kg,
      length_cm: it.length_cm,
      width_cm: it.width_cm,
      height_cm: it.height_cm,
      stackable: it.stackable,
      chargeable_weight_kg: it.chargeable_weight_kg,
      declared_value: toDeclaredValueBigInt(itemDeclaredVnd, itemDeclaredUsd),
      special_request_note: it.note || (notes ? String(notes).trim() : null),
    });
  }
  return rows;
};

const calculateConsultationCargoMetrics = ({
  weight,
  cargo_name,
  cargo_type,
  package_count,
  length_cm,
  width_cm,
  height_cm,
  items,
}) => {
  let actualWeight = parseFloat(weight) || 0;
  let chargeableWeight = 0;
  let finalCargoDesc = cargo_name || "Hàng bách hóa / Linh kiện";
  let totalPackages = parseInt(package_count, 10) || 1;
  let l = parseFloat(length_cm) || null;
  let w = parseFloat(width_cm) || null;
  let h = parseFloat(height_cm) || null;

  if (items && Array.isArray(items) && items.length > 0) {
    totalPackages = items.reduce(
      (sum, it) => sum + (parseInt(it.package_count, 10) || 1),
      0,
    );
    actualWeight = items.reduce((sum, it) => {
      const unitW = parseFloat(it.weight) || 0;
      const cnt = parseInt(it.package_count, 10) || 1;
      return sum + unitW * cnt;
    }, 0);
    chargeableWeight = items.reduce((sum, it) => {
      const unitW = parseFloat(it.weight) || 0;
      const cnt = parseInt(it.package_count, 10) || 1;
      const totalItemW = unitW * cnt;
      if (it.cargo_type === "BULK") return sum + totalItemW;
      const il = parseFloat(it.length_cm) || 0;
      const iw = parseFloat(it.width_cm) || 0;
      const ih = parseFloat(it.height_cm) || 0;
      const unitVol = il > 0 && iw > 0 && ih > 0 ? (il * iw * ih) / 5000 : 0;
      const totalItemVol = unitVol * cnt;
      return sum + Math.max(totalItemW, totalItemVol);
    }, 0);
    finalCargoDesc = items
      .map(
        (it) =>
          `${it.cargo_name || "Hàng"} (${it.package_count || 1} ${it.package_unit || "kiện"})`,
      )
      .join(", ");
    l = parseFloat(items[0]?.length_cm) > 0 ? parseFloat(items[0].length_cm) : null;
    w = parseFloat(items[0]?.width_cm) > 0 ? parseFloat(items[0].width_cm) : null;
    h = parseFloat(items[0]?.height_cm) > 0 ? parseFloat(items[0].height_cm) : null;
  } else {
    const isBulk = cargo_type === "BULK";
    l = !isBulk && parseFloat(length_cm) > 0 ? parseFloat(length_cm) : null;
    w = !isBulk && parseFloat(width_cm) > 0 ? parseFloat(width_cm) : null;
    h = !isBulk && parseFloat(height_cm) > 0 ? parseFloat(height_cm) : null;
    actualWeight = actualWeight || 0;
    const volWeight = !isBulk && l && w && h ? (l * w * h) / 5000 : 0;
    chargeableWeight = isBulk
      ? actualWeight
      : Math.max(actualWeight, volWeight);
  }

  return {
    actualWeight,
    chargeableWeight,
    finalCargoDesc,
    totalPackages,
    l,
    w,
    h,
  };
};

const validateDirectOrderInput = (body) => {
  const {
    customer_name,
    customer_phone,
    customer_email,
    customer_address,
    pickup_address,
    delivery_address,
    weight_kg,
    agreed_price,
    cargo_name,
    receiver_name,
    receiver_phone,
  } = body;

  if (!customer_name || !String(customer_name).trim()) {
    return { error: "Vui lòng nhập tên khách hàng / tên công ty" };
  }
  if (!customer_phone || !String(customer_phone).trim()) {
    return { error: "Vui lòng nhập số điện thoại khách hàng" };
  }
  if (!customer_email || !String(customer_email).trim()) {
    return { error: "Vui lòng nhập email khách hàng" };
  }
  if (
    !body.pickup_location_id &&
    (!pickup_address || !String(pickup_address).trim())
  ) {
    return { error: "Vui lòng chọn hoặc nhập điểm lấy hàng" };
  }
  if (
    !body.delivery_location_id &&
    ((!delivery_address && !customer_address) ||
      !String(delivery_address || customer_address).trim())
  ) {
    return { error: "Vui lòng chọn hoặc nhập điểm giao hàng" };
  }
  if (!receiver_name || !String(receiver_name).trim()) {
    return { error: "Vui lòng nhập tên người nhận hàng / liên hệ" };
  }
  if (!receiver_phone || !String(receiver_phone).trim()) {
    return {
      error: "Vui lòng nhập số điện thoại người nhận hàng / liên hệ",
    };
  }

  if (containsDangerousCargo(body)) {
    return {
      error: "Hệ thống không tiếp nhận hàng nguy hiểm theo quy định an toàn vận tải (BR-01).",
    };
  }

  const hasItemsArr = Array.isArray(body.items) && body.items.length > 0;
  const primaryCargoName = hasItemsArr ? body.items[0]?.cargo_name : cargo_name;
  if (!primaryCargoName || !String(primaryCargoName).trim()) {
    return { error: "Vui lòng nhập tên mặt hàng vận chuyển" };
  }

  const parsedWeight = parseFloat(
    weight_kg ||
      (hasItemsArr
        ? body.items.reduce(
            (sum, it) =>
              sum +
              (parseFloat(it.weight_kg || it.actual_weight || it.weight) || 0),
            0,
          )
        : null),
  );
  if (isNaN(parsedWeight) || parsedWeight <= 0) {
    return {
      error: "Trọng lượng hàng hóa không hợp lệ (phải lớn hơn 0 kg)",
    };
  }
  if (parsedWeight > 500000) {
    return {
      error: `Tổng trọng lượng đơn hàng (${parsedWeight.toLocaleString("vi-VN")} kg) vượt quá giới hạn hệ thống (500 tấn)`,
    };
  }

  const parsedPrice = parseInt(agreed_price, 10);
  if (isNaN(parsedPrice) || parsedPrice <= 0) {
    return {
      error: "Giá cước thỏa thuận không hợp lệ (phải lớn hơn 0 VNĐ)",
    };
  }

  if (String(customer_name).trim().length > 255) {
    return { error: "Tên khách hàng quá dài (tối đa 255 ký tự)" };
  }
  if (String(receiver_name).trim().length > 255) {
    return { error: "Tên người nhận quá dài (tối đa 255 ký tự)" };
  }

  const phoneRegex = /^(0[3|5|7|8|9])[0-9]{8}$/;
  const cleanCustomerPhone = String(customer_phone)
    .trim()
    .replace(/[\s.-]/g, "");
  if (!phoneRegex.test(cleanCustomerPhone)) {
    return {
      error:
        "Số điện thoại khách hàng không đúng định dạng (yêu cầu 10 chữ số hợp lệ, bắt đầu bằng 03, 05, 07, 08 hoặc 09)",
    };
  }

  const cleanReceiverPhone = String(receiver_phone)
    .trim()
    .replace(/[\s.-]/g, "");
  if (!phoneRegex.test(cleanReceiverPhone)) {
    return {
      error:
        "Số điện thoại người nhận không đúng định dạng (yêu cầu 10 chữ số hợp lệ)",
    };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const cleanCustomerEmail = String(customer_email).trim().toLowerCase();
  if (!emailRegex.test(cleanCustomerEmail)) {
    return { error: "Email khách hàng không đúng định dạng" };
  }

  let cleanTaxCode = null;
  if (body.customer_tax_code && String(body.customer_tax_code).trim()) {
    cleanTaxCode = String(body.customer_tax_code).trim();
    const taxCodeRegex = /^[0-9]{10}(-[0-9]{3})?$|^[0-9]{13}$/;
    if (!taxCodeRegex.test(cleanTaxCode)) {
      return {
        error:
          "Mã số thuế không đúng định dạng (yêu cầu 10 chữ số hoặc 13 chữ số, ví dụ 0101234567 hoặc 0101234567-001)",
      };
    }
  }

  if (customer_address && String(customer_address).trim()) {
    const cCheck = validateVietnamAddressText(customer_address);
    if (!cCheck.valid) {
      return {
        error: `Địa chỉ trụ sở / kho khách hàng không hợp lệ: ${cCheck.reason}`,
      };
    }
  }
  if (
    !body.pickup_location_id &&
    pickup_address &&
    String(pickup_address).trim()
  ) {
    const pCheck = validateVietnamAddressText(pickup_address);
    if (!pCheck.valid) {
      return { error: `Điểm lấy hàng không hợp lệ: ${pCheck.reason}` };
    }
  }
  if (
    !body.delivery_location_id &&
    delivery_address &&
    String(delivery_address).trim()
  ) {
    const dCheck = validateVietnamAddressText(delivery_address);
    if (!dCheck.valid) {
      return { error: `Điểm giao hàng không hợp lệ: ${dCheck.reason}` };
    }
  }

  return {
    parsedWeight,
    parsedPrice,
    cleanCustomerPhone,
    cleanReceiverPhone,
    cleanCustomerEmail,
    cleanTaxCode,
  };
};

const buildDirectOrderCargoRows = (orderId, body, parsedWeight) => {
  const {
    items,
    cargo_type,
    cargo_name,
    package_count,
    package_unit,
    length_cm,
    width_cm,
    height_cm,
    declared_value_usd,
    order_notes,
  } = body;

  const cargoRows = [];
  if (Array.isArray(items) && items.length > 0) {
    for (const it of items) {
      const itBulk = it.cargo_type === "BULK" || it.cargo_type === "Bulk";
      const itActualWeight =
        parseFloat(it.weight_kg || it.actual_weight || it.weight) || 0;
      let itLength = null;
      let itWidth = null;
      let itHeight = null;
      let itStackable = true;
      let itChargeable = itActualWeight;

      if (itBulk) {
        itStackable = false;
      } else {
        const hasDimensions =
          (it.length_cm && parseFloat(it.length_cm) > 0) ||
          (it.width_cm && parseFloat(it.width_cm) > 0) ||
          (it.height_cm && parseFloat(it.height_cm) > 0);
        if (hasDimensions) {
          itLength = parseFloat(it.length_cm) || 0;
          itWidth = parseFloat(it.width_cm) || 0;
          itHeight = parseFloat(it.height_cm) || 0;
          const itQty = parseInt(it.package_count || it.quantity, 10) || 1;
          const volWeight = ((itLength * itWidth * itHeight) / 5000) * itQty;
          itChargeable = Math.max(itActualWeight, volWeight);
          itStackable = it.stackable !== false;
        } else {
          itStackable = it.stackable !== false;
        }
      }

      cargoRows.push({
        order_id: orderId,
        cargo_type: itBulk
          ? "Bulk"
          : it.cargo_type === "PALLET" || it.cargo_type === "Pallet"
            ? "Pallet"
            : "General",
        cargo_name: it.cargo_name || "Hàng hóa",
        quantity: parseInt(it.package_count || it.quantity, 10) || 1,
        unit: it.package_unit || (itBulk ? "Chuyến" : "Kiện"),
        actual_weight_kg: itActualWeight,
        length_cm: itLength,
        width_cm: itWidth,
        height_cm: itHeight,
        stackable: itStackable,
        chargeable_weight_kg: parseFloat(itChargeable.toFixed(2)),
        declared_value: toDeclaredValueBigInt(
          it.declared_value ?? body.declared_value,
          it.declared_value_usd ?? declared_value_usd
        ),
        special_request_note: it.note || order_notes || null,
      });
    }
  } else {
    const isBulk = cargo_type === "BULK" || cargo_type === "Bulk";
    let l = null;
    let w = null;
    let h = null;
    let stackable = true;
    let chargeable = parsedWeight;

    if (isBulk) {
      stackable = false;
    } else {
      const hasDims =
        (length_cm && parseFloat(length_cm) > 0) ||
        (width_cm && parseFloat(width_cm) > 0) ||
        (height_cm && parseFloat(height_cm) > 0);
      if (hasDims) {
        l = parseFloat(length_cm) || 0;
        w = parseFloat(width_cm) || 0;
        h = parseFloat(height_cm) || 0;
        const singleQty = parseInt(package_count, 10) || 1;
        const volWeight = ((l * w * h) / 5000) * singleQty;
        chargeable = Math.max(parsedWeight, volWeight);
      }
    }

    cargoRows.push({
      order_id: orderId,
      cargo_type: isBulk
        ? "Bulk"
        : cargo_type === "PALLET" || cargo_type === "Pallet"
          ? "Pallet"
          : "General",
      cargo_name:
        cargo_name ||
        (isBulk ? "Hàng rời tính theo trọng tải" : "Hàng bách hóa / Linh kiện"),
      quantity: parseInt(package_count, 10) || 1,
      unit: package_unit || (isBulk ? "Chuyến" : "Kiện"),
      actual_weight_kg: parsedWeight,
      length_cm: l,
      width_cm: w,
      height_cm: h,
      stackable,
      chargeable_weight_kg: parseFloat(chargeable.toFixed(2)),
      declared_value: toDeclaredValueBigInt(body.declared_value, declared_value_usd),
      special_request_note: order_notes || null,
    });
  }

  return cargoRows;
};

module.exports = {
  toDateObj,
  VEHICLE_MAX_PAYLOAD,
  getVehicleMaxPayload,
  resolveAlsLocationIdIfValid,
  getOrCreateLocation,
  getNextDispatcherForWebOrder,
  resolveOrderPickupAndDeliveryLocations,
  normalizeCargoType,
  validateConsultationOrderInput,
  CONSULTATION_CUSTOMS_FEE_VND,
  estimateRoadRoute,
  buildConsultationCargoRows,
  calculateConsultationCargoMetrics,
  validateDirectOrderInput,
  buildDirectOrderCargoRows,
};
