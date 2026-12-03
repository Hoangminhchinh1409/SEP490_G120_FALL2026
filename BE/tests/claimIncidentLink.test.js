// Liên kết Sự cố ↔ Yêu cầu bồi thường: màn "Sự cố lớn" phải dùng đúng claim / đúng đơn hàng
// rồi gọi chung claimService.decideClaim (không còn bộ quy tắc thứ hai). Không gọi DB thật.
const { describe, it, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../config/prisma');
const {
  resolveIncidentOrderId,
  getOrCreateOpenIncidentClaim,
  getApprovedIncidentClaimId
} = require('../services/claim/claimIncidentLinkService');

const fakeDb = ({ stopOrder = null, tripOrders = [] } = {}) => ({
  trip_stops: {
    findUnique: async () => (stopOrder ? { order_id: BigInt(stopOrder) } : null),
    findMany: async () => tripOrders.map((o) => ({ order_id: BigInt(o) }))
  }
});

const restorers = [];
const stub = (obj, key, fn) => {
  const orig = obj[key];
  obj[key] = fn;
  restorers.push(() => { obj[key] = orig; });
};
afterEach(() => { while (restorers.length) restorers.pop()(); });

describe('resolveIncidentOrderId', () => {
  it('uses the order of the incident trip stop first', async () => {
    const res = await resolveIncidentOrderId({ trip_id: 1, trip_stop_id: 9 }, fakeDb({ stopOrder: 42, tripOrders: [7, 42] }));
    assert.equal(res.orderId, 42n);
  });

  it('uses the only order of a single-order trip', async () => {
    const res = await resolveIncidentOrderId({ trip_id: 1 }, fakeDb({ tripOrders: [7, 7] }));
    assert.equal(res.orderId, 7n);
  });

  it('refuses to guess on a consolidated trip (would e-mail the wrong customer)', async () => {
    const res = await resolveIncidentOrderId({ trip_id: 1 }, fakeDb({ tripOrders: [7, 8] }));
    assert.equal(res.orderId, null);
    assert.match(res.reason, /gom 2 đơn/);
  });
});

describe('getOrCreateOpenIncidentClaim', () => {
  const withIncident = (incident) => stub(prisma.incidents, 'findUnique', async () => incident);

  it('returns the single open claim (PENDING or NEED_INFO)', async () => {
    withIncident({ id: 5n, compensation_claims: [{ id: 12n, status: 'NEED_INFO' }, { id: 3n, status: 'CLOSED_REJECTED' }] });
    assert.deepEqual(await getOrCreateOpenIncidentClaim(5), { claimId: 12, created: false });
  });

  it('asks to decide claim by claim when several are open (409)', async () => {
    withIncident({ id: 5n, compensation_claims: [{ id: 12n, status: 'PENDING' }, { id: 11n, status: 'Pending' }] });
    await assert.rejects(getOrCreateOpenIncidentClaim(5), (err) => err.statusCode === 409 && /CLM-0012, CLM-0011/.test(err.message));
  });

  it('blocks re-deciding when every claim is already decided (400)', async () => {
    withIncident({ id: 5n, compensation_claims: [{ id: 12n, status: 'APPROVED' }] });
    await assert.rejects(getOrCreateOpenIncidentClaim(5), (err) => err.statusCode === 400);
  });

  it('creates a PENDING claim on the right order when the incident has none', async () => {
    withIncident({ id: 5n, trip_id: 1n, trip_stop_id: 9n, description: 'Hư hỏng', compensation_claims: [] });
    stub(prisma.trip_stops, 'findUnique', async () => ({ order_id: 42n }));
    let createdData = null;
    stub(prisma.compensation_claims, 'create', async ({ data }) => { createdData = data; return { id: 77n }; });

    const res = await getOrCreateOpenIncidentClaim(5, { requestedAmount: 1500000, actorId: 2 });
    assert.deepEqual(res, { claimId: 77, created: true });
    assert.equal(createdData.order_id, 42n);
    assert.equal(createdData.status, 'PENDING');
    assert.equal(createdData.amount, 1500000n);
  });

  it('does not create a claim when the order cannot be determined (400)', async () => {
    withIncident({ id: 5n, trip_id: 1n, trip_stop_id: null, compensation_claims: [] });
    stub(prisma.trip_stops, 'findMany', async () => [{ order_id: 7n }, { order_id: 8n }]);
    let created = false;
    stub(prisma.compensation_claims, 'create', async () => { created = true; return { id: 1n }; });
    await assert.rejects(getOrCreateOpenIncidentClaim(5), (err) => err.statusCode === 400 && /Điều phối viên/.test(err.message));
    assert.equal(created, false);
  });

  it('404 for an unknown incident', async () => {
    withIncident(null);
    await assert.rejects(getOrCreateOpenIncidentClaim(5), (err) => err.statusCode === 404);
  });
});

describe('getApprovedIncidentClaimId', () => {
  it('returns the single APPROVED claim and refuses otherwise', async () => {
    stub(prisma.incidents, 'findUnique', async () => ({ id: 5n, compensation_claims: [{ id: 12n, status: 'APPROVED' }, { id: 3n, status: 'PAID' }] }));
    assert.equal(await getApprovedIncidentClaimId(5), 12);
  });

  it('400 when nothing is approved, 409 when several are', async () => {
    stub(prisma.incidents, 'findUnique', async () => ({ id: 5n, compensation_claims: [{ id: 3n, status: 'PAID' }] }));
    await assert.rejects(getApprovedIncidentClaimId(5), (err) => err.statusCode === 400);
    restorers.pop()();
    stub(prisma.incidents, 'findUnique', async () => ({ id: 5n, compensation_claims: [{ id: 3n, status: 'APPROVED' }, { id: 4n, status: 'APPROVED' }] }));
    await assert.rejects(getApprovedIncidentClaimId(5), (err) => err.statusCode === 409);
  });
});

after(async () => { await prisma.$disconnect().catch(() => {}); });
