const prisma = require('../../config/prisma');
const { toNum, formatDateOnly } = require('../../utils/prismaHelper');
const { parseOrderMeta, saveOrderMeta } = require('../orderHelperService');
const reportService = require('./deliveredOrdersReportService');
const { parseVndAmount } = require('../../utils/moneyParser');

/**
 * Xác nhận của kế toán qua file Excel (không có bảng / kỳ riêng).
 *
 * Manager xuất Excel đơn đã giao → kế toán điền "Kết quả kiểm tra" + tình trạng thu tiền → gửi lại →
 * Manager tải file lên: hệ thống đọc từng dòng theo mã đơn, xem trước rồi ghi vào dữ liệu phụ của đơn
 * (order meta, khoá `accounting`):
 *   - status ACCEPTED: đã nghiệm thu — kế toán "Đã khớp" và số tiền trong file đúng số hiện tại. Khoá phụ phí.
 *   - status PAID:     đã thu đủ — kế toán "Đã thu đủ" (đơn phải khớp trước hoặc cùng lúc).
 *   - status ISSUE:    sai lệch / cần bổ sung — báo điều phối viên phụ trách.
 * Thu một phần / chưa thu: chỉ lưu số tiền, ngày, mã giao dịch ngân hàng; trạng thái giữ nguyên.
 * Ô trống trong file = giữ nguyên dữ liệu đang có.
 */

const STATUS = { ACCEPTED: 'ACCEPTED', PAID: 'PAID', ISSUE: 'ISSUE' };
const LOCKED_STATUSES = [STATUS.ACCEPTED, STATUS.PAID];
const REVIEW_RESULTS = ['MATCHED', 'MISMATCH', 'NEED_INFO'];
const PAYMENT_STATUSES = ['UNPAID', 'PARTIAL', 'PAID'];
const MAX_ROWS = 3000;
const MAX_NOTE_LENGTH = 500;
const MAX_REF_LENGTH = 100;

const REVIEW_LABELS = { MATCHED: 'Đã khớp', MISMATCH: 'Sai lệch', NEED_INFO: 'Cần bổ sung' };
const PAYMENT_LABELS = { PAID: 'Đã thu đủ', PARTIAL: 'Thu một phần', UNPAID: 'Chưa thu' };

const makeError = (msg, statusCode = 400) => {
  const err = new Error(msg);
  err.statusCode = statusCode;
  return err;
};

const upper = (v) => String(v || '').trim().toUpperCase();
const foldText = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const REVIEW_ALIASES = { 'da khop': 'MATCHED', khop: 'MATCHED', 'sai lech': 'MISMATCH', 'can bo sung': 'NEED_INFO' };
const PAYMENT_ALIASES = {
  'da thu du': 'PAID',
  'da thu': 'PAID',
  'thu du': 'PAID',
  'da thanh toan': 'PAID',
  'thu mot phan': 'PARTIAL',
  'mot phan': 'PARTIAL',
  'chua thu': 'UNPAID',
  'chua thanh toan': 'UNPAID'
};

/** Mã kết quả; null nếu bỏ trống; undefined nếu không hiểu. */
const normalizeReviewResult = (value) => {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  if (REVIEW_RESULTS.includes(upper(value))) return upper(value);
  return REVIEW_ALIASES[foldText(value)];
};

const normalizePaymentStatus = (value) => {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  if (PAYMENT_STATUSES.includes(upper(value))) return upper(value);
  return PAYMENT_ALIASES[foldText(value)];
};

/** Số tiền: số nguyên hoặc chuỗi "1.500.000 đ". null nếu trống, NaN nếu sai (kể cả có phần lẻ). */
const parseMoney = parseVndAmount;

const todayGmt7 = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

// Bản gốc file kế toán phải là file đã tải lên kho tệp của hệ thống
const isStoredFileUrl = (value) => {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && url.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
};

/** "YYYY-MM-DD" hợp lệ → chính chuỗi đó; null nếu trống; false nếu sai. */
const parseDay = (value) => {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value).trim());
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return false;
  return m[0];
};

