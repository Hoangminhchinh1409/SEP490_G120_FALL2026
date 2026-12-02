const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const { createGuestClaimByToken } = require('../services/claim/claimQueryService');

const restorers = [];
const stub = (obj, prop, replacement) => {
  const original = obj[prop];
  obj[prop] = replacement;
  restorers.push(() => {
    obj[prop] = original;
  });
};

afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

const PHOTO = 'https://res.cloudinary.com/demo/image/upload/sample.jpg';
const VALID = {
  claim_type: 'Damage',
  amount: 2000000,
  reason: '2/10 thùng bị móp góc, linh kiện bên trong vỡ màn hình.',
  submitted_by_name: 'Khách Test',
  submitted_by_phone: '0912 345 678',
  evidence_photos: [PHOTO]
};

// Đơn đã giao hôm qua → còn trong hạn 14 ngày
const stubDeliveredOrder = () => {
  const created = [];
  stub(prisma.orders, 'findFirst', async () => ({
    id: 8801n,
    order_code: 'NEX-8801',
    status: 'DELIVERED',
    is_closed: true,
    receiver_name: 'Người nhận',
    receiver_phone: '0900000000',
    created_at: new Date(),
    updated_at: new Date()
  }));
  stub(prisma.system_settings, 'findUnique', async () => null);
  stub(prisma.order_status_history, 'findFirst', async () => ({ changed_at: new Date(Date.now() - 86400000) }));
  stub(prisma.trip_stops, 'findMany', async () => []);
  stub(prisma.compensation_claims, 'findFirst', async () => null); // đơn chưa có hồ sơ nào
  stub(prisma.compensation_claims, 'create', async ({ data }) => {
    created.push(data);
    return { id: 9901n, ...data };
  });
  stub(prisma.activity_logs, 'create', async () => ({ id: 1n }));
  stub(prisma.users, 'findMany', async () => []);
  return created;
};

const rejects400 = (payload, pattern) =>
  assert.rejects(
    () => createGuestClaimByToken('TRK-8801', payload),
    (err) => err.statusCode === 400 && pattern.test(err.message)
  );

describe('Form khiếu nại của khách — kiểm tra đầu vào (BF-04)', () => {
  it('mô tả phải từ 20 đến 1000 ký tự', async () => {
    stubDeliveredOrder();
    await rejects400({ ...VALID, reason: 'Hàng bị móp' }, /20 đến 1000 ký tự/);
    await rejects400({ ...VALID, reason: 'x'.repeat(1001) }, /20 đến 1000 ký tự/);
  });

  it('số điện thoại bắt buộc và đúng định dạng 10 số bắt đầu bằng 0', async () => {
    stubDeliveredOrder();
    await rejects400({ ...VALID, submitted_by_phone: '' }, /số điện thoại/i);
    await rejects400({ ...VALID, submitted_by_phone: '12345' }, /số điện thoại/i);
    await rejects400({ ...VALID, submitted_by_phone: '091234567' }, /số điện thoại/i);
  });

  it('khiếu nại hư hỏng cần ít nhất 1 ảnh; thiếu hàng / thất lạc thì không bắt buộc', async () => {
    const created = stubDeliveredOrder();
    await rejects400({ ...VALID, evidence_photos: [] }, /ít nhất 1 ảnh/);

    const shortage = await createGuestClaimByToken('TRK-8801', { ...VALID, claim_type: 'Shortage', evidence_photos: [] });
    assert.equal(shortage.status, 'PENDING');
    assert.equal(created.at(-1).claim_type, 'Shortage');
  });

  it('hợp lệ: chuẩn hoá SĐT (bỏ khoảng trắng, +84 → 0) và lưu ảnh', async () => {
    const created = stubDeliveredOrder();
    await createGuestClaimByToken('TRK-8801', VALID);
    assert.equal(created.at(-1).submitted_by_phone, '0912345678');
    assert.deepEqual(created.at(-1).evidence_photos, [PHOTO]);

    await createGuestClaimByToken('TRK-8801', { ...VALID, submitted_by_phone: '+84 912 345 678' });
    assert.equal(created.at(-1).submitted_by_phone, '0912345678');
  });
});
