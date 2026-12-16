/**
 * Nội dung thông báo lưu trong DB có thể mở đầu bằng thẻ nội bộ để chống gửi trùng / thống kê,
 * VD "[MSG44][TRIP:12]", "[JOB-06 2026-12-16][TRUCK_INSPECTION:5]". Các thẻ này giữ nguyên trong DB
 * (job và thống kê tìm theo chúng) nhưng phải bỏ đi trước khi trả cho người dùng.
 * Thẻ nghiệp vụ người dùng hiểu được (mã đơn "[ALS-0012]", "[INC-003]", "[TẮC THÔNG QUAN]") được giữ.
 */
const INTERNAL_TAG = /^\s*\[(?:MSG\d+|JOB-\d+(?:\s[^\]]*)?|[A-Z][A-Z_]*:\d+)\]/;

const stripInternalTags = (message) => {
  if (typeof message !== 'string') return message;
  let text = message;
  let match = INTERNAL_TAG.exec(text);
  while (match) {
    text = text.slice(match[0].length);
    match = INTERNAL_TAG.exec(text);
  }
  return text === message ? message : text.trim();
};

module.exports = { stripInternalTags };
