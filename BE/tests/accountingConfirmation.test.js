const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeReviewResult,
  normalizePaymentStatus,
  parseMoney,
  validateImportRow,
  evaluateRow
} = require('../services/oversight/accountingConfirmationService');
const { orderAmounts } = require('../services/oversight/deliveredOrdersReportService');

const row = (over = {}) => validateImportRow({ order_code: 'A', file_revenue: 1000, ...over }).row;

describe('File kế toán — đọc nhãn', () => {
  it('kết quả kiểm tra và thu tiền: nhãn trong file, gõ không dấu', () => {
    assert.equal(normalizeReviewResult('Đã khớp'), 'MATCHED');
    assert.equal(normalizeReviewResult(' da  khop '), 'MATCHED');
    assert.equal(normalizeReviewResult('Cần bổ sung'), 'NEED_INFO');
    assert.equal(normalizeReviewResult(''), null);
    assert.equal(normalizeReviewResult('ok'), undefined);
    assert.equal(normalizePaymentStatus('Đã thu đủ'), 'PAID');
    assert.equal(normalizePaymentStatus('thu mot phan'), 'PARTIAL');
    assert.equal(normalizePaymentStatus('xong'), undefined);
  });
  it('số tiền', () => {
    assert.equal(parseMoney('1.500.000 đ'), 1500000);
    assert.equal(parseMoney(''), null);
    assert.ok(Number.isNaN(parseMoney(-1)));
  });
  it('báo lỗi dòng điền sai', () => {
    assert.ok(validateImportRow({}).errors.includes('Thiếu mã đơn'));
    assert.ok(validateImportRow({ order_code: 'A', paid_date: '2026-02-30' }).errors.includes('Ngày thu không hợp lệ'));
    assert.ok(validateImportRow({ order_code: 'A', payment_status: 'Thu một phần' }).errors.length === 1);
    assert.ok(validateImportRow({ order_code: 'A', paid_amount: 5 }).errors.length === 1);
  });
});

describe('File kế toán — quyết định cho từng đơn', () => {
  it('khớp → nghiệm thu, lưu số tiền lúc nghiệm thu', () => {
    const r = evaluateRow(row({ review_result: 'Đã khớp' }), {}, 1000);
    assert.equal(r.next.status, 'ACCEPTED');
    assert.equal(r.next.confirmed_revenue, 1000);
  });
  it('khớp + đã thu đủ cùng lúc → đã thu đủ, số tiền mặc định = doanh thu', () => {
    const r = evaluateRow(row({ review_result: 'Đã khớp', payment_status: 'Đã thu đủ' }), {}, 1000);
    assert.equal(r.next.status, 'PAID');
    assert.equal(r.next.paid_amount, 1000);
  });
  it('đã thu đủ nhưng chưa khớp → không ghi thu tiền', () => {
    const r = evaluateRow(row({ payment_status: 'Đã thu đủ' }), {}, 1000);
    assert.equal(r.next, null);
    assert.match(r.issues[0], /chưa xác nhận/);
  });
  it('đã nghiệm thu từ trước, lần sau ghi đã thu đủ → đã thu đủ', () => {
    const r = evaluateRow(row({ payment_status: 'Đã thu đủ', paid_amount: 1000 }), { status: 'ACCEPTED', review_result: 'MATCHED' }, 1000);
    assert.equal(r.next.status, 'PAID');
  });
  it('thu một phần: lưu số tiền, giữ trạng thái', () => {
    const r = evaluateRow(row({ payment_status: 'Thu một phần', paid_amount: 400 }), { status: 'ACCEPTED' }, 1000);
    assert.equal(r.next.status, 'ACCEPTED');
    assert.equal(r.next.paid_amount, 400);
  });
  it('sai lệch → báo điều phối viên; đơn đã nghiệm thu thì không lùi trạng thái', () => {
    const r = evaluateRow(row({ review_result: 'Sai lệch', accountant_note: 'Thiếu biên bản' }), {}, 1000);
    assert.equal(r.next.status, 'ISSUE');
    assert.equal(r.notifyDispatcher, true);
    const locked = evaluateRow(row({ review_result: 'Sai lệch' }), { status: 'ACCEPTED' }, 1000);
    assert.equal(locked.next, null);
    assert.ok(locked.warnings.length > 0);
  });
  it('số tiền trong file khác số hiện tại → chặn cả dòng', () => {
    const r = evaluateRow(row({ review_result: 'Đã khớp', file_revenue: 900 }), {}, 1000);
    assert.equal(r.next, null);
    assert.match(r.issues[0], /khác số tiền hiện tại/);
  });
  it('đơn đã thu đủ → bỏ qua; ô trống → không đổi', () => {
    assert.equal(evaluateRow(row({ review_result: 'Đã khớp' }), { status: 'PAID' }, 1000).next, null);
    assert.equal(evaluateRow(row({}), { status: 'ACCEPTED' }, 1000).next, null);
    assert.equal(evaluateRow(row({ review_result: 'Đã khớp' }), { status: 'ACCEPTED', review_result: 'MATCHED' }, 1000).next, null);
  });
});

describe('Số tiền đơn', () => {
  it('giá + phụ phí đã xác nhận, thu hộ tách riêng', () => {
    const a = orderAmounts({
      agreed_price: 1000n,
      extra_fees: [
        { fee_type: 'SURCHARGE', amount: 200n, status: 'Confirmed' },
        { fee_type: 'SURCHARGE', amount: 999n, status: 'Rejected' },
        { fee_type: 'COLLECTION_ON_BEHALF', amount: 50n, status: 'CONFIRMED' }
      ]
    });
    assert.deepEqual(a, { agreed_price: 1000, surcharge_total: 200, revenue_total: 1200, on_behalf_total: 50 });
  });
});

const { describeAccounting } = require('../services/oversight/accountingConfirmationService');

describe('File kế toán — trạng thái hiển thị', () => {
  it('chưa xác nhận / đã thu đủ / chờ thu / thu một phần / sai lệch', () => {
    assert.equal(describeAccounting(null, 1000).state, 'UNCONFIRMED');
    const paid = describeAccounting({ status: 'PAID' }, 1000);
    assert.equal(paid.state, 'PAID');
    assert.equal(paid.paid_amount, 1000);
    assert.equal(paid.outstanding, 0);
    const waiting = describeAccounting({ status: 'ACCEPTED' }, 1000);
    assert.equal(waiting.state, 'AWAITING_PAYMENT');
    assert.equal(waiting.outstanding, 1000);
    const partial = describeAccounting({ status: 'ACCEPTED', payment_status: 'PARTIAL', paid_amount: 300 }, 1000);
    assert.equal(partial.state, 'PARTIAL');
    assert.equal(partial.outstanding, 700);
    assert.equal(describeAccounting({ status: 'ISSUE' }, 1000).outstanding, 0);
  });
});