/** Chuẩn hoá 1 dòng file. @returns {{ row, errors: string[] }} */
const validateImportRow = (raw = {}) => {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('Dòng dữ liệu không hợp lệ');
    raw = {};
  }
  const orderCode = String(raw.order_code ?? '').trim();
  if (!orderCode) errors.push('Thiếu mã đơn');

  const review = normalizeReviewResult(raw.review_result);
  if (review === undefined) errors.push(`Kết quả kiểm tra "${raw.review_result}" không hợp lệ`);
  const payment = normalizePaymentStatus(raw.payment_status);
  if (payment === undefined) errors.push(`Tình trạng thu tiền "${raw.payment_status}" không hợp lệ`);
  const paidAmount = parseMoney(raw.paid_amount);
  if (Number.isNaN(paidAmount)) errors.push('Số tiền đã thu không hợp lệ');
  const paidDate = parseDay(raw.paid_date);
  if (paidDate === false) errors.push('Ngày thu không hợp lệ');
  else if (paidDate && paidDate > todayGmt7()) errors.push('Ngày thu không được ở tương lai');
  const fileRevenue = parseMoney(raw.file_revenue);
  if (Number.isNaN(fileRevenue)) errors.push('Tổng doanh thu trong file không hợp lệ');

  if (payment === 'PARTIAL' && !(paidAmount > 0)) errors.push('Thu một phần cần ghi số tiền đã thu');
  if (payment === null && paidAmount > 0) errors.push('Có số tiền đã thu nhưng chưa chọn tình trạng thu tiền');

  const ref = String(raw.payment_ref ?? '').trim();
  if (ref.length > MAX_REF_LENGTH) errors.push(`Mã giao dịch ngân hàng tối đa ${MAX_REF_LENGTH} ký tự`);
  const note = String(raw.accountant_note ?? '').trim().slice(0, MAX_NOTE_LENGTH);

  return {
    errors,
    row: {
      order_code: orderCode,
      review_result: review ?? null,
      payment_status: payment ?? null,
      paid_amount: Number.isNaN(paidAmount) ? null : paidAmount,
      paid_date: paidDate || null,
      payment_ref: ref || null,
      accountant_note: note || null,
      file_revenue: Number.isNaN(fileRevenue) ? null : fileRevenue
    }
  };
};

const fmtMoney = (n) => `${Number(n || 0).toLocaleString('vi-VN')} đ`;

/**
 * Quyết định cho 1 đơn (thuần, để test).
 * @param {object} row       - dòng đã chuẩn hoá
 * @param {object} current   - meta.accounting hiện có ({} nếu chưa)
 * @param {number} revenue   - tổng doanh thu hiện tại của đơn (giá + phụ phí đã xác nhận)
 * @returns {{ next: object|null, changes: string[], issues: string[], warnings: string[], notifyDispatcher: boolean }}
 */
