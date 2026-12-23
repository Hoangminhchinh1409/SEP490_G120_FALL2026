const prisma = require('../../config/prisma');
const { parseOrderMeta } = require('../orderHelperService');
const { toNum } = require('../../utils/prismaHelper');

/**
 * Báo cáo đơn đã giao thành công — Manager xuất Excel gửi kế toán kiểm duyệt
 * (màn "Khối lượng đơn"). Mỗi đơn kèm khách hàng, người nhận, tuyến, hàng hóa,
 * chuyến / xe / tài xế, giá thỏa thuận, phụ phí đã xác nhận và người phụ trách.
 */

const VN_OFFSET_MS = 7 * 3600 * 1000;
const MAX_RANGE_DAYS = 366;

const SUCCESS_STATUSES = ['DELIVERED', 'COMPLETED', 'CLOSED'];
// Đơn bị từ chối nhận / hủy rồi mới đóng → không phải giao thành công
const FAILED_HISTORY_STATUSES = ['DELIVERED_EXCEPTION', 'CANCELLED'];
const DROP_STOP_TYPES = ['DROP-OFF', 'DROPOFF', 'DELIVERY'];
const DONE_STOP_STATUSES = ['DONE', 'COMPLETED'];
const CONFIRMED_FEE_STATUSES = ['CONFIRMED'];

const FEE_LABELS = {
  SURCHARGE: 'Phụ phí bốc xếp / cầu đường / phát sinh',
  WAITING: 'Phí chờ quá giờ miễn phí',
  STORAGE: 'Phí lưu kho',
  REDELIVERY: 'Phí giao lại',
  SEAL: 'Phí seal mới',
  COLLECTION_ON_BEHALF: 'Thu / chi hộ'
};

const upper = (v) => String(v || '').trim().toUpperCase();

const makeError = (msg) => {
  const err = new Error(msg);
  err.statusCode = 400;
  return err;
};

/** Phí thu / chi hộ không phải doanh thu (không VAT) — tách riêng cho kế toán. */
const isCollectionOnBehalf = (feeType) => {
  const raw = String(feeType || '').trim();
  if (upper(raw) === 'COLLECTION_ON_BEHALF') return true;
  const lower = raw.toLowerCase();
  return lower.includes('chi hộ') || lower.includes('thu hộ') || lower.includes('trả kho thay') || lower.includes('collection');
};

const feeLabel = (feeType) => {
  const raw = String(feeType || '').trim();
  const key = upper(raw).replace(/\s+/g, '_');
  if (FEE_LABELS[key]) return FEE_LABELS[key];
  if (isCollectionOnBehalf(raw)) return FEE_LABELS.COLLECTION_ON_BEHALF;
  if (/chờ|wait/i.test(raw)) return FEE_LABELS.WAITING;
  return raw ? `Phí ${raw.charAt(0).toLowerCase()}${raw.slice(1)}` : 'Phụ phí';
};

/** Đơn giao thành công: DELIVERED / COMPLETED, hoặc CLOSED mà không phải do từ chối nhận / hủy. */
const isSuccessfullyDelivered = (order) => {
  const status = upper(order.status);
  if (!SUCCESS_STATUSES.includes(status)) return false;
  if (order.cancellation_reason) return false;
  if (status !== 'CLOSED') return true;
  const history = (order.order_status_history || []).map((h) => upper(h.status));
  if (history.includes('DELIVERED') || history.includes('COMPLETED')) return true;
  return !history.some((s) => FAILED_HISTORY_STATUSES.includes(s));
};

/**
 * Thời điểm giao thành công, theo thứ tự tin cậy:
 * lịch sử trạng thái "Đã giao" → điểm trả hàng hoàn tất → ảnh POD → lần cập nhật cuối.
 */
const resolveDeliveredAt = (order) => {
  const latest = (dates) => {
    const valid = dates.map((d) => (d ? new Date(d) : null)).filter((d) => d && !Number.isNaN(d.getTime()));
    return valid.length ? new Date(Math.max(...valid.map((d) => d.getTime()))) : null;
  };
  const fromHistory = latest(
    (order.order_status_history || [])
      .filter((h) => ['DELIVERED', 'COMPLETED'].includes(upper(h.status)))
      .map((h) => h.changed_at)
  );
  if (fromHistory) return { at: fromHistory, source: 'HISTORY' };

  const fromStops = latest(
    (order.trip_stops || [])
      .filter((s) => DROP_STOP_TYPES.includes(upper(s.stop_type)) && DONE_STOP_STATUSES.includes(upper(s.status)))
      .map((s) => s.actual_arrival)
  );
  if (fromStops) return { at: fromStops, source: 'STOP' };

  const fromPod = latest(
    (order.delivery_evidences || []).filter((e) => upper(e.type) === 'POD').map((e) => e.captured_time)
  );
  if (fromPod) return { at: fromPod, source: 'POD' };

  return { at: order.updated_at ? new Date(order.updated_at) : null, source: 'UPDATED_AT' };
};

