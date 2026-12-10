const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const cloudinaryService = require('../services/cloudinaryService');
const {
  createDispatcherClaim,
  createGuestClaimByToken,
  supplementGuestClaimByToken
} = require('../services/claim/claimQueryService');
const { decideClaim, confirmCustomerMoneyReceived } = require('../services/claim/claimWorkflowService');

const TOKEN = 'a1B2'.repeat(11).slice(0, 43);
const ORDER_CODE = 'NEX-8801';
const PHOTO = (n) => `https://res.cloudinary.com/demo/image/upload/p${n}.jpg`;
const DAY = 86400000;

const restorers = [];
const stub = (obj, prop, replacement) => {
  const original = obj[prop];
  obj[prop] = replacement;
  restorers.push(() => {
    obj[prop] = original;
  });
};

// Bảng orders giả: tìm đúng theo điều kiện where mà service truyền vào
const ORDER = {
  id: 8801n, order_code: ORDER_CODE, tracking_token: TOKEN, status: 'DELIVERED', is_closed: true,
  receiver_name: 'Người nhận', receiver_phone: '0900000000', created_at: new Date(), updated_at: new Date()
};
const matches = (where) =>
  Object.entries(where).every(([key, val]) => (key === 'OR' ? val.some(matches) : ORDER[key] === val));

const VALID = {
  claim_type: 'Damage',
  amount: 2000000,
  reason: '2/10 thùng bị móp góc, linh kiện bên trong vỡ màn hình.',
  submitted_by_phone: '0912345678',
  evidence_photos: [PHOTO(1)]
};

const claimRow = (overrides = {}) => ({
  id: 9901n, order_id: 8801n, incident_id: null, status: 'PENDING', amount: 2000000n, approved_amount: 0n,
  source: 'CUSTOMER_CLAIM', claim_type: 'Damage', reason: 'Hàng bị móp', evidence_photos: [PHOTO(1)],
  evidence: PHOTO(1), paid_at: null, ...overrides
});

let claim;
let created;
let updates;

beforeEach(() => {
  claim = null;
  created = [];
  updates = [];
  stub(prisma.orders, 'findFirst', async ({ where }) => (matches(where) ? ORDER : null));
  stub(prisma.orders, 'findUnique', async () => ORDER);
  stub(prisma.system_settings, 'findUnique', async () => null);
  stub(prisma.order_status_history, 'findFirst', async () => ({ changed_at: new Date(Date.now() - DAY) }));
  stub(prisma.trip_stops, 'findMany', async () => []);
  stub(prisma.transport_contracts, 'findMany', async () => []);
  stub(prisma.compensation_claims, 'findFirst', async () => claim);
  stub(prisma.compensation_claims, 'findUnique', async () => claim);
  stub(prisma.compensation_claims, 'create', async ({ data }) => {
    created.push(data);
    return { id: 9901n, ...data };
  });
  stub(prisma.compensation_claims, 'update', async ({ data }) => {
    updates.push(data);
    return { ...claim, ...data };
  });
  stub(prisma.activity_logs, 'create', async () => ({ id: 1n }));
  stub(prisma.users, 'findMany', async () => []);
  stub(cloudinaryService, 'uploadFile', async () => ({ url: PHOTO('uploaded') }));
});

afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

const rejects = (fn, statusCode, pattern) =>
  assert.rejects(fn, (err) => {
    assert.equal(err.statusCode, statusCode, err.message);
    assert.match(err.message, pattern);
    return true;
  });

describe('Khiếu nại của khách: chỉ chấp nhận mã theo dõi bí mật, không nhận mã đơn', () => {
  it('gửi khiếu nại', async () => {
    await rejects(() => createGuestClaimByToken(ORDER_CODE, VALID), 404, /Không tìm thấy đơn hàng/);
    assert.equal(created.length, 0);
    await createGuestClaimByToken(TOKEN, VALID);
    assert.equal(created.length, 1);
  });

  it('bổ sung hồ sơ', async () => {
    claim = claimRow();
    await rejects(
      () => supplementGuestClaimByToken(ORDER_CODE, '9901', { evidence_photos: [PHOTO(2)] }),
      404,
      /Không tìm thấy đơn hàng/
    );
    assert.equal(updates.length, 0);
  });

  it('xác nhận đã nhận tiền', async () => {
    claim = claimRow({ status: 'PAID', paid_at: new Date() });
    await rejects(() => confirmCustomerMoneyReceived(ORDER_CODE, { claim_id: 9901 }), 404, /Không tìm thấy đơn hàng/);
    assert.equal(updates.length, 0);
  });
});