const evaluateRow = (row, current = {}, revenue = 0) => {
  const changes = [];
  const issues = [];
  const warnings = [];
  const status = current.status || null;

  if (status === STATUS.PAID) {
    return { next: null, changes, issues, warnings: ['Đơn đã được xác nhận thu đủ tiền trước đó, bỏ qua'], notifyDispatcher: false };
  }

  const amountDiffers = row.file_revenue !== null && row.file_revenue !== revenue;
  if (amountDiffers) {
    issues.push(`Số tiền trong file (${fmtMoney(row.file_revenue)}) khác số tiền hiện tại (${fmtMoney(revenue)}) — cần xuất file mới gửi kế toán`);
    return { next: null, changes, issues, warnings, notifyDispatcher: false };
  }
  if (row.file_revenue === null && (row.review_result === 'MATCHED' || row.payment_status === 'PAID')) {
    warnings.push('Không đọc được tổng doanh thu trong file, không đối chiếu được số tiền');
  }

  const next = { ...current };
  let nextStatus = status;
  let notifyDispatcher = false;

  // Kết quả kiểm tra
  if (row.review_result) {
    if (LOCKED_STATUSES.includes(status)) {
      if (row.review_result !== 'MATCHED') warnings.push('Đơn đã nghiệm thu, không đổi theo kết quả kiểm tra mới');
    } else if (row.review_result === 'MATCHED') {
      nextStatus = STATUS.ACCEPTED;
      next.confirmed_revenue = revenue;
      changes.push('Nghiệm thu');
    } else if (row.review_result !== current.review_result || status !== STATUS.ISSUE) {
      nextStatus = STATUS.ISSUE;
      notifyDispatcher = true;
      changes.push(`${REVIEW_LABELS[row.review_result]} — báo điều phối viên`);
    }
    if (!LOCKED_STATUSES.includes(status)) next.review_result = row.review_result;
  }

  // Tình trạng thu tiền
  if (row.payment_status) {
    const acceptedNow = LOCKED_STATUSES.includes(nextStatus);
    if (row.payment_status === 'PAID' && !acceptedNow) {
      issues.push('Kế toán ghi đã thu đủ nhưng chưa xác nhận số liệu khớp');
    } else {
      const amount = row.payment_status === 'PAID' ? row.paid_amount ?? revenue : row.payment_status === 'UNPAID' ? null : row.paid_amount;
      const changed =
        row.payment_status !== current.payment_status ||
        amount !== (current.paid_amount ?? null) ||
        (row.paid_date && row.paid_date !== current.paid_date) ||
        (row.payment_ref && row.payment_ref !== current.payment_ref);
      if (changed) {
        next.payment_status = row.payment_status;
        next.paid_amount = amount;
        if (row.paid_date) next.paid_date = row.paid_date;
        if (row.payment_ref) next.payment_ref = row.payment_ref;
        if (row.payment_status === 'UNPAID') {
          next.paid_date = null;
          next.payment_ref = null;
        }
        if (row.payment_status === 'PAID') {
          nextStatus = STATUS.PAID;
          changes.push(`Đã thu đủ ${fmtMoney(amount)}`);
          if (amount < revenue) warnings.push(`Ghi "Đã thu đủ" nhưng số tiền nhỏ hơn doanh thu ${fmtMoney(revenue)}`);
        } else {
          changes.push(row.payment_status === 'PARTIAL' ? `Thu một phần ${fmtMoney(amount)}` : 'Chưa thu');
        }
      }
    }
  }

  if (row.accountant_note && row.accountant_note !== current.accountant_note) {
    next.accountant_note = row.accountant_note;
    if (changes.length === 0) changes.push('Cập nhật ghi chú kế toán');
  }

  if (changes.length === 0) return { next: null, changes, issues, warnings, notifyDispatcher: false };
  next.status = nextStatus;
  return { next, changes, issues, warnings, notifyDispatcher };
};

const ORDER_SELECT = {
  id: true,
  order_code: true,
  status: true,
  cancellation_reason: true,
  agreed_price: true,
  responsible_dispatcher_id: true,
  customers: { select: { company_name: true } },
  extra_fees: { select: { fee_type: true, amount: true, status: true } },
  order_status_history: { select: { status: true } },
  order_notes: { select: { id: true, content: true }, orderBy: { id: 'asc' } }
};