/** "YYYY-MM-DD" (ngày giờ VN) → mốc UTC đầu ngày. */
const parseVnDate = (value, field) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
  if (!m) throw makeError(`Ngày ${field} không đúng định dạng.`);
  const utc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  // Chặn ngày tràn (VD 2026-02-30 → 02/03)
  if (utc.getUTCMonth() !== Number(m[2]) - 1 || utc.getUTCDate() !== Number(m[3])) {
    throw makeError(`Ngày ${field} không hợp lệ.`);
  }
  return new Date(utc.getTime() - VN_OFFSET_MS);
};

/** from/to là ngày VN (bao gồm cả 2 đầu). Trả về [start, endExclusive). */
const parseRange = (from, to) => {
  if (!from && !to) return null;
  if (!from || !to) throw makeError('Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc.');
  const start = parseVnDate(from, 'bắt đầu');
  const endExclusive = new Date(parseVnDate(to, 'kết thúc').getTime() + 24 * 3600 * 1000);
  if (endExclusive <= start) throw makeError('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.');
  if ((endExclusive - start) / (24 * 3600 * 1000) > MAX_RANGE_DAYS) {
    throw makeError('Khoảng thời gian xuất báo cáo tối đa 1 năm.');
  }
  return { start, endExclusive, from, to };
};

/**
 * Số tiền của đơn theo dữ liệu hiện tại: giá thỏa thuận + phụ phí đã xác nhận (tính doanh thu),
 * thu / chi hộ tách riêng. Dùng chung cho báo cáo và bước ghi nhận file kế toán gửi lại (so số tiền trong file với số hiện tại).
 */
const orderAmounts = (o) => {
  const confirmed = (o.extra_fees || []).filter((f) => CONFIRMED_FEE_STATUSES.includes(upper(f.status || 'Confirmed')));
  const sumOf = (list) => list.reduce((s, f) => s + (toNum(f.amount) || 0), 0);
  const agreedPrice = toNum(o.agreed_price) || 0;
  const surcharge = sumOf(confirmed.filter((f) => !isCollectionOnBehalf(f.fee_type)));
  const onBehalf = sumOf(confirmed.filter((f) => isCollectionOnBehalf(f.fee_type)));
  return { agreed_price: agreedPrice, surcharge_total: surcharge, revenue_total: agreedPrice + surcharge, on_behalf_total: onBehalf };
};

const personName = (u) => (u ? u.full_name || u.username || '' : '');
const uniq = (arr) => [...new Set(arr.filter(Boolean))];

