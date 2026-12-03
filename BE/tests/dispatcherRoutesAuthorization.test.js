// Kiểm tra phân quyền route /api/dispatcher/*: Dispatcher/Admin có toàn quyền; vai trò khác (VD: Manager)
// chỉ được XEM (GET) đúng nhóm route ứng với quyền xem chéo đã cấp. Quyền gốc của Manager
// (FLEET_MANAGE, INCIDENT_MANAGE...) không được mở khóa dữ liệu điều phối như khách hàng, chuyến, đơn.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

const prisma = require('../config/prisma');
const userModel = require('../models/userModel');

const ROLE_PERMS = {
  2: ['FLEET_MANAGE', 'DRIVER_SHIFT_MANAGE', 'VENDOR_MANAGE', 'INCIDENT_MANAGE', 'NEWS_MANAGE'],
  3: ['ORDER_MANAGE', 'ORDER_ASSIGN', 'TRIP_MONITOR', 'CONTRACT_MANAGE'],
  4: []
};
let extraPerms = {};

const stubbedControllers = [
  '../controllers/fleet',
  '../controllers/location/locationController',
  '../controllers/contract/contractController',
  '../controllers/trip/tripController',
  '../controllers/incident',
  '../controllers/oversight/oversightController',
  '../controllers/order/orderWorkflowController'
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
  const res = await fetch(`${baseUrl}/api/dispatcher${path}`, {
    method,
    headers: { Authorization: `Bearer ${tokenFor(roleId)}`, 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : '{}'
  });
  return res.status;
};

const ALL_GETS = [
  '/fleet/trucks', '/fleet/drivers', '/fleet/vendors', '/locations', '/contracts', '/contracts/documents-bundle',
  '/customers', '/trips', '/trips/7/replay', '/routing/road-route', '/leave-reassignments',
  '/trips/gps-simulate/status', '/incidents', '/claims', '/claims/3', '/approvals', '/dashboard-stats', '/extra-fees'
];

describe('Dispatcher routes authorization', () => {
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

    for (const p of stubbedControllers) {
      const mod = require(p);
      for (const key of Object.keys(mod)) {
        if (typeof mod[key] === 'function') stub(mod, key, (req, res) => res.status(200).json({ ok: true }));
      }
    }
    delete require.cache[require.resolve('../routes/dispatcherRoutes')];
    const dispatcherRoutes = require('../routes/dispatcherRoutes');

    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/dispatcher', dispatcherRoutes);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    while (originals.length) {
      const [obj, prop, val] = originals.pop();
      obj[prop] = val;
    }
    delete require.cache[require.resolve('../routes/dispatcherRoutes')];
    await new Promise((resolve) => server.close(resolve));
    await prisma.$disconnect().catch(() => {});
  });

  it('Dispatcher and Admin can read every dispatcher endpoint and write', async () => {
    for (const roleId of [1, 3]) {
      for (const path of ALL_GETS) {
        assert.equal(await call('GET', path, roleId), 200, `GET ${path} role ${roleId}`);
      }
      assert.equal(await call('POST', '/trips', roleId), 200);
    }
  });

  it('Manager with only its default permissions cannot read dispatch data', async () => {
    extraPerms = {};
    for (const path of ['/customers', '/contracts', '/contracts/documents-bundle', '/trips', '/trips/7/replay', '/fleet/trucks', '/fleet/drivers', '/fleet/vendors', '/locations', '/leave-reassignments', '/trips/gps-simulate/status', '/dashboard-stats', '/extra-fees', '/routing/road-route']) {
      assert.equal(await call('GET', path, 2), 403, `GET ${path} should be 403 for manager`);
    }
    // INCIDENT_MANAGE là quyền gốc của Manager: được xem sự cố/bồi thường (cùng dữ liệu với /manager/*)
    assert.equal(await call('GET', '/incidents', 2), 200);
    assert.equal(await call('GET', '/claims', 2), 200);
    assert.equal(await call('POST', '/incidents', 2), 403);
  });

  it('Driver cannot access dispatcher endpoints', async () => {
    assert.equal(await call('GET', '/trips', 4), 403);
    assert.equal(await call('GET', '/customers', 4), 403);
  });

  it('Cross-role permission grants read-only access only to the matching screens', async () => {
    extraPerms = { 2: ['TRIP_MONITOR'] };
    for (const path of ['/trips', '/trips/7/replay', '/fleet/trucks', '/fleet/drivers', '/trips/gps-simulate/status', '/leave-reassignments', '/routing/road-route', '/incidents']) {
      assert.equal(await call('GET', path, 2), 200, `GET ${path} with TRIP_MONITOR`);
    }
    assert.equal(await call('GET', '/customers', 2), 403);
    assert.equal(await call('GET', '/extra-fees', 2), 403);
    assert.equal(await call('PATCH', '/trips/7/status', 2), 403);

    extraPerms = { 2: ['ORDER_ASSIGN'] };
    assert.equal(await call('GET', '/fleet/vendors', 2), 200);

    extraPerms = { 2: ['ORDER_MANAGE'] };
    assert.equal(await call('GET', '/extra-fees', 2), 200);
    assert.equal(await call('GET', '/customers', 2), 200);
    assert.equal(await call('GET', '/locations', 2), 200);
    assert.equal(await call('GET', '/trips', 2), 403);

    extraPerms = { 2: ['CONTRACT_MANAGE'] };
    assert.equal(await call('GET', '/contracts', 2), 200);
    assert.equal(await call('GET', '/contracts/documents-bundle', 2), 200);
    assert.equal(await call('POST', '/contracts', 2), 403);
    assert.equal(await call('GET', '/dashboard-stats', 2), 403);
    extraPerms = {};
  });
});