/** Đánh giá toàn bộ file (dùng cho cả xem trước và ghi nhận). */
async function evaluateFile(rawRows) {
  if (!Array.isArray(rawRows) || rawRows.length === 0) throw makeError('File không có dòng đơn hàng nào.');
  if (rawRows.length > MAX_ROWS) throw makeError(`File có quá nhiều dòng (tối đa ${MAX_ROWS}).`);

  const validated = rawRows.map((raw) => ({ raw, ...validateImportRow(raw) }));
  const codes = [...new Set(validated.map((v) => v.row.order_code).filter(Boolean))];
  const orders = await prisma.orders.findMany({ where: { order_code: { in: codes } }, select: ORDER_SELECT });
  const byCode = new Map(orders.map((o) => [upper(o.order_code), o]));

  const seen = new Set();
  const lines = validated.map(({ raw, row, errors }) => {
    const base = { row_number: raw?.row_number ?? null, order_code: row.order_code, ...row };
    const code = upper(row.order_code);
    if (errors.length) return { ...base, applicable: false, issues: errors, warnings: [], changes: [] };
    if (seen.has(code)) return { ...base, applicable: false, issues: ['Mã đơn lặp lại trong file'], warnings: [], changes: [] };
    seen.add(code);
    const order = byCode.get(code);
    if (!order) return { ...base, unknown: true, applicable: false, issues: ['Không tìm thấy đơn trên hệ thống'], warnings: [], changes: [] };

    const info = {
      ...base,
      order_id: toNum(order.id),
      customer_name: order.customers?.company_name || ''
    };
    if (!reportService.isSuccessfullyDelivered(order)) {
      return { ...info, applicable: false, issues: ['Đơn chưa giao thành công'], warnings: [], changes: [] };
    }
    const current = parseOrderMeta(order).accounting || {};
    const revenue = reportService.orderAmounts(order).revenue_total;
    const result = evaluateRow(row, current, revenue);
    return {
      ...info,
      current_revenue: revenue,
      current_status: current.status || null,
      next_status: result.next ? result.next.status || null : current.status || null,
      changes: result.changes,
      issues: result.issues,
      warnings: result.warnings,
      applicable: Boolean(result.next),
      _order: order,
      _next: result.next,
      _notify: result.notifyDispatcher
    };
  });

  const strip = ({ _order, _next, _notify, ...rest }) => rest;
  const summary = {
    total_rows: lines.length,
    applicable: lines.filter((l) => l.applicable).length,
    accept: lines.filter((l) => l.applicable && l.next_status === STATUS.ACCEPTED && l.current_status !== STATUS.ACCEPTED).length,
    paid: lines.filter((l) => l.applicable && l.next_status === STATUS.PAID).length,
    issue: lines.filter((l) => l.applicable && l.next_status === STATUS.ISSUE).length,
    blocked: lines.filter((l) => !l.applicable && l.issues.length > 0).length,
    unchanged: lines.filter((l) => !l.applicable && l.issues.length === 0).length,
    unknown: lines.filter((l) => l.unknown).length
  };
  return { lines, summary, strip };
}

async function previewFile({ rows } = {}) {
  const { lines, summary, strip } = await evaluateFile(rows);
  return { summary, lines: lines.map(strip) };
}

/**
 * Ghi nhận các dòng hợp lệ. `order_codes` (tuỳ chọn): chỉ ghi các mã Manager đã chọn ở bước xem trước.
 */
