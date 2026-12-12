/**
 * Đọc số tiền VNĐ (số nguyên, không có phần lẻ) do người dùng nhập hoặc lấy từ file.
 *
 * Nhận: số nguyên >= 0, chuỗi chữ số "1500000", chuỗi có dấu phân cách hàng nghìn
 * đều nhau "1.500.000" / "1,500,000", có thể kèm "đ" / "VND" và khoảng trắng.
 * Từ chối (trả NaN): true/false, mảng, số có phần lẻ ("1000000.50", 12.5), chữ lẫn số ("12abc"),
 * số âm, dấu phân cách sai chỗ ("1,5").
 *
 * @returns {number|null} số tiền; null khi bỏ trống (null, undefined, chuỗi rỗng / toàn khoảng trắng); NaN khi sai.
 */
const parseVndAmount = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : NaN;
  }
  if (typeof value !== 'string') return NaN;

  const text = value.replace(/vnđ|vnd|đ/gi, '').replace(/\s+/g, '');
  if (text === '') return null;

  let digits = null;
  if (/^\d+$/.test(text)) digits = text;
  else if (/^\d{1,3}(\.\d{3})+$/.test(text)) digits = text.replace(/\./g, '');
  else if (/^\d{1,3}(,\d{3})+$/.test(text)) digits = text.replace(/,/g, '');
  if (digits === null) return NaN;

  const amount = Number(digits);
  return Number.isSafeInteger(amount) ? amount : NaN;
};

module.exports = { parseVndAmount };
