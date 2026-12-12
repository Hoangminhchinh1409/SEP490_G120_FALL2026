const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const driverHelper = require('../services/driver/driverHelper');
const driverModel = require('../models/driverModel');
const cloudinaryService = require('../services/cloudinaryService');

const restorers = [];
const stub = (obj, prop, replacement) => {
  const original = obj[prop];
  obj[prop] = replacement;
  restorers.push(() => {
    obj[prop] = original;
  });
};

// Tài xế đề xuất phụ phí: giả lập hồ sơ, chuyến và chỗ lưu (service lấy getMyProfile lúc nạp module)
let createdFees;
stub(driverHelper, 'getMyProfile', async () => ({ id: 7, user: { full_name: 'Tài xế A' } }));
const { proposeExtraFee } = require('../services/driver/driverIncidentFeeService');
restorers.length = 0;

const payroll = require('../services/oversight/driverPayrollService');
const accounting = require('../services/oversight/accountingConfirmationService');

beforeEach(() => {
  createdFees = [];
  stub(driverModel, 'getTripDetail', async () => ({ id: 5, trip_code: 'TRIP-5', created_by: null, stops: [{ order_id: 9 }] }));
  stub(driverModel, 'createProposedExtraFee', async (data) => {
    createdFees.push(data);
    return { id: 1, ...data };
  });
  stub(driverModel, 'logDriverActivity', async () => ({}));
  stub(driverModel, 'createSystemNotification', async () => ({}));
  stub(cloudinaryService, 'uploadDataUriIfNeeded', async (v) => v);
});
afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

const POLICY = { ...payroll.DEFAULT_POLICY };
const vnToday = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86400000 + 7 * 3600000).toISOString().slice(0, 10);

describe('Chính sách lương tài xế: đơn giá phải là số thật', () => {
  for (const [label, value] of [['true', true], ['false', false], ['chuỗi khoảng trắng', '   '], ['mảng', [3000]]]) {
    it(`từ chối đơn giá/km = ${label}`, () => {
      assert.throws(() => payroll.validatePolicy({ ...POLICY, rate_per_km: value }), (err) => err.statusCode === 400 && /Đơn giá mỗi km/.test(err.message));
    });
  }

  it('vẫn nhận số hoặc chuỗi số', () => {
    assert.equal(payroll.validatePolicy({ ...POLICY, rate_per_km: '3500' }).rate_per_km, 3500);
    assert.equal(payroll.validatePolicy({ ...POLICY, rate_per_km: 0 }).rate_per_km, 0);
  });
});

describe('Bảng lương: km âm không tạo tiền âm', () => {
  it('km = -100 thì tiền chuyến bằng 0', () => {
    const res = payroll.computeTripPay({ planned_distance_km: 100, km: -100, role: 'PRIMARY' }, POLICY);
    assert.equal(res.pay, 0);
    assert.equal(res.share, 0);
  });
});

describe('File kế toán: kiểm tra từng dòng', () => {
  it('số tiền có phần lẻ bị báo lỗi, không bị nhân 100', () => {
    assert.ok(Number.isNaN(accounting.parseMoney('1000000.50')));
    assert.ok(Number.isNaN(accounting.parseMoney('1.000.000,50')));
    assert.ok(Number.isNaN(accounting.parseMoney(1000000.5)));
    assert.equal(accounting.parseMoney('1.500.000 đ'), 1500000);
    assert.equal(accounting.parseMoney('1,500,000'), 1500000);
    const { errors } = accounting.validateImportRow({ order_code: 'A', payment_status: 'Thu một phần', paid_amount: '1000000.50' });
    assert.ok(errors.includes('Số tiền đã thu không hợp lệ'));
  });

  it('ngày thu ở tương lai bị báo lỗi, hôm nay vẫn được', () => {
    assert.ok(accounting.validateImportRow({ order_code: 'A', paid_date: '2099-01-01' }).errors.some((e) => /tương lai/.test(e)));
    assert.ok(accounting.validateImportRow({ order_code: 'A', paid_date: vnToday(1) }).errors.some((e) => /tương lai/.test(e)));
    assert.deepEqual(accounting.validateImportRow({ order_code: 'A', paid_date: vnToday() }).errors, []);
  });

  it('tổng doanh thu không đọc được thì báo lỗi dòng', () => {
    assert.ok(accounting.validateImportRow({ order_code: 'A', file_revenue: 'abc' }).errors.includes('Tổng doanh thu trong file không hợp lệ'));
  });

  it('dòng null bị chặn, cả file vẫn xem trước được', async () => {
    stub(prisma.orders, 'findMany', async () => []);
    const res = await accounting.previewFile({ rows: [null, 'abc'] });
    assert.equal(res.summary.blocked, 2);
    assert.ok(res.lines.every((l) => l.issues.includes('Dòng dữ liệu không hợp lệ')));
  });

  it('link file kế toán phải là file đã tải lên hệ thống', async () => {
    for (const bad of ['javascript:alert(1)', 'http://res.cloudinary.com/demo/raw/upload/a.xlsx', 'https://evil.example/a.xlsx']) {
      await assert.rejects(
        () => accounting.applyFile({ rows: [{ order_code: 'A' }], file_url: bad }, { id: 2 }),
        (err) => err.statusCode === 400 && /Link file/.test(err.message)
      );
    }
  });
});

describe('Phụ phí: số tiền phải viết đúng', () => {
  const fee = (amount) => ({ fee_type: 'SURCHARGE', amount, reason: 'Bốc xếp thêm 2 tấn', photo_url: 'https://res.cloudinary.com/demo/image/upload/a.jpg' });

  for (const bad of ['12abc', '1,5', '12.5', true, '   ', '-100']) {
    it(`tài xế: từ chối "${bad}"`, async () => {
      await assert.rejects(() => proposeExtraFee(3, 5, fee(bad)), (err) => err.statusCode === 400 && /Số tiền phụ phí/.test(err.message));
      assert.equal(createdFees.length, 0);
    });
  }

  it('tài xế: "1.500.000" được hiểu là 1.500.000 đ', async () => {
    await proposeExtraFee(3, 5, fee('1.500.000'));
    assert.equal(createdFees[0].amount, 1500000);
  });
});
