const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const {
  createGuestClaimByToken,
  supplementGuestClaimByToken,
  getOrderClaimsForTracking
} = require('../services/claim/claimQueryService');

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

const PHOTO = (n) => `https://res.cloudinary.com/demo/image/upload/p${n}.jpg`;
const ORDER = { id: 8801n, order_code: 'NEX-8801' };

const baseClaim = (overrides = {}) => ({
  id: 9901n,
  order_id: 8801n,
  incident_id: 7701n,
  status: 'PENDING',
  amount: 2000000n,
  approved_amount: 0n,
  source: 'CUSTOMER_CLAIM',
  claim_type: 'Damage',
  reason: 'Hai thùng bị móp góc, màn hình bên trong vỡ.',
  evidence_photos: [PHOTO(1)],
  evidence: PHOTO(1),
  review_comment: null,
  ...overrides
});

// Bổ sung hồ sơ: trả về { updates, incidentUpdates, logs }
const stubSupplement = (claim, incidentStatus = 'Escalated') => {
  const captured = { updates: [], incidentUpdates: [], logs: [] };
  stub(prisma.orders, 'findFirst', async () => ORDER);
  stub(prisma.compensation_claims, 'findFirst', async () => claim);
  stub(prisma.compensation_claims, 'update', async ({ data }) => {
    captured.updates.push(data);
    return { ...claim, ...data };
  });
  stub(prisma.incidents, 'findUnique', async () => ({ photos: [PHOTO(1)], status: incidentStatus }));
  stub(prisma.incidents, 'update', async ({ data }) => {
    captured.incidentUpdates.push(data);
    return { id: 7701n };
  });
  stub(prisma.activity_logs, 'create', async ({ data }) => {
    captured.logs.push(data);
    return { id: 1n };
  });
  stub(prisma.users, 'findMany', async () => []);
  return captured;
};

