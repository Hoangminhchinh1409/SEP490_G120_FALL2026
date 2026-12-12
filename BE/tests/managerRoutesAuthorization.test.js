// Kiểm tra phân quyền route /api/manager/*: chỉ Manager/Admin được truy cập đầy đủ;
// vai trò khác chỉ được XEM (GET) đúng nhóm route ứng với quyền xem chéo đã cấp.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

const prisma = require('../config/prisma');
const userModel = require('../models/userModel');

// Permissions granted per role for this test (mirrors the real default matrix)
const ROLE_PERMS = {
  2: ['FLEET_MANAGE', 'DRIVER_SHIFT_MANAGE', 'VENDOR_MANAGE', 'INCIDENT_MANAGE', 'NEWS_MANAGE'],
  3: ['ORDER_MANAGE', 'ORDER_ASSIGN', 'TRIP_MONITOR', 'CONTRACT_MANAGE'],
  4: []
};
let extraPerms = {};

const stubbedControllers = [
  '../controllers/fleet',
  '../controllers/oversight/oversightController',
  '../controllers/oversight/accountingConfirmationController',
  '../controllers/incident',
  '../controllers/trip/tripController',
  '../controllers/contract/contractController',
  '../controllers/location/locationController',
  '../controllers/blog/blogController'
];

const originals = [];
const stub = (obj, prop, val) => {
  originals.push([obj, prop, obj[prop]]);
  obj[prop] = val;
};

let server;
let baseUrl;

const tokenFor = (roleId) => jwt.sign({ id: 100 + roleId, role_id: roleId, pwdv: 0 }, process.env.JWT_SECRET);

const call = async (method, path, roleId) => {
  const res = await fetch(`${baseUrl}/api/manager${path}`, {
    method,
    headers: { Authorization: `Bearer ${tokenFor(roleId)}`, 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : '{}'
  });
  return res.status;
};

describe('Manager routes authorization', () => {
  before(async () => {
    stub(userModel, 'getAuthSessionState', async (id) => {
      const roleId = Number(id) - 100;
      return { id, status: 'ACTIVE', role_id: roleId, password_changed_at: null, role: { name: { 1: 'ADMINISTRATOR', 2: 'MANAGER', 3: 'DISPATCHER', 4: 'DRIVER' }[roleId] } };
    });
    stub(prisma.system_settings, 'findUnique', async () => null);
    stub(prisma.role_permissions, 'findMany', async ({ where }) => {
      const roleId = Number(where.role_id);
      const granted = [...(ROLE_PERMS[roleId] || []), ...(extraPerms[roleId] || [])];
      const wanted = where.permissions.key.in;
      return granted.filter((k) => wanted.includes(k)).map(() => ({ permission_id: 1 }));
    });

    // Replace every controller handler with a stub so only the route guards are exercised
    for (const p of stubbedControllers) {
      const mod = require(p);
      for (const key of Object.keys(mod)) {
        if (typeof mod[key] === 'function') stub(mod, key, (req, res) => res.status(200).json({ ok: true }));
      }
    }
    delete require.cache[require.resolve('../routes/managerRoutes')];
    const managerRoutes = require('../routes/managerRoutes');

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/manager', managerRoutes);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    while (originals.length) {
      const [obj, prop, val] = originals.pop();
      obj[prop] = val;
    }
    delete require.cache[require.resolve('../routes/managerRoutes')];
    await new Promise((resolve) => server.close(resolve));
    await prisma.$disconnect().catch(() => {});
  });

  it('Manager and Admin can read and write manager endpoints', async () => {
    for (const roleId of [1, 2]) {
      assert.equal(await call('GET', '/accounts', roleId), 200);
      assert.equal(await call('GET', '/orders', roleId), 200);
      assert.equal(await call('GET', '/orders/delivered-report', roleId), 200);
      assert.equal(await call('POST', '/orders/accounting-file/preview', roleId), 200);
      assert.equal(await call('POST', '/orders/accounting-file/apply', roleId), 200);
      assert.equal(await call('GET', '/incidents', roleId), 200);
      assert.equal(await call('POST', '/trucks', roleId), 200);
    }
  });

  it('Dispatcher with only its own default permissions cannot read manager-only data', async () => {
    extraPerms = {};
    for (const path of ['/accounts', '/accounts/5', '/orders', '/orders/workload', '/orders/delivered-report', '/orders/5', '/dashboard/stats', '/drivers/performance', '/incidents', '/incidents/5', '/vehicles', '/shifts', '/vendors', '/blogs']) {
      assert.equal(await call('GET', path, 3), 403, `GET ${path} should be 403 for dispatcher`);
    }
  });

  it('Driver cannot access manager endpoints', async () => {
    assert.equal(await call('GET', '/accounts', 4), 403);
    assert.equal(await call('GET', '/vehicles', 4), 403);
  });

  it('Cross-role permission grants read-only access only to its own module', async () => {
    extraPerms = { 3: ['INCIDENT_MANAGE'] };
    assert.equal(await call('GET', '/incidents', 3), 200);
    // Hồ sơ bồi thường nằm trong màn sự cố (route /claims, /approvals riêng đã gỡ ngày 01/12)
    assert.equal(await call('GET', '/incidents/5', 3), 200);
    assert.equal(await call('GET', '/trips/7/replay', 3), 200);
    assert.equal(await call('GET', '/accounts', 3), 403);
    assert.equal(await call('GET', '/vehicles', 3), 403);
    assert.equal(await call('POST', '/incidents/1/decide', 3), 403);
    assert.equal(await call('PATCH', '/incidents/1/close', 3), 403);

    extraPerms = { 3: ['FLEET_MANAGE'] };
    assert.equal(await call('GET', '/vehicles', 3), 200);
    assert.equal(await call('GET', '/trucks', 3), 200);
    assert.equal(await call('GET', '/incidents', 3), 403);
    assert.equal(await call('PUT', '/trucks/1', 3), 403);

    extraPerms = { 3: ['DRIVER_SHIFT_MANAGE'] };
    assert.equal(await call('GET', '/shifts', 3), 200);
    assert.equal(await call('GET', '/leave-requests', 3), 200);
    assert.equal(await call('GET', '/vehicles', 3), 200); // DriverShiftsPage loads drivers from /vehicles

    extraPerms = { 3: ['VENDOR_MANAGE'] };
    assert.equal(await call('GET', '/vendors', 3), 200);
    assert.equal(await call('GET', '/contracts', 3), 200);
    assert.equal(await call('GET', '/locations', 3), 200);

    extraPerms = { 3: ['NEWS_MANAGE'] };
    assert.equal(await call('GET', '/blogs', 3), 200);
    assert.equal(await call('GET', '/blogs/1', 3), 200);
    assert.equal(await call('PUT', '/blogs/1', 3), 403);
    extraPerms = {};
  });
});
