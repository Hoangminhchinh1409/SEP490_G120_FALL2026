// Hằng số & helper hiển thị cho màn hình Khối lượng đơn (UC-20/21).

// Mỗi loại cờ một màu + icon để nhận diện nhanh mà không cần đọc chữ
export const FLAG_META = {
  DISPATCHER_INACTIVE: {
    label: 'ĐPV bị khóa',
    icon: 'person_off',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
    weight: 4
  },
  OVERDUE_DOCS: {
    label: 'Quá hạn chứng từ',
    icon: 'description',
    className: 'bg-red-50 text-red-700 border-red-200',
    weight: 3
  },
  WAITING_TOO_LONG: {
    label: 'Chờ quá lâu',
    icon: 'schedule',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    weight: 2
  },
  LATE_RISK: {
    label: 'Nguy cơ trễ',
    icon: 'local_shipping',
    className: 'bg-violet-50 text-violet-700 border-violet-200',
    weight: 2
  }
};

export const LOAD_LEVEL_META = {
  OVERLOADED: { label: 'Quá tải', bar: 'bg-red-500', chip: 'bg-red-50 text-red-700 border-red-200' },
  BUSY: { label: 'Khá bận', bar: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800 border-amber-200' },
  AVAILABLE: { label: 'Còn nhận được', bar: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
};

export const resolveDispatcherLoadLevel = (dispatcher, settings = {}) => {
  const rawLevel = String(dispatcher?.workload_level || '').toUpperCase();
  if (LOAD_LEVEL_META[rawLevel]) return rawLevel;
  const overloadAt = Number(settings?.overload_at) || 6;
  const busyAt = Number(settings?.busy_at) || 4;
  const activeOrders = Number(dispatcher?.active_orders) || 0;
  const badgeColor = String(dispatcher?.badge_color || '').toLowerCase();
  if (activeOrders >= overloadAt || badgeColor === 'danger') return 'OVERLOADED';
  if (activeOrders >= busyAt || badgeColor === 'warning') return 'BUSY';
  return 'AVAILABLE';
};

export const REASSIGN_REASON_PRESETS = [
  'ĐPV phụ trách đang quá tải',
  'Đơn chờ xử lý quá lâu',
  'Quá hạn nộp chứng từ',
  'ĐPV phụ trách nghỉ / bị khóa'
];

export const REASSIGN_REASON_MIN_LENGTH = 5;

export const isActiveDispatcher = (d) => String(d?.status || 'ACTIVE').toUpperCase() === 'ACTIVE';

// Mức nghiêm trọng của đơn: dùng để sắp xếp (đơn cần xử lý gấp lên đầu)
export const orderSeverity = (o) =>
  (o.flag_types || []).reduce((sum, t) => sum + (FLAG_META[t]?.weight || 1), 0);

// Màu cột "Đã chờ": vượt ngưỡng → vàng, vượt gấp đôi → đỏ
export const ageTone = (o) => {
  const threshold = Number(o.threshold_hours) || 0;
  const age = Number(o.age_hours) || 0;
  if (!threshold || o.is_closed) return 'text-on-surface-variant';
  if (age >= threshold * 2) return 'text-red-600 font-extrabold';
  if (age >= threshold) return 'text-amber-600 font-bold';
  return 'text-on-surface-variant';
};

/**
 * Gợi ý người nhận: ĐPV ACTIVE, khác người đang phụ trách, ít đơn đang xử lý nhất,
 * hoà thì ít đơn bị gắn cờ hơn, cuối cùng theo id (ổn định).
 */
export const rankReassignCandidates = (dispatchers, currentDispatcherId) =>
  (dispatchers || [])
    .filter((d) => isActiveDispatcher(d) && Number(d.id) !== Number(currentDispatcherId))
    .sort(
      (a, b) =>
        (a.active_orders || 0) - (b.active_orders || 0) ||
        (a.flagged_orders || 0) - (b.flagged_orders || 0) ||
        Number(a.id) - Number(b.id)
    );

export const displayOrEmpty = (value) => {
  if (value === null || value === undefined) return 'Chưa cập nhật';
  const text = String(value).trim();
  if (!text || text.toUpperCase() === 'N/A') return 'Chưa cập nhật';
  return text;
};