describe('Xác nhận đã nhận tiền chỉ sau khi đã ghi nhận chi trả', () => {
  it('hồ sơ mới duyệt, chưa chi trả → từ chối', async () => {
    claim = claimRow({ status: 'APPROVED', approved_amount: 2000000n });
    await rejects(() => confirmCustomerMoneyReceived(TOKEN, { claim_id: 9901 }), 400, /chưa ghi nhận chuyển khoản/);
    await rejects(() => confirmCustomerMoneyReceived(TOKEN, {}), 400, /chưa ghi nhận chuyển khoản/);
    assert.equal(updates.length, 0);
  });

  it('trạng thái đã chi trả nhưng thiếu thời điểm chi trả → từ chối', async () => {
    claim = claimRow({ status: 'PAID', paid_at: null });
    await rejects(() => confirmCustomerMoneyReceived(TOKEN, { claim_id: 9901 }), 400, /chưa ghi nhận chuyển khoản/);
    assert.equal(updates.length, 0);
  });

  it('đã chi trả → đóng hồ sơ và giữ nguyên thời điểm chi trả', async () => {
    const paidAt = new Date(Date.now() - DAY);
    claim = claimRow({ status: 'PAID', approved_amount: 2000000n, paid_at: paidAt });
    const res = await confirmCustomerMoneyReceived(TOKEN, { claim_id: 9901 });
    assert.equal(res.status, 'CLOSED_COMPENSATED');
    assert.equal(new Date(res.paid_at).getTime(), paidAt.getTime());
  });
});

describe('Số tiền bồi thường không vượt 100 tỷ đồng', () => {
  const MAX = 100000000000;

  it('khách gửi khiếu nại', async () => {
    await rejects(() => createGuestClaimByToken(TOKEN, { ...VALID, amount: 1e20 }), 400, /100\.000\.000\.000/);
    await rejects(() => createGuestClaimByToken(TOKEN, { ...VALID, amount: MAX + 1 }), 400, /100\.000\.000\.000/);
    assert.equal(created.length, 0);
    await createGuestClaimByToken(TOKEN, { ...VALID, amount: MAX });
    assert.equal(created[0].amount, BigInt(MAX));
  });

  it('điều phối viên tạo hồ sơ', async () => {
    await rejects(
      () => createDispatcherClaim({ order_id: 8801, reason: 'Hàng bị móp', amount: 1e20 }, 3),
      400,
      /100\.000\.000\.000/
    );
    assert.equal(created.length, 0);
  });

  it('quản lý phê duyệt', async () => {
    claim = claimRow();
    await rejects(
      () => decideClaim(9901, { action: 'APPROVE', approved_amount: 1e20, comment: 'Duyệt ngoại lệ' }, 2),
      400,
      /100\.000\.000\.000/
    );
    assert.equal(updates.length, 0);
  });
});

describe('Ảnh minh chứng của khách', () => {
  const BAD = [
    'javascript:alert(1)',
    'http://res.cloudinary.com/demo/image/upload/a.jpg',
    'https://evil.example/a.jpg',
    'https://res.cloudinary.com.evil.example/a.jpg',
    'https://res.cloudinary.com@evil.example/a.jpg',
    'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/svg+xml;base64,PHN2Zz4='
  ];

  for (const bad of BAD) {
    it(`từ chối ${bad.slice(0, 50)}`, async () => {
      await rejects(() => createGuestClaimByToken(TOKEN, { ...VALID, evidence_photos: [PHOTO(1), bad] }), 400, /Ảnh minh chứng không hợp lệ/);
      assert.equal(created.length, 0);
      claim = claimRow();
      await rejects(() => supplementGuestClaimByToken(TOKEN, '9901', { evidence_photos: [bad] }), 400, /Ảnh minh chứng không hợp lệ/);
      assert.equal(updates.length, 0);
    });
  }

  it('nhận ảnh PNG dạng base64 và tải lên kho ảnh', async () => {
    await createGuestClaimByToken(TOKEN, { ...VALID, evidence_photos: ['data:image/png;base64,iVBORw0KGgo='] });
    assert.deepEqual(created[0].evidence_photos, [PHOTO('uploaded')]);
  });

  it('tối đa 10 ảnh mỗi hồ sơ, kể cả khi ảnh cũ trùng nhau', async () => {
    claim = claimRow({ evidence_photos: Array(8).fill(PHOTO(1)) });
    await rejects(
      () => supplementGuestClaimByToken(TOKEN, '9901', { evidence_photos: [9, 10, 11].map(PHOTO) }),
      400,
      /tối đa 10/
    );
    assert.equal(updates.length, 0);
  });
});
