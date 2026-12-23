// Kiểm tra danh mục hàng hóa của form Đăng ký tư vấn & báo giá.
// Giới hạn khớp BE validateConsultationOrderInput (BE/controllers/order/orderCreationHelper.js).
export const CARGO_NAME_MAX_LENGTH = 255;
export const CARGO_UNIT_MAX_LENGTH = 50;
export const CARGO_DIMENSION_MAX_CM = 1200;
// Giới hạn từng chiều theo lòng thùng xe / container (khớp BE MAX_DIM_BY_AXIS_CM)
export const CARGO_DIMENSION_LIMITS_CM = { length_cm: 1200, width_cm: 245, height_cm: 260 };
export const DECLARED_VALUE_MIN_VND = 100000;
export const DECLARED_VALUE_MAX_VND = 100000000000;

// Form công khai tối đa 30.000 kg (30 tấn, MSG52) nên 1 kiện cũng không thể nặng hơn; số kiện đủ rộng cho hàng nhỏ
export const CARGO_PACKAGE_COUNT_MAX = 10000;
export const CARGO_UNIT_WEIGHT_MAX_KG = 30000;

export const CARGO_UNIT_OPTIONS = ['Kiện', 'Thùng', 'Hộp', 'Pallet', 'Bao', 'Cuộn', 'Chiếc', 'Bộ', 'Chuyến'];

export const CARGO_DIMENSION_FIELDS = ['length_cm', 'width_cm', 'height_cm'];

// Tên phải có chữ: "@@@ 123 !!!" không phải tên người / công ty / hàng hóa
export const hasMeaningfulLetters = (value, minLetters = 2) =>
  (String(value || '').match(/[a-zA-ZÀ-ỹ]/g) || []).length >= minLetters;

// Hàng nguy hiểm: so khớp chữ đã bỏ dấu theo cả cụm từ (khớp BE utils/dangerousCargo.js).
// Không dùng "dau do" (đậu đỏ), "gas" đứng riêng (nước có gas), "acid" (folic acid) để tránh chặn nhầm.
export const DANGEROUS_CARGO_KEYWORDS = [
  'chat no', 'vat lieu no', 'thuoc no', 'kip no', 'ngoi no', 'phao no', 'phao hoa', 'chay no',
  'phong xa', 'chat doc', 'hoa chat doc', 'axit',
  'de chay', 'xang', 'dau diesel', 'dau hoa', 'dau thai', 'nhien lieu', 'khi gas', 'binh gas', 'gas lpg', 'lpg', 'khi hoa long',
  'explosive', 'explosives', 'fireworks', 'radioactive', 'hazmat', 'dangerous goods', 'flammable', 'gasoline', 'petrol', 'diesel'
];

// Cụm từ hàng thường chứa chữ trùng từ khoá nguy hiểm (VD "xăng-đan" là dép): bỏ đi trước khi so khớp (khớp BE).
export const SAFE_CARGO_PHRASES = ['xang dan'];

export const isDangerousCargoText = (value) => {
  const folded = String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!folded) return false;
  let padded = ` ${folded} `;
  SAFE_CARGO_PHRASES.forEach((phrase) => {
    padded = padded.split(` ${phrase} `).join('  ');
  });
  return DANGEROUS_CARGO_KEYWORDS.some((keyword) => padded.includes(` ${keyword} `));
};

const isFilled = (v) => v !== null && v !== undefined && String(v).trim() !== '';

// Đơn vị hiển thị của 1 mặt hàng: đơn vị khách chọn, mặc định "Chuyến" cho hàng rời, "Kiện" cho hàng khác
// (khớp giá trị mặc định gửi lên BE trong ConsultationBookingModal)
export const getItemUnit = (item = {}) => {
  const unit = String(item.package_unit || '').trim();
  if (unit) return unit;
  return item.cargo_type === 'BULK' ? 'Chuyến' : 'Kiện';
};

// Dạng chữ thường để ghép câu: "kg/thùng", "10 pallet"
export const getItemUnitLabel = (item = {}) => getItemUnit(item).toLowerCase();

// Tổng số lượng gom theo đơn vị, giữ thứ tự xuất hiện: "12 thùng, 3 pallet"
export const summarizeQuantitiesByUnit = (items = []) => {
  const totals = new Map();
  items.forEach((item) => {
    const unit = getItemUnitLabel(item);
    totals.set(unit, (totals.get(unit) || 0) + clampPackageCount(item.package_count));
  });
  return Array.from(totals, ([unit, count]) => `${count.toLocaleString('vi-VN')} ${unit}`).join(', ');
};

// Số kiện dùng cho tính toán (tổng trọng lượng, gợi ý xe, xếp 3D): luôn trong [1, MAX]
// để giá trị đang gõ dở (VD: 999999999) không làm treo trình duyệt.
export const clampPackageCount = (v) => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, CARGO_PACKAGE_COUNT_MAX);
};

