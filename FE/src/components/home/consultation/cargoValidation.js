// Kiểm tra danh mục hàng hóa của form Đăng ký tư vấn & báo giá.
// Giới hạn khớp BE validateConsultationOrderInput (BE/controllers/order/orderCreationHelper.js).
export const CARGO_NAME_MAX_LENGTH = 255;
export const CARGO_UNIT_MAX_LENGTH = 50;
export const CARGO_DIMENSION_MAX_CM = 99999;
export const DECLARED_VALUE_MAX_VND = 1000000000000;

export const CARGO_DIMENSION_FIELDS = ['length_cm', 'width_cm', 'height_cm'];

const isFilled = (v) => v !== null && v !== undefined && String(v).trim() !== '';

// Trả về lỗi của một mặt hàng dạng { field: message }; rỗng nếu hợp lệ.
// Lỗi kích thước gom vào khóa `dimensions` vì đi theo nhóm Dài/Rộng/Cao.
export const validateCargoItem = (item = {}) => {
  const errors = {};

  const name = String(item.cargo_name || '').trim();
  if (!name) errors.cargo_name = 'Vui lòng nhập tên hàng hóa';
  else if (name.length > CARGO_NAME_MAX_LENGTH) errors.cargo_name = `Tối đa ${CARGO_NAME_MAX_LENGTH} ký tự`;

  if (!item.cargo_type) errors.cargo_type = 'Vui lòng chọn loại hàng';

  if (isFilled(item.package_count)) {
    const qty = Number(item.package_count);
    if (!Number.isInteger(qty) || qty < 1) errors.package_count = 'Số nguyên ≥ 1';
  }

  if (String(item.package_unit || '').trim().length > CARGO_UNIT_MAX_LENGTH) {
    errors.package_unit = `Tối đa ${CARGO_UNIT_MAX_LENGTH} ký tự`;
  }

  if (!isFilled(item.weight)) errors.weight = 'Vui lòng nhập trọng lượng';
  else if (!(Number(item.weight) > 0)) errors.weight = 'Trọng lượng phải lớn hơn 0 kg';

  if (item.cargo_type !== 'BULK') {
    const filled = CARGO_DIMENSION_FIELDS.map((f) => item[f]).filter(isFilled);
    if (filled.length > 0 && filled.length < 3) {
      errors.dimensions = 'Nhập đủ Dài, Rộng, Cao (hoặc để trống cả ba)';
    } else if (filled.some((d) => !(Number(d) >= 1 && Number(d) <= CARGO_DIMENSION_MAX_CM))) {
      errors.dimensions = `Mỗi chiều từ 1 đến ${CARGO_DIMENSION_MAX_CM.toLocaleString('vi-VN')} cm`;
    }
  }

  if (isFilled(item.declared_value)) {
    const dv = Number(item.declared_value);
    if (!Number.isFinite(dv) || dv < 0 || dv > DECLARED_VALUE_MAX_VND) {
      errors.declared_value = 'Giá trị từ 0 đến 1.000 tỷ VNĐ';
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
