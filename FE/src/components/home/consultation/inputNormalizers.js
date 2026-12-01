// Lọc ký tự ngay khi gõ/dán cho các ô số của form Đăng ký tư vấn & báo giá.
export const PHONE_MAX_LENGTH = 10;
export const TAX_CODE_MAX_LENGTH = 14; // 0101234567-001

// SĐT chỉ gồm chữ số. Dán "+84 988 123 456" hoặc "84988123456" sẽ đổi về "0988123456".
export const normalizePhoneInput = (val) => {
  if (typeof val !== 'string') return val;
  let digits = val.replace(/\D/g, '');
  if (/^84\d{9}$/.test(digits)) digits = `0${digits.slice(2)}`;
  return digits.slice(0, PHONE_MAX_LENGTH);
};

/**
 * Lọc chuỗi đang gõ trong ô số: chỉ giữ chữ số (và 1 dấu thập phân nếu decimals > 0),
 * bỏ số 0 thừa ở đầu, giới hạn số chữ số thập phân và không cho vượt `max`.
 * Dấu "," được hiểu là dấu thập phân (thói quen gõ của người Việt).
 * Trả về chuỗi đã lọc ('' nếu rỗng).
 */
export const sanitizeNumericText = (raw, { decimals = 0, max = Infinity } = {}) => {
  let text = String(raw ?? '');
  if (decimals > 0) {
    text = text.replace(/,/g, '.').replace(/[^0-9.]/g, '');
    const dot = text.indexOf('.');
    if (dot !== -1) {
      const intPart = text.slice(0, dot);
      const fracPart = text.slice(dot + 1).replace(/\./g, '').slice(0, decimals);
      text = `${intPart || '0'}.${fracPart}`;
    }
  } else {
    text = text.replace(/\D/g, '');
  }
  if (!text) return '';

  // Bỏ số 0 thừa ở đầu: "007" → "7", nhưng giữ "0" và "0.5"
  text = text.replace(/^0+(?=\d)/, '');

  if (Number(text) > max) return String(max);
  return text;
};

// Hiển thị số nguyên có dấu chấm ngăn hàng nghìn: 100000000 → "100.000.000"
export const formatThousands = (digits) =>
  String(digits ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// MST chỉ gồm chữ số, cho phép một dấu "-" ngăn mã chi nhánh (VD: 0101234567-001).
export const normalizeTaxCode = (val) => {
  if (typeof val !== 'string') return val;
  const cleaned = val.replace(/[^0-9-]/g, '');
  const firstDash = cleaned.indexOf('-');
  const singleDash = firstDash === -1
    ? cleaned
    : cleaned.slice(0, firstDash + 1) + cleaned.slice(firstDash + 1).replace(/-/g, '');
  return singleDash.slice(0, TAX_CODE_MAX_LENGTH);
};
