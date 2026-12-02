// Định dạng dùng chung cho trang theo dõi đơn /t/{token} (SRS V.3: dd/MM/yyyy HH:mm, tiền VND)
const pad = (n) => String(n).padStart(2, '0');

export const formatDateTime = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const formatDate = (value) => {
  if (!value) return '';
  // payment_date có thể đã là chuỗi yyyy-MM-dd
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    const [y, m, d] = String(value).split('-');
    return `${d}/${m}/${y}`;
  }
  return formatDateTime(value).slice(0, 10);
};

export const formatVnd = (value) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;

export const daysLeft = (deadline) => {
  if (!deadline) return null;
  const ms = new Date(deadline).getTime() - Date.now();
  return ms > 0 ? Math.ceil(ms / 86400000) : 0;
};