const mapOrder = (o, delivered) => {
  const meta = parseOrderMeta(o);
  const customer = o.customers || {};
  const pickup = o.locations_orders_pickup_location_idTolocations || {};
  const drop = o.locations_orders_delivery_location_idTolocations || {};
  const dispatcher = o.users_orders_responsible_dispatcher_idTousers;

  const cargos = (o.order_cargos || []).map((c) => ({
    cargo_type: c.cargo_type,
    cargo_name: c.cargo_name,
    quantity: toNum(c.quantity) || 0,
    unit: c.unit,
    actual_weight_kg: toNum(c.actual_weight_kg) || 0,
    chargeable_weight_kg: toNum(c.chargeable_weight_kg) || 0,
    declared_value: toNum(c.declared_value) || 0,
    dimensions: [c.length_cm, c.width_cm, c.height_cm].every((v) => v != null)
      ? `${toNum(c.length_cm)}×${toNum(c.width_cm)}×${toNum(c.height_cm)} cm`
      : '',
    specification: c.specification || ''
  }));

  const fees = (o.extra_fees || [])
    .filter((f) => CONFIRMED_FEE_STATUSES.includes(upper(f.status || 'Confirmed')))
    .map((f) => ({
      id: toNum(f.id),
      fee_type: f.fee_type,
      label: feeLabel(f.fee_type),
      is_collection_on_behalf: isCollectionOnBehalf(f.fee_type),
      amount: toNum(f.amount) || 0,
      reason: f.reason || '',
      source: f.source || '',
      recorded_by: personName(f.users_extra_fees_recorded_byTousers),
      confirmed_by: personName(f.users_extra_fees_confirmed_byTousers),
      confirmed_at: f.confirmed_time || f.created_at
    }));

  const trips = new Map();
  (o.trip_stops || []).forEach((s) => {
    const t = s.trips;
    if (!t || upper(t.status) === 'CANCELLED') return;
    trips.set(String(t.id), t);
  });
  const tripList = [...trips.values()];
  const trucks = uniq(tripList.flatMap((t) => (t.trip_trucks || []).map((tt) => tt.trucks?.plate_number)));
  const drivers = uniq(tripList.flatMap((t) => (t.trip_drivers || []).map((td) => personName(td.driver_profiles?.users))));

  const podReceivers = uniq((o.delivery_evidences || []).map((e) => e.receiver_name));
  const claims = (o.compensation_claims || [])
    .filter((c) => ['APPROVED', 'PAID', 'CLOSED_COMPENSATED'].includes(upper(c.status)))
    .map((c) => ({ status: upper(c.status), amount: toNum(c.approved_amount) || toNum(c.amount) || 0 }));

  const amounts = orderAmounts(o);

  return {
    id: toNum(o.id),
    order_code: o.order_code,
    hawb_number: o.hawb_number || '',
    order_type: o.order_type || '',
    source: o.source || '',
    status: upper(o.status),
    document_status: o.document_status || '',
    created_at: o.created_at,
    requested_pickup_date: o.requested_pickup_date,
    delivered_at: delivered.at,
    delivered_at_source: delivered.source,
    customer: {
      id: toNum(customer.id),
      company_name: customer.company_name || '',
      tax_code: customer.tax_code || '',
      address: customer.registered_address || '',
      contact_person: customer.contact_person || '',
      phone: customer.phone || '',
      email: customer.email || ''
    },
    contract_number: o.transport_contracts?.contract_number || '',
    receiver_name: o.receiver_name || '',
    receiver_phone: o.receiver_phone || '',
    pod_receiver_names: podReceivers,
    pickup: {
      name: pickup.name || '',
      address: meta.pickup_address || pickup.address || '',
      province: pickup.province || ''
    },
    delivery: {
      name: drop.name || '',
      address: meta.delivery_address || drop.address || '',
      province: drop.province || ''
    },
    cargos,
    total_quantity: cargos.reduce((s, c) => s + c.quantity, 0),
    total_actual_weight_kg: cargos.reduce((s, c) => s + c.actual_weight_kg, 0),
    total_chargeable_weight_kg: cargos.reduce((s, c) => s + c.chargeable_weight_kg, 0),
    total_declared_value: cargos.reduce((s, c) => s + c.declared_value, 0),
    trip_codes: tripList.map((t) => t.trip_code),
    planned_distance_km: tripList.reduce((s, t) => s + (toNum(t.planned_distance) || 0), 0),
    truck_plates: trucks,
    driver_names: drivers,
    vendor_name: o.vendors?.company_name || '',
    vendor_tracking_code: o.vendor_tracking_code || '',
    dispatcher: {
      id: toNum(o.responsible_dispatcher_id),
      name: personName(dispatcher) || 'Chưa phân công',
      phone: dispatcher?.phone || '',
      email: dispatcher?.email || ''
    },
    created_by_name: personName(o.users_orders_created_byTousers),
    agreed_price: amounts.agreed_price,
    surcharge_total: amounts.surcharge_total,
    revenue_total: amounts.revenue_total,
    on_behalf_total: amounts.on_behalf_total,
    fees,
    approved_compensation: claims.reduce((s, c) => s + c.amount, 0),
    accounting: pickAccounting(meta.accounting)
  };
};

/** Kết quả kế toán đã xác nhận qua file Excel (order meta `accounting`, xem accountingConfirmationService). */
const pickAccounting = (a) => {
  if (!a || (!a.status && !a.payment_status && !a.review_result)) return null;
  return {
    status: a.status || null,
    review_result: a.review_result || null,
    payment_status: a.payment_status || null,
    paid_amount: a.paid_amount ?? null,
    paid_date: a.paid_date || null,
    payment_ref: a.payment_ref || null,
    accountant_note: a.accountant_note || null,
    accepted_at: a.accepted_at || null,
    paid_confirmed_at: a.paid_confirmed_at || null
  };
};

