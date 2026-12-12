const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const driverHelper = require('../services/driver/driverHelper');
const driverModel = require('../models/driverModel');
const cloudinaryService = require('../services/cloudinaryService');
const emailService = require('../services/emailService');

const restorers = [];
const stub = (obj, prop, replacement) => {
  const original = obj[prop];
  obj[prop] = replacement;
  restorers.push(() => {
    obj[prop] = original;
  });
};

// service lấy getMyProfile lúc nạp module nên phải giả lập trước khi require
stub(driverHelper, 'getMyProfile', async () => ({ id: 7, user: { full_name: 'Tài xế A' } }));
const { proposeExtraFee } = require('../services/driver/driverIncidentFeeService');
restorers.length = 0;
const { reviewExtraFee, recordDispatcherExtraFee } = require('../controllers/order/workflow/orderExtraFeeController');

const PHOTO = 'https://res.cloudinary.com/demo/image/upload/receipt.jpg';
let createdFees;
let feeUpdates;
let feeRow;
let sentEmails;
let notifications;

beforeEach(() => {
  createdFees = [];
  feeUpdates = [];
  feeRow = null;
  sentEmails = [];
  notifications = [];
  stub(emailService, 'sendExtraFeeNotificationEmail', async (payload) => {
    sentEmails.push(payload);
    return { success: true };
  });
  stub(prisma.notifications, 'create', async ({ data }) => {
    notifications.push(data);
    return { id: 1n };
  });
  // Chuyến 5 chỉ chở đơn 9 và 10
  stub(driverModel, 'getTripDetail', async () => ({ id: 5, trip_code: 'TRIP-5', created_by: null, stops: [{ order_id: 9 }, { order_id: 10 }, { order_id: null }] }));
  stub(driverModel, 'createProposedExtraFee', async (data) => {
    createdFees.push(data);
    return { id: 1, ...data };
  });
  stub(driverModel, 'logDriverActivity', async () => ({}));
  stub(driverModel, 'createSystemNotification', async () => ({}));
  stub(cloudinaryService, 'uploadDataUriIfNeeded', async (v) => v);
  stub(prisma.order_notes, 'findMany', async () => []);
  stub(prisma.extra_fees, 'findUnique', async () => feeRow);
  stub(prisma.extra_fees, 'update', async ({ data }) => {
    feeUpdates.push(data);
    return { ...feeRow, ...data };
  });
  stub(prisma.extra_fees, 'create', async ({ data }) => {
    createdFees.push(data);
    return { id: 2n, ...data };
  });
  stub(prisma.orders, 'findFirst', async () => ({ id: 9n, order_code: 'NEX-9', status: 'IN_TRANSIT', is_closed: false, agreed_price: 1000000n }));
  stub(prisma.orders, 'findUnique', async () => ({
    id: 9n, order_code: 'NEX-9', agreed_price: 1000000n, receiver_name: 'Người nhận', order_notes: [],
    customers: { company_name: 'Công ty A', email: 'ketoan@cty-a.vn' },
    extra_fees: [{ status: 'CONFIRMED', amount: 500000n }, { status: 'Proposed', amount: 300000n }]
  }));
  stub(prisma.trip_stops, 'findFirst', async () => ({ trip_id: 5n }));
});
afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

const fee = (over = {}) => ({ fee_type: 'SURCHARGE', amount: 500000, reason: 'Bốc xếp thêm 2 tấn', photo_url: PHOTO, ...over });
const rejects400 = async (fn, pattern) => {
  await assert.rejects(fn, (err) => {
    assert.equal(err.statusCode, 400, err.message);
    assert.match(err.message, pattern);
    return true;
  });
  assert.equal(createdFees.length, 0);
};

const call = async (handler, req) => {
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ user: { id: 3 }, ...req }, res);
  return res;
};

describe('Tài xế đề xuất phụ phí', () => {
  it('số tiền vượt trần 100 triệu bị từ chối', async () => {
    await rejects400(() => proposeExtraFee(3, 5, fee({ amount: 999999999999 })), /100\.000\.000/);
    await rejects400(() => proposeExtraFee(3, 5, fee({ amount: 100000001 })), /100\.000\.000/);
    await proposeExtraFee(3, 5, fee({ amount: 100000000 }));
    assert.equal(createdFees[0].amount, 100000000);
  });

  it('lý do không phải chữ thì báo 400, không lỗi hệ thống', async () => {
    await rejects400(() => proposeExtraFee(3, 5, fee({ reason: 12345 })), /lý do/i);
    await rejects400(() => proposeExtraFee(3, 5, fee({ reason: { text: 'x' } })), /lý do/i);
  });

  it('ảnh chứng từ phải là ảnh tải lên hệ thống', async () => {
    for (const bad of ['javascript:alert(1)', 'https://evil.example/a.jpg', 'data:text/html;base64,PGI+', 42]) {
      await rejects400(() => proposeExtraFee(3, 5, fee({ photo_url: bad })), /Ảnh chứng từ/);
    }
    await proposeExtraFee(3, 5, fee({ photo_url: 'data:image/jpeg;base64,/9j/4AAQ' }));
    assert.equal(createdFees.length, 1);
  });

  it('không gắn phụ phí vào đơn không thuộc chuyến', async () => {
    await rejects400(() => proposeExtraFee(3, 5, fee({ order_id: 77 })), /không thuộc chuyến/);
    await proposeExtraFee(3, 5, fee({ order_id: 10 }));
    assert.equal(createdFees[0].orderId, 10);
  });
});