// Trả về lỗi của một mặt hàng dạng { field: message }; rỗng nếu hợp lệ.
// Lỗi kích thước gom vào khóa `dimensions` vì đi theo nhóm Dài/Rộng/Cao.
export const validateCargoItem = (item = {}) => {
  const errors = {};

  const name = String(item.cargo_name || '').trim();
  const lettersCount = (name.match(/[a-zA-ZÀ-ỹ]/g) || []).length;
  if (!name) errors.cargo_name = 'Vui lòng nhập tên hàng hóa';
  else if (lettersCount < 2) errors.cargo_name = 'Tên hàng hóa cần tối thiểu 2 chữ cái có nghĩa';
  else if (name.length > CARGO_NAME_MAX_LENGTH) errors.cargo_name = `Tối đa ${CARGO_NAME_MAX_LENGTH} ký tự`;
  else if (isDangerousCargoText(name)) {
    errors.cargo_name = 'NEXLOG không nhận vận chuyển hàng nguy hiểm (chất nổ, xăng dầu, khí gas, hóa chất độc...)';
  }

  if (!item.cargo_type) errors.cargo_type = 'Vui lòng chọn loại hàng';

  if (isFilled(item.package_count)) {
    const qty = Number(item.package_count);
    if (!Number.isInteger(qty) || qty < 1) errors.package_count = 'Số nguyên ≥ 1';
    else if (qty > CARGO_PACKAGE_COUNT_MAX) {
      errors.package_count = `Tối đa ${CARGO_PACKAGE_COUNT_MAX.toLocaleString('vi-VN')}`;
    }
  }

  const unit = String(item.package_unit || '').trim();
  if (unit.length > CARGO_UNIT_MAX_LENGTH) {
    errors.package_unit = `Tối đa ${CARGO_UNIT_MAX_LENGTH} ký tự`;
  } else if (unit && !CARGO_UNIT_OPTIONS.includes(unit)) {
    errors.package_unit = 'Vui lòng chọn đơn vị trong danh sách';
  }

  if (!isFilled(item.weight)) errors.weight = 'Vui lòng nhập trọng lượng';
  else if (!(Number(item.weight) > 0)) errors.weight = 'Trọng lượng phải lớn hơn 0 kg';
  else if (Number(item.weight) > CARGO_UNIT_WEIGHT_MAX_KG) {
    errors.weight = `Tối đa ${CARGO_UNIT_WEIGHT_MAX_KG.toLocaleString('vi-VN')} kg/${getItemUnitLabel(item)}`;
  }

  if (item.cargo_type !== 'BULK') {
    const filled = CARGO_DIMENSION_FIELDS.map((f) => item[f]).filter(isFilled);
    if (filled.length > 0 && filled.length < 3) {
      errors.dimensions = 'Nhập đủ Dài, Rộng, Cao (hoặc để trống cả ba)';
    } else if (
      CARGO_DIMENSION_FIELDS.some((f) => isFilled(item[f]) && !(Number(item[f]) >= 1 && Number(item[f]) <= CARGO_DIMENSION_LIMITS_CM[f]))
    ) {
      const { length_cm: l, width_cm: w, height_cm: h } = CARGO_DIMENSION_LIMITS_CM;
      errors.dimensions = `Dài 1–${l.toLocaleString('vi-VN')} cm, Rộng 1–${w} cm, Cao 1–${h} cm`;
    }
  }

  if (isFilled(item.declared_value)) {
    const dv = Number(item.declared_value);
    if (!Number.isFinite(dv) || !Number.isInteger(dv)) {
      errors.declared_value = 'Giá trị hàng khai báo phải là số nguyên VNĐ hợp lệ';
    } else if (dv < DECLARED_VALUE_MIN_VND) {
      errors.declared_value = `Giá trị khai báo tối thiểu ${DECLARED_VALUE_MIN_VND.toLocaleString('vi-VN')} VNĐ (hoặc để trống)`;
    } else if (dv > DECLARED_VALUE_MAX_VND) {
      errors.declared_value = 'Giá trị khai báo tối đa 100 tỷ VNĐ';
    }
  }

  return errors;
};

// Trả về { [item.id]: { field: message } } chỉ cho các mặt hàng có lỗi.
export const validateCargoItems = (items = []) => {
  const result = {};
  items.forEach((item) => {
    const errs = validateCargoItem(item);
    if (Object.keys(errs).length > 0) result[item.id] = errs;
  });
  return result;
};

// Khi người dùng sửa một ô, xóa lỗi của ô đó (các ô kích thước dùng chung lỗi `dimensions`).
export const clearCargoFieldError = (cargoErrors, itemId, field) => {
  const itemErrs = cargoErrors[itemId];
  if (!itemErrs) return cargoErrors;
  const key = CARGO_DIMENSION_FIELDS.includes(field) ? 'dimensions' : field;
  if (!itemErrs[key]) return cargoErrors;
  const rest = { ...itemErrs };
  delete rest[key];
  const next = { ...cargoErrors };
  if (Object.keys(rest).length > 0) next[itemId] = rest;
  else delete next[itemId];
  return next;
};