async function applyFile({ rows, order_codes: orderCodes, file_name: fileName, file_url: fileUrl } = {}, actor = {}) {
  const actorId = Number(actor.id);
  if (!Number.isInteger(actorId) || actorId <= 0) throw makeError('Không xác định được người thao tác.', 401);
  if (fileUrl && !isStoredFileUrl(fileUrl)) throw makeError('Link file kế toán không hợp lệ. Vui lòng tải lại file lên hệ thống.');
  const { lines } = await evaluateFile(rows);
  const chosen = Array.isArray(orderCodes) ? new Set(orderCodes.map(upper)) : null;
  const targets = lines.filter((l) => l.applicable && (!chosen || chosen.has(upper(l.order_code))));
  if (targets.length === 0) throw makeError('Không có đơn nào để cập nhật.');

  const actorUser = await prisma.users.findUnique({ where: { id: BigInt(actorId) }, select: { full_name: true, username: true } });
  const actorName = actorUser?.full_name || actorUser?.username || '';
  const now = new Date();
  const nowIso = now.toISOString();
  const source = {
    source_file_name: String(fileName || '').slice(0, 255) || null,
    source_file_url: String(fileUrl || '').slice(0, 500) || null
  };

  const result = { updated: 0, accepted: 0, paid: 0, issues: 0, failed: [] };
  for (const line of targets) {
    const order = line._order;
    const prev = parseOrderMeta(order).accounting || {};
    const next = { ...line._next, ...source, updated_at: nowIso, updated_by_name: actorName };
    if (next.status === STATUS.ACCEPTED && prev.status !== STATUS.ACCEPTED) {
      next.accepted_at = nowIso;
      next.accepted_by_name = actorName;
    }
    if (next.status === STATUS.PAID) {
      if (!prev.accepted_at) {
        next.accepted_at = nowIso;
        next.accepted_by_name = actorName;
      }
      next.paid_confirmed_at = nowIso;
      next.paid_confirmed_by_name = actorName;
    }
    try {
      await prisma.$transaction(async (tx) => {
        await saveOrderMeta(order.id, { accounting: next }, BigInt(actorId), tx);
        await tx.order_notes.create({
          data: {
            order_id: order.id,
            created_by: BigInt(actorId),
            content: `[Kế toán xác nhận] ${line.changes.join('; ')}${line.accountant_note ? ` — Ghi chú: ${line.accountant_note}` : ''}`.slice(0, 500),
            created_at: now
          }
        });
        if (line._notify && order.responsible_dispatcher_id) {
          await tx.notifications.create({
            data: {
              user_account_id: order.responsible_dispatcher_id,
              target_type: 'ORDER',
              target_id: order.id,
              message: `Kế toán báo đơn ${order.order_code}: ${REVIEW_LABELS[line.review_result] || 'cần kiểm tra'}${line.accountant_note ? ` — ${line.accountant_note}` : ''}`.slice(0, 1000),
              created_time: now
            }
          });
        }
      }, { timeout: 20000 });
      result.updated += 1;
      if (next.status === STATUS.ACCEPTED && prev.status !== STATUS.ACCEPTED) result.accepted += 1;
      if (next.status === STATUS.PAID) result.paid += 1;
      if (next.status === STATUS.ISSUE) result.issues += 1;
    } catch (error) {
      console.error('[accountingConfirmation] apply failed', order.order_code, error.message);
      result.failed.push(order.order_code);
    }
  }
  return result;
}

/** Ném lỗi 409 nếu đơn đã được kế toán nghiệm thu (không cho thêm / duyệt phụ phí). */
async function assertOrderFeesEditable(orderId) {
  if (orderId === null || orderId === undefined) return;
  const notes = await prisma.order_notes.findMany({
    where: { order_id: BigInt(orderId) },
    select: { id: true, content: true },
    orderBy: { id: 'asc' }
  });
  const acc = parseOrderMeta({ order_notes: notes }).accounting;
  if (acc && LOCKED_STATUSES.includes(acc.status)) {
    const when = formatDateOnly(acc.accepted_at);
    throw makeError(
      `Đơn đã được kế toán nghiệm thu${when ? ` ngày ${when.split('-').reverse().join('/')}` : ''}, không thể thay đổi phụ phí.`,
      409
    );
  }
}

// ---------------------------------------------------------------------------
// Hiển thị: trạng thái kế toán của đơn đã giao
// ---------------------------------------------------------------------------
/**
 * Trạng thái hiển thị (thuần, để test):
 *   PAID — đã thu đủ · AWAITING_PAYMENT — đã nghiệm thu, chưa thu · PARTIAL — đã nghiệm thu, thu một phần
 *   ISSUE — kế toán báo sai lệch · UNCONFIRMED — kế toán chưa xác nhận
 * outstanding = số còn phải thu (chỉ tính đơn đã nghiệm thu chưa thu đủ).
 */
