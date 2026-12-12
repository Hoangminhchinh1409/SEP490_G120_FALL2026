const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const orderHelperService = require('../services/orderHelperService');

const restorers = [];
const stub = (obj, prop, replacement) => {
  const original = obj[prop];
  obj[prop] = replacement;
  restorers.push(() => {
    obj[prop] = original;
  });
};
// Controller lấy saveOrderMeta lúc nạp module
stub(orderHelperService, 'saveOrderMeta', async () => ({}));
const { updateVendorOrderStatus, handleVendorStatusWebhook } = require('../controllers/order/workflow/orderVendorStatusController');
restorers.length = 0;

const POD = 'https://res.cloudinary.com/demo/image/upload/pod.jpg';
let order;
let writes;

beforeEach(() => {
  writes = [];
  order = { id: 88n, order_code: 'NEX-V1', vendor_id: 5n, responsible_dispatcher_id: 3n, status: 'IN_TRANSIT', is_closed: false, vendor_pod_file: null };
  stub(prisma.orders, 'findFirst', async () => order);
  // update có điều kiện trạng thái: không khớp thì báo lỗi P2025 như Prisma
  stub(prisma.orders, 'update', async ({ where, data }) => {
    if (where.status !== undefined && where.status !== order.status) {
      throw Object.assign(new Error('Record to update not found.'), { code: 'P2025' });
    }
    writes.push(data);
    Object.assign(order, data);
    return { ...order };
  });
  stub(prisma.order_status_history, 'create', async () => ({}));
  stub(prisma.order_notes, 'create', async () => ({}));
  stub(prisma.notifications, 'create', async () => ({}));
  stub(prisma.vendors, 'findFirst', async ({ where }) => (where.api_key === 'KEY-1' ? { id: 5n, company_name: 'Vendor Express' } : null));
});
afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

const res = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
const manual = async (body) => {
  const r = res();
  await updateVendorOrderStatus({ params: { id: '88' }, body, user: { id: 3 } }, r);
  return r;
};
const webhook = async (body) => {
  const r = res();
  await handleVendorStatusWebhook({ headers: { 'x-api-key': 'KEY-1' }, body: { order_code: 'NEX-V1', ...body } }, r);
  return r;
};
const expectBlocked = (r, codes = [400, 409]) => {
  assert.ok(codes.includes(r.statusCode), `mã ${r.statusCode}: ${JSON.stringify(r.body)}`);
  assert.equal(writes.length, 0);
};

describe('Điều phối cập nhật tay trạng thái đơn nhà xe', () => {
  it('không lùi từ Đã giao về Đã lấy hàng', async () => {
    order.status = 'DELIVERED';
    expectBlocked(await manual({ status: 'PICKED_UP' }));
    assert.equal(order.status, 'DELIVERED');
  });

  it('không lùi từ Đang vận chuyển về Đã lấy hàng', async () => {
    expectBlocked(await manual({ status: 'PICKED_UP' }));
  });

  it('Đã giao bắt buộc có POD', async () => {
    order.status = 'HANDED_OVER_VENDOR';
    const r = await manual({ status: 'DELIVERED' });
    expectBlocked(r, [400]);
    assert.match(r.body.message, /POD/);
  });

  it('Không nhận hàng bắt buộc có lý do', async () => {
    const r = await manual({ status: 'REFUSED' });
    expectBlocked(r, [400]);
    assert.match(r.body.message, /lý do/i);
  });

  it('POD / biên bản phải là link https', async () => {
    for (const bad of ['javascript:alert(1)', 'http://cdn.example/pod.jpg', 'data:text/html;base64,PGI+', 'pod.jpg']) {
      expectBlocked(await manual({ status: 'DELIVERED', pod_file: bad }), [400]);
      expectBlocked(await manual({ status: 'REFUSED', refusal_reason: 'Khách vắng nhà', refusal_file: bad }), [400]);
    }
  });

  it('đi tới hợp lệ thì cập nhật được', async () => {
    order.status = 'HANDED_OVER_VENDOR';
    assert.equal((await manual({ status: 'PICKED_UP' })).statusCode, 200);
    assert.equal((await manual({ status: 'DELIVERED', pod_file: POD })).statusCode, 200);
    assert.equal(order.status, 'DELIVERED');
    assert.equal(order.vendor_pod_file, POD);
  });

  it('không nhận hàng kèm lý do thì cập nhật được', async () => {
    const r = await manual({ status: 'REFUSED', note: 'Khách từ chối vì giao trễ' });
    assert.equal(r.statusCode, 200);
    assert.equal(order.status, 'DELIVERED_EXCEPTION');
    assert.equal(order.refusal_reason, 'Khách từ chối vì giao trễ');
  });
});

describe('Webhook nhà xe', () => {
  for (const [status, isClosed] of [['CANCELLED', true], ['CLOSED', true], ['CANCELLED', false]]) {
    it(`không cập nhật đơn ${status}${isClosed ? ' (đã đóng)' : ''}`, async () => {
      Object.assign(order, { status, is_closed: isClosed });
      expectBlocked(await webhook({ status: 'IN_TRANSIT' }));
      assert.equal(order.status, status);
    });
  }

  it('không lùi từ Đã giao về Đã lấy hàng', async () => {
    order.status = 'DELIVERED';
    expectBlocked(await webhook({ status: 'PICKED_UP' }));
  });

  it('Đã giao từ webhook cũng phải có POD https', async () => {
    expectBlocked(await webhook({ status: 'DELIVERED' }), [400]);
    expectBlocked(await webhook({ status: 'DELIVERED', pod_file: 'javascript:alert(1)' }), [400]);
    const ok = await webhook({ status: 'DELIVERED', pod_file: 'https://cdn.vendor.vn/pod/123.pdf' });
    assert.equal(ok.statusCode, 200);
    assert.equal(order.status, 'DELIVERED');
  });

  it('trạng thái đổi giữa chừng thì không ghi đè', async () => {
    // Đọc thấy IN_TRANSIT nhưng lúc ghi đơn đã sang DELIVERED (VD Điều phối vừa cập nhật tay)
    stub(prisma.orders, 'findFirst', async () => ({ ...order, status: 'IN_TRANSIT' }));
    order.status = 'DELIVERED';
    expectBlocked(await webhook({ status: 'PICKED_UP' }), [409]);
  });
});
