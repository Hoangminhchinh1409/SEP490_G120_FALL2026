const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const { getSuggestedCompensationAmount } = require('../utils/incidentCompensationRules');
const { formatDetailedClaim } = require('../services/claim/claimHelper');
const claimWorkflowService = require('../services/claim/claimWorkflowService');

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

const SURVEY = {
  survey_org_name: 'Vinacontrol',
  survey_report_number: 'BB-2026-500',
  survey_report_file_url: 'https://res.cloudinary.com/demo/raw/upload/bb-500.pdf'
};

const buildClaim = (overrides = {}) => ({
  id: 950n,
  order_id: 550n,
  incident_id: null,
  status: 'PENDING',
  amount: 5000000n,
  approved_amount: 0n,
  source: 'CUSTOMER_CLAIM',
  claim_type: 'Damage',
  reason: 'Hư hỏng một phần',
  evidence_photos: [],
  assessment_result: null,
  orders: {
    id: 550n,
    order_code: 'NEX-550',
    customer_id: null,
    customers: null,
    order_cargos: [{ declared_value: 10000000n, cargo_name: 'Linh kiện' }],
    order_notes: []
  },
  incidents: null,
  ...overrides
});

const stubDecideDeps = (claim) => {
  const logs = [];
  stub(prisma.compensation_claims, 'findUnique', async () => claim);
  stub(prisma.transport_contracts, 'findMany', async () => []);
  stub(prisma.compensation_claims, 'update', async ({ data }) => ({ ...claim, ...data }));
  stub(prisma.activity_logs, 'create', async ({ data }) => {
    logs.push(data);
    return { id: 1n };
  });
  stub(prisma.users, 'findMany', async () => []);
  return logs;
};

describe('Mức bồi thường hệ thống gợi ý (BF-04)', () => {
  it('getSuggestedCompensationAmount: khai báo × % hỏng, làm tròn 100.000 đ, áp trần', () => {
    assert.equal(
      getSuggestedCompensationAmount({ declaredValue: 10000000, damagePercentage: 25, handlingMethod: 'CUSTOMER_RETAIN', liabilityCap: 500000000 }),
      2500000
    );
    assert.equal(
      getSuggestedCompensationAmount({ declaredValue: 1234567, damagePercentage: 33, handlingMethod: 'CUSTOMER_RETAIN', liabilityCap: 500000000 }),
      400000
    );
    // Trần thấp hơn mức tính được
    assert.equal(
      getSuggestedCompensationAmount({ declaredValue: 10000000, damagePercentage: 80, handlingMethod: 'CUSTOMER_RETAIN', liabilityCap: 5000000 }),
      5000000
    );
    // Thu hồi hàng → 100% giá trị khai báo, không cần % hỏng
    assert.equal(
      getSuggestedCompensationAmount({ declaredValue: 10000000, damagePercentage: null, handlingMethod: 'COMPANY_RECOVERY', liabilityCap: 500000000 }),
      10000000
    );
  });

  it('getSuggestedCompensationAmount: trả null khi chưa đủ dữ liệu', () => {
    assert.equal(getSuggestedCompensationAmount({ declaredValue: null, damagePercentage: 20, handlingMethod: 'CUSTOMER_RETAIN', liabilityCap: 500000000 }), null);
    assert.equal(getSuggestedCompensationAmount({ declaredValue: 0, damagePercentage: 20, handlingMethod: 'COMPANY_RECOVERY', liabilityCap: 500000000 }), null);
    assert.equal(getSuggestedCompensationAmount({ declaredValue: 10000000, damagePercentage: null, handlingMethod: 'CUSTOMER_RETAIN', liabilityCap: 500000000 }), null);
    assert.equal(getSuggestedCompensationAmount({ declaredValue: 10000000, damagePercentage: '', handlingMethod: undefined, liabilityCap: 500000000 }), null);
  });

  it('formatDetailedClaim trả suggested_amount theo % hỏng / phương án đã lưu', () => {
    const pending = formatDetailedClaim(buildClaim(), {});
    assert.equal(pending.suggested_amount, null);

    const decided = formatDetailedClaim(
      buildClaim({ status: 'APPROVED', damage_percentage: 30, outcome: 'CUSTOMER_RETAIN', approved_amount: 3500000n }),
      {}
    );
    assert.equal(decided.suggested_amount, 3000000);
  });

  it('decideClaim chặn duyệt lệch mức gợi ý khi không có lý do', async () => {
    stubDecideDeps(buildClaim());
    await assert.rejects(
      () => claimWorkflowService.decideClaim(950, {
        action: 'APPROVE',
        approved_amount: 3000000,
        damage_percentage: 20,
        outcome: 'CUSTOMER_RETAIN',
        ...SURVEY
      }, 2),
      (err) => err.statusCode === 400 && /mức hệ thống gợi ý \(2\.000\.000 đ\)/.test(err.message)
    );
  });

  it('decideClaim cho duyệt đúng mức gợi ý không cần lý do, và ghi 3 con số vào nhật ký', async () => {
    const logs = stubDecideDeps(buildClaim());
    const res = await claimWorkflowService.decideClaim(950, {
      action: 'APPROVE',
      approved_amount: 2000000,
      damage_percentage: 20,
      outcome: 'CUSTOMER_RETAIN',
      ...SURVEY
    }, 2);

    assert.equal(res.claim.status, 'APPROVED');
    assert.equal(res.suggested_amount, 2000000);
    const log = logs.find((l) => l.action === 'APPROVE_CLAIM');
    assert.ok(log, 'phải ghi activity log APPROVE_CLAIM');
    assert.equal(log.changes.requested_amount, 5000000);
    assert.equal(log.changes.suggested_amount, 2000000);
    assert.equal(log.changes.approved_amount, 2000000);
  });

  it('decideClaim cho duyệt lệch mức gợi ý khi có lý do', async () => {
    stubDecideDeps(buildClaim());
    const res = await claimWorkflowService.decideClaim(950, {
      action: 'APPROVE',
      approved_amount: 3000000,
      damage_percentage: 20,
      outcome: 'CUSTOMER_RETAIN',
      comment: 'Biên bản giám định ghi nhận thêm hư hỏng bao bì ngoài',
      ...SURVEY
    }, 2);
    assert.equal(res.claim.status, 'APPROVED');
    assert.equal(res.claim.approved_amount, 3000000);
  });

  it('decideClaim không áp quy tắc lệch khi đơn chưa khai báo giá trị', async () => {
    const claim = buildClaim();
    claim.orders = { ...claim.orders, order_cargos: [{ declared_value: null, cargo_name: 'Linh kiện' }] };
    stubDecideDeps(claim);
    const res = await claimWorkflowService.decideClaim(950, {
      action: 'APPROVE',
      approved_amount: 3000000,
      damage_percentage: 20,
      outcome: 'CUSTOMER_RETAIN',
      ...SURVEY
    }, 2);
    assert.equal(res.claim.status, 'APPROVED');
    assert.equal(res.suggested_amount, null);
  });
});
