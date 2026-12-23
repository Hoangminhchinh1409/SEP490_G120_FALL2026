const { parseVndAmount } = require('./moneyParser');

// Trần mỗi khoản phụ phí (tài xế đề xuất hoặc điều phối ghi nhận). SRS không quy định mức, chốt 12/12.
const MAX_EXTRA_FEE_AMOUNT = 100000000;

const badRequest = (message) => {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
};

/** Số tiền phụ phí: số nguyên VNĐ > 0 và không vượt trần. Sai thì ném lỗi 400. */
const parseExtraFeeAmount = (value) => {
  // Số quá lớn (VD 1e18) vượt giới hạn số nguyên an toàn → vẫn báo là vượt trần cho dễ hiểu
  const tooLargeNumber = typeof value === 'number' && Number.isFinite(value) && value > MAX_EXTRA_FEE_AMOUNT;
  const amount = tooLargeNumber ? value : parseVndAmount(value);
  if (!tooLargeNumber && (!Number.isInteger(amount) || amount <= 0)) {
    throw badRequest('Số tiền phụ phí không hợp lệ: nhập số nguyên lớn hơn 0 (VD 1500000 hoặc 1.500.000).');
  }
  if (amount > MAX_EXTRA_FEE_AMOUNT) {
    throw badRequest(`Số tiền phụ phí không được vượt quá ${MAX_EXTRA_FEE_AMOUNT.toLocaleString('vi-VN')} đ cho mỗi khoản.`);
  }
  return amount;
};

/**
 * Phí không bắt buộc (phí chờ, lưu kho, giao lại...): trống hoặc 0 = không thu (trả 0).
 * Âm, có chữ, có phần lẻ hoặc vượt trần → lỗi 400 ghi rõ tên khoản phí.
 */
const parseOptionalFeeAmount = (value, label) => {
  if (value === undefined || value === null || value === 0 || value === '0') return 0;
  if (typeof value === 'string' && value.trim() === '') return 0;
  try {
    return parseExtraFeeAmount(value);
  } catch (err) {
    throw badRequest(`${label}: ${err.message.charAt(0).toLowerCase()}${err.message.slice(1)}`);
  }
};

/** Ảnh chứng từ: ảnh JPG/PNG/WEBP dạng base64 hoặc ảnh đã tải lên kho ảnh của hệ thống. */
const isAllowedFeePhoto = (value) => {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(text)) return true;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
};

const assertFeePhoto = (value) => {
  if (!isAllowedFeePhoto(value)) {
    throw badRequest('Ảnh chứng từ phụ phí không hợp lệ. Vui lòng chụp hoặc tải ảnh lên lại.');
  }
};

module.exports = { MAX_EXTRA_FEE_AMOUNT, parseExtraFeeAmount, parseOptionalFeeAmount, isAllowedFeePhoto, assertFeePhoto };