describe('Bổ sung hồ sơ & mỗi đơn một hồ sơ bồi thường', () => {
  it('không cho tạo hồ sơ mới khi đơn đã có hồ sơ (đang xử lý hoặc đã đóng)', async () => {
    stub(prisma.orders, 'findFirst', async () => ({
      id: 8801n, order_code: 'NEX-8801', status: 'DELIVERED', is_closed: true,
      receiver_name: 'A', receiver_phone: '0900000000', created_at: new Date(), updated_at: new Date()
    }));
    stub(prisma.system_settings, 'findUnique', async () => null);
    stub(prisma.order_status_history, 'findFirst', async () => ({ changed_at: new Date(Date.now() - 86400000) }));

    stub(prisma.compensation_claims, 'findFirst', async () => ({ id: 9901n, status: 'PENDING' }));
    await assert.rejects(
      () => createGuestClaimByToken('TRK-8801', {}),
      (err) => err.statusCode === 409 && /Bổ sung hồ sơ/.test(err.message)
    );

    stub(prisma.compensation_claims, 'findFirst', async () => ({ id: 9901n, status: 'CLOSED_COMPENSATED' }));
    await assert.rejects(
      () => createGuestClaimByToken('TRK-8801', {}),
      (err) => err.statusCode === 409 && /đã kết thúc/.test(err.message)
    );
  });

  it('trang theo dõi: trạng thái hồ sơ chính và lý do không cho gửi mới', async () => {
    stub(prisma.system_settings, 'findUnique', async () => null);
    stub(prisma.order_status_history, 'findFirst', async () => ({ changed_at: new Date(Date.now() - 86400000) }));
    const order = { id: 8801n, status: 'DELIVERED', is_closed: true, created_at: new Date(), updated_at: new Date() };

    stub(prisma.compensation_claims, 'findMany', async () => []);
    let r = await getOrderClaimsForTracking(order);
    assert.equal(r.can_submit_claim, true);
    assert.equal(r.claim_block_reason, null);

    stub(prisma.compensation_claims, 'findMany', async () => [baseClaim({ status: 'NEED_INFO' })]);
    r = await getOrderClaimsForTracking(order);
    assert.equal(r.can_submit_claim, false);
    assert.equal(r.has_open_claim, true);
    assert.equal(r.active_claim_id, 9901);
    assert.equal(r.claim_block_reason, 'ACTIVE_CLAIM');

    stub(prisma.compensation_claims, 'findMany', async () => [baseClaim({ status: 'CLOSED_COMPENSATED' })]);
    r = await getOrderClaimsForTracking(order);
    assert.equal(r.has_open_claim, false);
    assert.equal(r.claim_block_reason, 'CLAIM_CLOSED');

    // Dữ liệu cũ nhiều hồ sơ: ưu tiên hồ sơ PAID (khách cần xác nhận tiền) trước PENDING
    stub(prisma.compensation_claims, 'findMany', async () => [
      baseClaim({ id: 9903n, status: 'PENDING' }),
      baseClaim({ id: 9902n, status: 'PAID' })
    ]);
    r = await getOrderClaimsForTracking(order);
    assert.equal(r.active_claim_id, 9902);
  });

  it('bổ sung: nối nội dung + ảnh; NEED_INFO quay về PENDING và sự cố về chờ duyệt', async () => {
    const captured = stubSupplement(baseClaim({ status: 'NEED_INFO', review_comment: 'Cần hóa đơn' }), 'IN_PROGRESS');
    const res = await supplementGuestClaimByToken('TRK-8801', 'CLM-9901', {
      note: 'Gửi kèm hóa đơn giá trị hàng 120 triệu.',
      evidence_photos: [PHOTO(2), PHOTO(3)]
    });

    const upd = captured.updates[0];
    assert.equal(upd.status, 'PENDING');
    assert.match(upd.reason, /\n\n\[Bổ sung \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}\] Gửi kèm hóa đơn/);
    assert.deepEqual(upd.evidence_photos, [PHOTO(1), PHOTO(2), PHOTO(3)]);
    assert.deepEqual(captured.incidentUpdates[0].photos, [PHOTO(1), PHOTO(2), PHOTO(3)]);
    assert.equal(captured.incidentUpdates[0].status, 'Escalated');
    assert.equal(captured.logs[0].action, 'GUEST_SUPPLEMENT_CLAIM');
    assert.equal(res.status, 'PENDING');
  });

  it('bổ sung khi PENDING: giữ trạng thái; chỉ ảnh cũng được', async () => {
    const captured = stubSupplement(baseClaim());
    await supplementGuestClaimByToken('TRK-8801', '9901', { note: '', evidence_photos: [PHOTO(2)] });
    assert.equal(captured.updates[0].status, undefined);
    assert.match(captured.updates[0].reason, /Đính kèm thêm 1 ảnh/);
  });

  it('chặn bổ sung khi đã có quyết định, nội dung quá ngắn, hoặc vượt số ảnh', async () => {
    stubSupplement(baseClaim({ status: 'APPROVED' }));
    await assert.rejects(
      () => supplementGuestClaimByToken('TRK-8801', '9901', { note: 'Bổ sung thêm thông tin hồ sơ' }),
      (err) => err.statusCode === 400 && /đã có quyết định/.test(err.message)
    );

    restorers.splice(0).reverse().forEach((r) => r());
    stubSupplement(baseClaim());
    await assert.rejects(
      () => supplementGuestClaimByToken('TRK-8801', '9901', { note: 'ngắn' }),
      (err) => err.statusCode === 400 && /tối thiểu 10 ký tự/.test(err.message)
    );

    restorers.splice(0).reverse().forEach((r) => r());
    stubSupplement(baseClaim({ evidence_photos: [1, 2, 3, 4, 5, 6, 7, 8].map(PHOTO) }));
    await assert.rejects(
      () => supplementGuestClaimByToken('TRK-8801', '9901', { evidence_photos: [9, 10, 11].map(PHOTO) }),
      (err) => err.statusCode === 400 && /tối đa 10/.test(err.message)
    );
  });
});
