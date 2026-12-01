// Cache phiên đăng nhập (15s) và trạng thái bảo trì (30s) trong authMiddleware phải bỏ ngay khi
// bảng users / system_settings bị ghi: khoá tài khoản, đổi role, bật bảo trì có hiệu lực ở request kế tiếp.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const prisma = require('../config/prisma');
const userModel = require('../models/userModel');
const { emitModelWrite } = require('../utils/dbWriteEvents');

const restores = [];
const stub = (obj, prop, val) => { const o = obj[prop]; obj[prop] = val; restores.push(() => { obj[prop] = o; }); };

let sessionReads = 0;
let userStatus = 'ACTIVE';
let maintenance = 'false';
let requireAuth;

const callAuth = async (roleId = 3) => {
  const token = jwt.sign({ id: 77, role_id: roleId, pwdv: 0 }, process.env.JWT_SECRET);
  const res = {
    statusCode: 200, body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
  let passed = false;
  await requireAuth({ cookies: { token }, headers: {} }, res, () => { passed = true; });
  return { passed, statusCode: res.statusCode, body: res.body };
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('authMiddleware caches follow DB writes', () => {
  before(() => {
    stub(userModel, 'getAuthSessionState', async () => {
      sessionReads += 1;
      return { status: userStatus, role_id: 3, password_changed_at: null, role: { name: 'DISPATCHER' } };
    });
    stub(prisma.system_settings, 'findUnique', async () => ({ value: maintenance }));
    delete require.cache[require.resolve('../middlewares/authMiddleware')];
    ({ requireAuth } = require('../middlewares/authMiddleware'));
  });

  after(async () => {
    while (restores.length) restores.pop()();
    delete require.cache[require.resolve('../middlewares/authMiddleware')];
    await prisma.$disconnect().catch(() => {});
  });

  it('caches the session state between requests when nothing is written', async () => {
    assert.equal((await callAuth()).passed, true);
    assert.equal((await callAuth()).passed, true);
    assert.equal(sessionReads, 1);
  });

  it('a locked account is rejected on the very next request', async () => {
    userStatus = 'LOCKED';
    emitModelWrite('users', 'update'); // Manager/Admin khoá tài khoản
    const r = await callAuth();
    assert.equal(r.passed, false);
    assert.equal(r.statusCode, 401);
  });

  it('does not re-cache during the cooldown, then caches again', async () => {
    userStatus = 'ACTIVE';
    emitModelWrite('users', 'update');
    sessionReads = 0;
    await callAuth();
    await callAuth();
    assert.equal(sessionReads, 2, 'cooldown: every request reads the DB');
    await sleep(5050);
    sessionReads = 0;
    await callAuth();
    await callAuth();
    assert.equal(sessionReads, 1, 'after cooldown the cache is used again');
  });

  it('turning on maintenance mode blocks non-admins immediately (MSG56)', async () => {
    assert.equal((await callAuth()).passed, true); // maintenance=false, now cached for 30s
    maintenance = 'true';
    emitModelWrite('system_settings', 'upsert'); // Admin bật bảo trì
    const r = await callAuth();
    assert.equal(r.passed, false);
    assert.equal(r.statusCode, 403);
    assert.equal(r.body.code, 'MSG56');
  });
});
