// /api/uploads/direct: JWT phải còn phiên hợp lệ (ACTIVE, chưa đổi mật khẩu); khách dùng tracking_token
// chỉ được ghi vào thư mục của đơn; client không được tự chọn thư mục ngoài "nexlog/".
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const prisma = require('../config/prisma');
const userModel = require('../models/userModel');
const uploadRoutes = require('../routes/uploadRoutes');
const { resolveUploadFolder } = require('../controllers/upload/uploadController');

const { requireAuthOrTrackingToken } = uploadRoutes;

const makeRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.body = payload; return this; }
});

const run = async (req) => {
  const res = makeRes();
  let nextCalled = false;
  await requireAuthOrTrackingToken(req, res, () => { nextCalled = true; });
  return { res, nextCalled };
};

describe('Direct upload authorization', () => {
  const restores = [];
  afterEach(() => { while (restores.length) restores.pop()(); });
  const stub = (obj, prop, val) => { const o = obj[prop]; obj[prop] = val; restores.push(() => { obj[prop] = o; }); };

  it('accepts a JWT whose session is still active', async () => {
    stub(userModel, 'getAuthSessionState', async () => ({ status: 'ACTIVE', role_id: 3, password_changed_at: null }));
    const token = jwt.sign({ id: 5, role_id: 3, pwdv: 0 }, process.env.JWT_SECRET);
    const { nextCalled, res } = await run({ cookies: { token }, headers: {}, body: {} });
    assert.equal(nextCalled, true, JSON.stringify(res.body));
  });

  it('rejects a JWT of a locked account or issued before a password change', async () => {
    stub(prisma.orders, 'findFirst', async () => null);
    const token = jwt.sign({ id: 5, role_id: 3, pwdv: 0 }, process.env.JWT_SECRET);

    stub(userModel, 'getAuthSessionState', async () => ({ status: 'INACTIVE', role_id: 3, password_changed_at: null }));
    assert.equal((await run({ cookies: { token }, headers: {}, body: {} })).nextCalled, false);

    stub(userModel, 'getAuthSessionState', async () => ({ status: 'ACTIVE', role_id: 3, password_changed_at: new Date('2026-11-01') }));
    const r = await run({ cookies: { token }, headers: {}, body: {} });
    assert.equal(r.nextCalled, false);
    assert.equal(r.res.statusCode, 401);
  });

  it('guest with a valid tracking token is pinned to the order folder', async () => {
    stub(prisma.orders, 'findFirst', async () => ({ id: 42n, is_closed: false }));
    const { nextCalled } = await run({ cookies: {}, headers: {}, body: { tracking_token: 'abc' } });
    assert.equal(nextCalled, true);
    const guest = (folder) => resolveUploadFolder({ guestOrderId: 42n, body: { folder } });
    assert.equal(guest('nexlog/orders/42/docs'), 'nexlog/orders/42/docs');
    assert.equal(guest('nexlog/orders/42/contract'), 'nexlog/orders/42/contract');
    assert.equal(guest('nexlog/orders/7/docs'), 'nexlog/orders/42/guest');
    assert.equal(guest('nexlog/blogs'), 'nexlog/orders/42/guest');
    assert.equal(guest(undefined), 'nexlog/orders/42/guest');
  });

  it('/sign is guarded by JWT-or-tracking-token and signs only the guest order folder', async () => {
    const signLayer = uploadRoutes.stack.find((l) => l.route?.path === '/sign');
    assert.ok(signLayer, '/sign route exists');
    const handlers = signLayer.route.stack.map((s) => s.handle);
    assert.ok(handlers.includes(requireAuthOrTrackingToken), '/sign must use requireAuthOrTrackingToken');

    const cloudinaryService = require('../services/cloudinaryService');
    const { getUploadSignature } = require('../controllers/upload/uploadController');
    let signedFolder = null;
    stub(cloudinaryService, 'generateUploadSignature', (folder) => {
      signedFolder = folder;
      return { cloudName: 'c', apiKey: 'k', timestamp: 1, folder, signature: 's' };
    });
    const res = makeRes();
    await getUploadSignature({ guestOrderId: 42n, body: { folder: 'nexlog/orders/7/docs' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(signedFolder, 'nexlog/orders/42/guest');
    assert.equal(res.body.maxBytes, 10 * 1024 * 1024);
  });

  it('staff folder must stay under nexlog/ with safe characters', () => {
    const staff = (folder) => resolveUploadFolder({ user: { id: 1 }, body: { folder } });
    assert.equal(staff(undefined), 'nexlog/uploads');
    assert.equal(staff('nexlog/trips/12/pickup'), 'nexlog/trips/12/pickup');
    assert.equal(staff('other-app/secret'), 'nexlog/uploads');
    assert.equal(staff('nexlog/../../x'), 'nexlog/uploads');
    assert.equal(staff('nexlog/a b'), 'nexlog/uploads');
  });
});
