const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const orderHelperService = require('../services/orderHelperService');
const driverHelper = require('../services/driver/driverHelper');
const driverModel = require('../models/driverModel');

const restorers = [];
const stub = (obj, prop, replacement) => {
  const original = obj[prop];
  obj[prop] = replacement;
  restorers.push(() => {
    obj[prop] = original;
  });
};

// Service tài xế lấy getMyProfile lúc nạp module
stub(driverHelper, 'getMyProfile', async () => ({ id: 7, user: { full_name: 'Tài xế A' } }));
// Controller lấy saveOrderMeta lúc nạp module → giả lập trước khi require
stub(orderHelperService, 'saveOrderMeta', async () => ({}));
const { reportCustomsHold } = require('../services/driver/driverIncidentFeeService');
restorers.length = 0;
const { putOrderOnCustomsHold, resumeOrderFromHoldOrWarehouse } = require('../controllers/order/orderExtraFeeWarehouseController');

let order;
let orderWrites;
let feeRows;
let locations;
let trip;

beforeEach(() => {
  orderWrites = [];
  feeRows = [];
  locations = { 5: { id: 5n, name: 'Kho ALS Nội Bài' } };
  order = { id: 9n, order_code: 'NEX-9', status: 'ACCEPTED', is_closed: false, pickup_location_id: 1n, customer_id: null, customers: null, order_notes: [], extra_fees: [] };
  trip = { id: 5, trip_code: 'TRIP-5', created_by: null, stops: [
    { id: 51, order_id: 9, stop_type: 'Pickup', sequence: 1, status: 'Pending' },
    { id: 52, order_id: 9, stop_type: 'Drop-off', sequence: 2, status: 'Pending' }
  ] };
  const ordersApi = {
    findFirst: async () => order,
    findUnique: async () => order,
    update: async ({ data }) => {
      orderWrites.push(data);
      Object.assign(order, data);
      return order;
    },
    // Cập nhật có điều kiện trạng thái: chỉ ghi khi trạng thái trong where còn khớp
    updateMany: async ({ where, data }) => {
      const allowed = where.status?.in || (typeof where.status === 'string' ? [where.status] : null);
      const blocked = where.status?.notIn || [];
      if ((allowed && !allowed.includes(order.status)) || blocked.includes(order.status)) return { count: 0 };
      orderWrites.push(data);
      Object.assign(order, data);
      return { count: 1 };
    }
  };
  const tx = {
    orders: ordersApi,
    extra_fees: { create: async ({ data }) => { feeRows.push(data); return data; } },
    order_notes: { create: async () => ({}) },
    trips: { updateMany: async () => ({ count: 0 }) },
    trip_trucks: { findMany: async () => [], updateMany: async () => ({}) },
    trip_drivers: { updateMany: async () => ({}) },
    trip_stops: { count: async () => 0 },
    trucks: { updateMany: async () => ({}) }
  };
  for (const [model, api] of Object.entries(tx)) {
    for (const [fn, impl] of Object.entries(api)) stub(prisma[model], fn, impl);
  }
  stub(prisma, '$transaction', async (cb) => cb(prisma));
  stub(prisma.trip_stops, 'findMany', async () => [{ trip_id: 5n }]);
  stub(prisma.trip_drivers, 'findMany', async () => []);
  stub(prisma.locations, 'findUnique', async ({ where }) => locations[Number(where.id)] || null);
  stub(prisma.locations, 'findFirst', async () => null);
  stub(prisma.locations, 'create', async ({ data }) => ({ id: 99n, ...data }));
  stub(orderHelperService, 'recordOrderStatusHistory', async () => ({}));
  stub(driverModel, 'getTripDetail', async () => trip);
  stub(driverModel, 'createSystemNotification', async () => ({}));
  stub(driverModel, 'logDriverActivity', async () => ({}));
  stub(prisma.order_notes, 'create', async () => ({}));
  stub(prisma.users, 'findMany', async () => []);
});
afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

const call = async (handler, body) => {
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ params: { id: '9' }, body, user: { id: 3 } }, res);
  return res;
};
const hold = (body = {}) => call(putOrderOnCustomsHold, { reason: 'Thiếu tờ khai hải quan', ...body });
const resume = (body = {}) => call(resumeOrderFromHoldOrWarehouse, { mode: 'REDELIVERY', ...body });

describe('Điều phối chuyển đơn sang tắc thông quan / lưu kho', () => {
  for (const [status, isClosed] of [['CANCELLED', true], ['CLOSED', true], ['DELIVERED', true], ['DRAFT', false], ['Draft', false], ['QUOTED', false]]) {
    it(`từ chối đơn ${status}, giữ nguyên trạng thái`, async () => {
      Object.assign(order, { status, is_closed: isClosed });
      const res = await hold();
      assert.equal(res.statusCode, 400, JSON.stringify(res.body));
      assert.equal(order.status, status);
      assert.equal(orderWrites.length, 0);
    });
  }

  it('bắt buộc nhập lý do', async () => {
    for (const reason of ['', '   ', undefined, 123]) {
      const res = await call(putOrderOnCustomsHold, { reason });
      assert.equal(res.statusCode, 400);
      assert.match(res.body.message, /lý do/i);
    }
    assert.equal(orderWrites.length, 0);
  });

  it('phí chờ / phí lưu kho âm hoặc là chữ thì báo lỗi', async () => {
    for (const body of [{ waiting_fee: -500000 }, { storage_fee: 'abc' }, { waiting_fee: 200000000 }]) {
      const res = await hold(body);
      assert.equal(res.statusCode, 400, JSON.stringify(body));
    }
    assert.equal(orderWrites.length, 0);
    assert.equal(feeRows.length, 0);
  });

  it('đơn đang vận hành thì chuyển được, ghi đúng phí', async () => {
    const res = await hold({ waiting_fee: '500.000', storage_fee: 0 });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(order.status, 'CUSTOMS_HOLD');
    assert.equal(feeRows.length, 1);
    assert.equal(feeRows[0].amount, 500000n);
  });
});