const describeAccounting = (acc, revenue = 0) => {
  const a = acc || {};
  let state = 'UNCONFIRMED';
  if (a.status === STATUS.PAID) state = 'PAID';
  else if (a.status === STATUS.ACCEPTED) state = a.payment_status === 'PARTIAL' ? 'PARTIAL' : 'AWAITING_PAYMENT';
  else if (a.status === STATUS.ISSUE) state = 'ISSUE';
  const paid = a.paid_amount ?? (state === 'PAID' ? revenue : null);
  const outstanding = ['AWAITING_PAYMENT', 'PARTIAL'].includes(state) ? Math.max(0, revenue - (Number(paid) || 0)) : 0;
  return {
    state,
    revenue,
    paid_amount: paid,
    outstanding,
    review_result: a.review_result || null,
    payment_status: a.payment_status || null,
    paid_date: a.paid_date || null,
    payment_ref: a.payment_ref || null,
    accountant_note: a.accountant_note || null,
    accepted_at: a.accepted_at || null,
    accepted_by_name: a.accepted_by_name || null,
    paid_confirmed_at: a.paid_confirmed_at || null,
    paid_confirmed_by_name: a.paid_confirmed_by_name || null,
    updated_at: a.updated_at || null,
    updated_by_name: a.updated_by_name || null,
    source_file_name: a.source_file_name || null,
    source_file_url: a.source_file_url || null
  };
};

const META_PREFIXES = ['[META_JSON]:', '[META_CHUNK_'];

/**
 * Trạng thái kế toán của mọi đơn giao thành công (không giới hạn thời gian) — cho màn Khối lượng đơn.
 * @returns {{ byId: Map<string, object>, summary: object }}
 */
async function getAccountingOverview() {
  const statuses = [...reportService.SUCCESS_STATUSES, 'Delivered', 'Completed', 'Closed'];
  const orders = await prisma.orders.findMany({
    where: { status: { in: statuses } },
    select: {
      id: true,
      status: true,
      cancellation_reason: true,
      agreed_price: true,
      extra_fees: { select: { fee_type: true, amount: true, status: true } },
      order_status_history: { select: { status: true } }
    }
  });
  const delivered = orders.filter(reportService.isSuccessfullyDelivered);
  const notes = delivered.length
    ? await prisma.order_notes.findMany({
        where: {
          order_id: { in: delivered.map((o) => o.id) },
          OR: META_PREFIXES.map((p) => ({ content: { startsWith: p } }))
        },
        select: { id: true, order_id: true, content: true },
        orderBy: { id: 'asc' }
      })
    : [];
  const notesByOrder = new Map();
  notes.forEach((n) => {
    const key = String(n.order_id);
    if (!notesByOrder.has(key)) notesByOrder.set(key, []);
    notesByOrder.get(key).push(n);
  });

  const byId = new Map();
  const summary = { paid_count: 0, awaiting_count: 0, partial_count: 0, issue_count: 0, unconfirmed_count: 0, outstanding_total: 0, paid_total: 0 };
  delivered.forEach((o) => {
    const meta = parseOrderMeta({ order_notes: notesByOrder.get(String(o.id)) || [] });
    const info = describeAccounting(meta.accounting, reportService.orderAmounts(o).revenue_total);
    byId.set(String(o.id), info);
    if (info.state === 'PAID') summary.paid_count += 1;
    if (info.state === 'AWAITING_PAYMENT') summary.awaiting_count += 1;
    if (info.state === 'PARTIAL') summary.partial_count += 1;
    if (info.state === 'ISSUE') summary.issue_count += 1;
    if (info.state === 'UNCONFIRMED') summary.unconfirmed_count += 1;
    summary.outstanding_total += info.outstanding;
    if (['PAID', 'PARTIAL', 'AWAITING_PAYMENT'].includes(info.state)) summary.paid_total += Number(info.paid_amount) || 0;
  });
  return { byId, summary };
}

module.exports = {
  STATUS,
  previewFile,
  applyFile,
  assertOrderFeesEditable,
  describeAccounting,
  getAccountingOverview,
  // thuần — để test
  normalizeReviewResult,
  normalizePaymentStatus,
  parseMoney,
  validateImportRow,
  evaluateRow,
  REVIEW_LABELS,
  PAYMENT_LABELS
};
