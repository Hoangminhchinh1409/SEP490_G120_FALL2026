// Nhãn & màu trạng thái đơn hàng — dùng chung cho các màn hình (Dispatcher, Manager...).

export const normalizeOrderStatus = (status) =>
  String(status || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

export const ORDER_STATUS_COLORS = {
  DRAFT: 'default',
  CONFIRMED: 'blue',
  READY_FOR_PLANNING: 'cyan',
  PLANNED: 'cyan',
  ASSIGNED: 'orange',
  ACCEPTED: 'geekblue',
  PICKED_UP: 'gold',
  IN_TRANSIT: 'purple',
  HANDED_OVER_VENDOR: 'volcano',
  DELIVERED: 'green',
  COMPLETED: 'green',
  CUSTOMS_HOLD: 'volcano',
  DELIVERY_WAITING: 'gold',
  STORED_IN_WAREHOUSE: 'gold',
  DELIVERED_EXCEPTION: 'error',
  CANCELLED: 'red',
  CLOSED: 'default'
};

export const ORDER_STATUS_LABELS = {
  DRAFT: 'Đơn nháp',
  CONFIRMED: 'Đã xác nhận',
  READY_FOR_PLANNING: 'Sẵn sàng xếp xe',
  PLANNED: 'Đã lập kế hoạch',
  ASSIGNED: 'Đợi tài xế xác nhận',
  ACCEPTED: 'Đang vận chuyển',
  PICKED_UP: 'Đã lấy hàng',
  IN_TRANSIT: 'Đang vận chuyển',
  HANDED_OVER_VENDOR: 'Đã giao nhà xe ngoài',
  DELIVERED: 'Đã giao hàng',
  COMPLETED: 'Hoàn tất',
  CUSTOMS_HOLD: 'Chờ thông quan tại điểm lấy',
  DELIVERY_WAITING: 'Chờ giao tại kho khách',
  STORED_IN_WAREHOUSE: 'Đang lưu kho ALS',
  DELIVERED_EXCEPTION: 'Từ chối nhận hàng',
  CANCELLED: 'Đã hủy',
  CLOSED: 'Đã đóng'
};

export const DOCUMENT_STATUS_LABELS = {
  PENDING: 'Chờ chứng từ',
  PENDING_DOCUMENTS: 'Chờ chứng từ',
  SUBMITTED: 'Đã nộp, chờ duyệt',
  UNDER_REVIEW: 'Đang duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Bị từ chối'
};

const humanize = (raw) => {
  const cleaned = String(raw || '').trim().replace(/_/g, ' ').replace(/\s+/g, ' ').toLowerCase();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : '';
};

export const getOrderStatusLabel = (status) =>
  ORDER_STATUS_LABELS[normalizeOrderStatus(status)] || humanize(status) || 'Đang xử lý';

export const getOrderStatusColor = (status) =>
  ORDER_STATUS_COLORS[normalizeOrderStatus(status)] || 'default';

export const getDocumentStatusLabel = (status) =>
  DOCUMENT_STATUS_LABELS[normalizeOrderStatus(status)] || humanize(status) || 'Chờ chứng từ';