describe('Điều phối tiếp tục đơn / giao lại', () => {
  for (const [status, isClosed] of [['CANCELLED', true], ['CLOSED', true], ['IN_TRANSIT', false], ['ACCEPTED', false]]) {
    it(`từ chối đơn ${status}`, async () => {
      Object.assign(order, { status, is_closed: isClosed });
      const res = await resume();
      assert.equal(res.statusCode, 400, JSON.stringify(res.body));
      assert.equal(order.status, status);
      assert.equal(order.is_closed, isClosed);
    });
  }

  it('chế độ không hợp lệ bị từ chối', async () => {
    order.status = 'CUSTOMS_HOLD';
    const res = await resume({ mode: 'XYZ' });
    assert.equal(res.statusCode, 400);
    assert.equal(order.status, 'CUSTOMS_HOLD');
  });

  it('phí giao lại âm bị từ chối', async () => {
    order.status = 'STORED_IN_WAREHOUSE';
    const res = await resume({ redelivery_fee: -1 });
    assert.equal(res.statusCode, 400);
    assert.equal(order.status, 'STORED_IN_WAREHOUSE');
  });

  it('kho không tồn tại thì báo 404', async () => {
    order.status = 'STORED_IN_WAREHOUSE';
    const res = await resume({ warehouse_location_id: 999999 });
    assert.equal(res.statusCode, 404);
    assert.equal(order.status, 'STORED_IN_WAREHOUSE');
  });

  it('ngày hẹn giao lại phải là ngày có thật', async () => {
    order.status = 'STORED_IN_WAREHOUSE';
    for (const d of ['abc', '31/02/2026 10:00', '2026-13-01']) {
      const res = await resume({ scheduled_redelivery_date: d });
      assert.equal(res.statusCode, 400, d);
    }
    const ok = await resume({ scheduled_redelivery_date: '20/12/2026 09:30', warehouse_location_id: 5 });
    assert.equal(ok.statusCode, 200, JSON.stringify(ok.body));
    assert.equal(order.pickup_location_id, 5n);
  });

  it('bấm "Tiếp tục" 2 lần chỉ ghi 1 khoản phí', async () => {
    order.status = 'STORED_IN_WAREHOUSE';
    const first = await resume({ redelivery_fee: 100000 });
    const second = await resume({ redelivery_fee: 100000 });
    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 400);
    assert.equal(feeRows.length, 1);
  });

  it('đơn tắc thông quan thì thông quan xong được', async () => {
    order.status = 'CUSTOMS_HOLD';
    const res = await resume({ mode: 'CUSTOMS_CLEARED' });
    assert.equal(res.statusCode, 200);
    assert.equal(order.status, 'ACCEPTED');
  });

  it('hàng bị từ chối nhận đã chở về kho thì vẫn giao lại được', async () => {
    Object.assign(order, { status: 'DELIVERED_EXCEPTION', is_closed: true });
    const res = await resume({ mode: 'REDELIVERY' });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(order.status, 'READY_FOR_PLANNING');
    assert.equal(order.is_closed, false);
    Object.assign(order, { status: 'DELIVERED_EXCEPTION', is_closed: true });
    assert.equal((await resume({ mode: 'CUSTOMS_CLEARED' })).statusCode, 400);
  });
});

describe('Tài xế báo hàng chưa thông quan', () => {
  it('không báo được tại điểm giao hàng', async () => {
    await assert.rejects(() => reportCustomsHold(3, 5, 52, { reason: 'Kho chưa cho xuất' }), (err) => err.statusCode === 400 && /điểm lấy hàng/.test(err.message));
    assert.equal(order.status, 'ACCEPTED');
  });

  it('không báo được cho đơn đã giao xong', async () => {
    Object.assign(order, { status: 'DELIVERED', is_closed: true });
    await assert.rejects(() => reportCustomsHold(3, 5, 51, { reason: 'Kho chưa cho xuất' }), (err) => err.statusCode === 400);
    assert.equal(order.status, 'DELIVERED');
  });

  it('tại điểm lấy hàng của đơn đang chạy thì báo được', async () => {
    const res = await reportCustomsHold(3, 5, 51, { reason: 'Kho chưa cho xuất' });
    assert.equal(res.order_status, 'CUSTOMS_HOLD');
    assert.equal(order.status, 'CUSTOMS_HOLD');
  });
});