describe('Điều phối viên ghi nhận phụ phí', () => {
  for (const amount of [1e18, 999999999999, '100.000.001']) {
    it(`số tiền ${amount} vượt trần bị từ chối`, async () => {
      const res = await call(recordDispatcherExtraFee, { params: { id: '9' }, body: { fee_type: 'SURCHARGE', amount, reason: 'Nâng hạ' } });
      assert.equal(res.statusCode, 400);
      assert.match(res.body.message, /100\.000\.000/);
      assert.equal(createdFees.length, 0);
    });
  }

  it('ảnh kèm theo (nếu có) cũng phải là ảnh tải lên hệ thống', async () => {
    const res = await call(recordDispatcherExtraFee, { params: { id: '9' }, body: { fee_type: 'SURCHARGE', amount: 300000, reason: 'Nâng hạ', photo_url: 'javascript:alert(1)' } });
    assert.equal(res.statusCode, 400);
    assert.equal(createdFees.length, 0);
  });
});

describe('Điều phối viên duyệt phụ phí tài xế đề xuất', () => {
  const review = (body) => call(reviewExtraFee, { params: { id: '11' }, body });
  const proposed = () => ({ id: 11n, order_id: 9n, trip_id: 5n, fee_type: 'SURCHARGE', amount: 500000n, reason: 'Bốc xếp', status: 'Proposed', recorded_by: 4n });

  it('từ chối phải có lý do', async () => {
    feeRow = proposed();
    for (const note of ['', '   ', undefined]) {
      const res = await review({ action: 'REJECT', note });
      assert.equal(res.statusCode, 400);
      assert.match(res.body.message, /lý do/i);
    }
    assert.equal(feeUpdates.length, 0);
    const ok = await review({ action: 'REJECT', note: 'Không có biên lai' });
    assert.equal(ok.statusCode, 200);
    assert.equal(feeUpdates[0].status, 'REJECTED');
    assert.equal(feeUpdates[0].reject_reason, 'Không có biên lai');
  });

  it('phụ phí đã từ chối không được xác nhận lại', async () => {
    feeRow = { ...proposed(), status: 'REJECTED' };
    const res = await review({ action: 'CONFIRM' });
    assert.equal(res.statusCode, 409);
    assert.equal(feeUpdates.length, 0);
  });

  it('phụ phí đã xác nhận không được từ chối', async () => {
    feeRow = { ...proposed(), status: 'Confirmed' };
    const res = await review({ action: 'REJECT', note: 'Đổi ý' });
    assert.equal(res.statusCode, 409);
    assert.equal(feeUpdates.length, 0);
  });

  it('phụ phí đang chờ duyệt thì xác nhận được, gửi email báo khách và báo tài xế', async () => {
    feeRow = proposed();
    const res = await review({ action: 'CONFIRM' });
    assert.equal(res.statusCode, 200);
    assert.equal(feeUpdates[0].status, 'CONFIRMED');
    assert.equal(res.body.email_sent, true);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].customerEmail, 'ketoan@cty-a.vn');
    assert.equal(sentEmails[0].totalExtraFees, 500000);
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].user_account_id, 4n);
    assert.match(notifications[0].message, /đã được Điều phối viên duyệt/);
  });

  it('từ chối thì không gửi email cho khách, chỉ báo tài xế kèm lý do', async () => {
    feeRow = proposed();
    const res = await review({ action: 'REJECT', note: 'Không có biên lai' });
    assert.equal(res.statusCode, 200);
    assert.equal(sentEmails.length, 0);
    assert.equal(notifications.length, 1);
    assert.match(notifications[0].message, /bị từ chối\. Lý do: Không có biên lai/);
  });

  it('gửi email lỗi vẫn duyệt được', async () => {
    feeRow = proposed();
    stub(emailService, 'sendExtraFeeNotificationEmail', async () => {
      throw new Error('SMTP down');
    });
    const res = await review({ action: 'CONFIRM' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.email_sent, false);
    assert.equal(feeUpdates[0].status, 'CONFIRMED');
  });
});
