const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const { customerAgreeOrderPrice, customerUploadDocuments } = require('../controllers/order/orderDocumentController');

const TOKEN = 'a1B2'.repeat(11).slice(0, 43);

const restorers = [];
const stub = (obj, prop, replacement) => {
  const original = obj[prop];
  obj[prop] = replacement;
  restorers.push(() => {
    obj[prop] = original;
  });
};

// Đơn đã giao & đóng: tìm thấy đơn thì cả hai API dừng ở bước kiểm tra trạng thái (400), không ghi gì
const ORDER = {
  id: 8801n, order_code: 'NEX-8801', tracking_token: TOKEN, status: 'DELIVERED', is_closed: true,
  agreed_price: 5000000n, order_notes: [], created_at: new Date(), updated_at: new Date()
};
const matches = (where) =>
  Object.entries(where).every(([key, val]) => (key === 'OR' ? val.some(matches) : ORDER[key] === val));

let writes;
beforeEach(() => {
  writes = 0;
  stub(prisma.orders, 'findFirst', async ({ where }) => (matches(where) ? ORDER : null));
  stub(prisma.orders, 'update', async () => {
    writes += 1;
    return ORDER;
  });
});
afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

const call = async (handler, token) => {
  const result = { status: 200, body: null };
  const res = {
    status(code) { result.status = code; return this; },
    json(body) { result.body = body; return this; }
  };
  await handler({ params: { token }, body: { documents: [] } }, res);
  return result;
};

const APIS = [
  ['đồng ý giá cước', customerAgreeOrderPrice],
  ['tải chứng từ', customerUploadDocuments]
];

for (const [name, handler] of APIS) {
  describe(`API công khai ${name}: chỉ nhận mã theo dõi bí mật`, () => {
    for (const [label, identifier] of [['ID số', '8801'], ['mã đơn', 'NEX-8801']]) {
      it(`từ chối ${label} của đơn`, async () => {
        const res = await call(handler, identifier);
        assert.equal(res.status, 404);
        assert.equal(writes, 0);
      });
    }

    it('mã theo dõi đúng vẫn tìm thấy đơn', async () => {
      const res = await call(handler, TOKEN);
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.match(res.body.message, /Đơn hàng đ/);
    });
  });
}
