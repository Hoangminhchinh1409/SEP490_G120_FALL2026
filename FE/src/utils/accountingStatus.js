// Trạng thái kế toán xác nhận của đơn đã giao (BE: describeAccounting trong accountingConfirmationService).

export const ACCOUNTING_STATE_META = {
  PAID: { label: 'Đã thu đủ', short: 'Đã thu đủ', color: 'green', icon: 'paid', tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  AWAITING_PAYMENT: { label: 'Đã nghiệm thu, chờ thu tiền', short: 'Chờ thu tiền', color: 'blue', icon: 'schedule', tone: 'text-blue-700 bg-blue-50 border-blue-200' },
  PARTIAL: { label: 'Đã nghiệm thu, thu một phần', short: 'Thu một phần', color: 'gold', icon: 'hourglass_bottom', tone: 'text-amber-700 bg-amber-50 border-amber-200' },
  ISSUE: { label: 'Kế toán báo sai lệch', short: 'Sai lệch', color: 'red', icon: 'report', tone: 'text-red-700 bg-red-50 border-red-200' },
  UNCONFIRMED: { label: 'Kế toán chưa xác nhận', short: 'Chưa xác nhận', color: 'default', icon: 'help', tone: 'text-slate-600 bg-slate-50 border-slate-200' }
};

export const ACCOUNTING_STATE_ORDER = ['UNCONFIRMED', 'AWAITING_PAYMENT', 'PARTIAL', 'ISSUE', 'PAID'];

export const REVIEW_RESULT_LABELS = { MATCHED: 'Đã khớp', MISMATCH: 'Sai lệch', NEED_INFO: 'Cần bổ sung' };

export const formatVnd = (v) => (v === null || v === undefined || v === '' ? '—' : `${Number(v).toLocaleString('vi-VN')} đ`);

export const formatShortVnd = (v) => {
  const n = Number(v) || 0;
  if (n >= 1e9) return `${(n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tỷ`;
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`;
  return `${n.toLocaleString('vi-VN')} đ`;
};

export const formatDay = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
};

export const formatDateTime = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
};