const ORDER_INCLUDE = {
  customers: true,
  transport_contracts: { select: { contract_number: true } },
  vendors: { select: { company_name: true } },
  locations_orders_pickup_location_idTolocations: { select: { name: true, address: true, province: true } },
  locations_orders_delivery_location_idTolocations: { select: { name: true, address: true, province: true } },
  users_orders_responsible_dispatcher_idTousers: { select: { full_name: true, username: true, phone: true, email: true } },
  users_orders_created_byTousers: { select: { full_name: true, username: true } },
  order_cargos: true,
  order_notes: { select: { content: true }, orderBy: { id: 'asc' } },
  order_status_history: { select: { status: true, changed_at: true } },
  extra_fees: {
    include: {
      users_extra_fees_recorded_byTousers: { select: { full_name: true, username: true } },
      users_extra_fees_confirmed_byTousers: { select: { full_name: true, username: true } }
    },
    orderBy: { id: 'asc' }
  },
  delivery_evidences: { select: { type: true, captured_time: true, receiver_name: true } },
  compensation_claims: { select: { status: true, amount: true, approved_amount: true } },
  trip_stops: {
    select: {
      stop_type: true,
      status: true,
      actual_arrival: true,
      trips: {
        select: {
          id: true,
          trip_code: true,
          status: true,
          planned_distance: true,
          trip_trucks: { select: { trucks: { select: { plate_number: true } } } },
          trip_drivers: {
            select: { driver_profiles: { select: { users: { select: { full_name: true, username: true } } } } }
          }
        }
      }
    }
  }
};

/**
 * @param {object} params
 * @param {string} [params.from] - "YYYY-MM-DD" (ngày VN), cùng `to`; bỏ trống cả hai = toàn bộ
 * @param {string} [params.to]
 * @param {number} [params.dispatcherId] - chỉ đơn của 1 điều phối viên
 * @param {boolean} [params.unpaidOnly] - bỏ các đơn kế toán đã xác nhận thu đủ tiền
 */
async function getDeliveredOrdersReport({ from, to, dispatcherId, unpaidOnly = false } = {}) {
  const range = parseRange(from, to);
  const where = { status: { in: [...SUCCESS_STATUSES, 'Delivered', 'Completed', 'Closed'] } };
  if (dispatcherId) where.responsible_dispatcher_id = BigInt(dispatcherId);

  const raw = await prisma.orders.findMany({ where, include: ORDER_INCLUDE, orderBy: { id: 'asc' } });

  const inRange = raw
    .filter(isSuccessfullyDelivered)
    .map((o) => mapOrder(o, resolveDeliveredAt(o)))
    .filter((o) => {
      if (!range) return true;
      const t = o.delivered_at ? new Date(o.delivered_at).getTime() : NaN;
      return t >= range.start.getTime() && t < range.endExclusive.getTime();
    })
    .sort((a, b) => new Date(a.delivered_at) - new Date(b.delivered_at) || a.id - b.id);
  const orders = unpaidOnly ? inRange.filter((o) => o.accounting?.status !== 'PAID') : inRange;

  return {
    range: range ? { from: range.from, to: range.to } : null,
    generated_at: new Date(),
    orders,
    summary: summarizeOrders(orders),
    paid_excluded_count: inRange.length - orders.length
  };
}

function summarizeOrders(orders) {
  return {
    order_count: orders.length,
    agreed_price_total: orders.reduce((s, o) => s + o.agreed_price, 0),
    surcharge_total: orders.reduce((s, o) => s + o.surcharge_total, 0),
    revenue_total: orders.reduce((s, o) => s + o.revenue_total, 0),
    on_behalf_total: orders.reduce((s, o) => s + o.on_behalf_total, 0),
    approved_compensation_total: orders.reduce((s, o) => s + o.approved_compensation, 0)
  };
}

module.exports = {
  getDeliveredOrdersReport,
  isSuccessfullyDelivered,
  resolveDeliveredAt,
  isCollectionOnBehalf,
  feeLabel,
  parseRange,
  orderAmounts,
  summarizeOrders,
  SUCCESS_STATUSES
};
