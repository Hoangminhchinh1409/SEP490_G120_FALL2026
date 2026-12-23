const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../config/prisma');
const authService = require('../services/authService');
const authController = require('../controllers/auth/authController');
const queueAdapter = require('../jobs/queueAdapter');
const orderCustomerViewController = require('../controllers/order/orderCustomerViewController');
const orderContractInvoiceController = require('../controllers/order/orderContractInvoiceController');
const orderHelperService = require('../services/orderHelperService');
const aiService = require('../services/aiService');
const uploadRoutes = require('../routes/uploadRoutes');
const uploadController = require('../controllers/upload/uploadController');
const oversightController = require('../controllers/oversight/oversightController');
const claimService = require('../services/claimService');
const orderRoutes = require('../routes/orderRoutes');

const makeRes = () => {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    setHeader(k, v) {
      this.headers[k] = v;
    },
    cookie() {},
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

describe('Critical Bug Fixes Verification (CRIT-01..CRIT-07)', () => {
  const cleanups = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      fn();
    }
  });

  const stubProp = (obj, prop, val) => {
    const orig = obj[prop];
    obj[prop] = val;
    cleanups.push(() => {
      obj[prop] = orig;
    });
  };

  it('CRIT-01: authController.login returns 401 MSG04, 403 MSG05, 503 MSG56 instead of 500', async () => {
    const cases = [
      { code: 'INVALID_CREDENTIALS', expectedStatus: 401, expectedCode: 'MSG04' },
      { code: 'ACCOUNT_INACTIVE', expectedStatus: 403, expectedCode: 'MSG05' },
      { code: 'MAINTENANCE_MODE', expectedStatus: 503, expectedCode: 'MSG56' },
    ];

    for (const c of cases) {
      stubProp(authService, 'login', async () => {
        const err = new Error('Simulated auth error');
        err.code = c.code;
        if (c.code === 'MAINTENANCE_MODE') err.statusCode = 503;
        throw err;
      });
      const res = makeRes();
      await authController.login({ body: { identifier: 'user1', password: 'secret' } }, res);
      assert.equal(res.statusCode, c.expectedStatus);
      assert.equal(res.body.code, c.expectedCode);
    }
  });

  it('CRIT-02: queueAdapter.flushGpsBuffer writes only valid trip_track_points schema columns', async () => {
    let capturedData = null;
    stubProp(prisma.trip_track_points, 'createMany', async ({ data }) => {
      capturedData = data;
      return { count: data.length };
    });

    queueAdapter.gpsBuffer = [];
    queueAdapter.addGpsPointToBuffer({
      trip_id: 42,
      latitude: 21.0285,
      longitude: 105.8542,
      speed_kmh: 55,
      recorded_time: '2026-11-29T10:00:00.000Z',
    });

    await queueAdapter.flushGpsBuffer();
    assert.equal(capturedData.length, 1);
    assert.deepEqual(Object.keys(capturedData[0]).sort(), ['latitude', 'longitude', 'recorded_time', 'trip_id']);
    assert.equal(capturedData[0].speed_kmh, undefined);
    assert.equal(capturedData[0].created_at, undefined);
  });

  it('CRIT-03: Public tracking enforces tracking_token (no order_code, 404 MSG20) and hides seal/POD/MST/price', async () => {
    // Verify rate limiters exist on consultation & customer-view
    const routePaths = orderRoutes.stack
      .filter((layer) => layer.route)
      .map((layer) => ({
        path: layer.route.path,
        handlers: layer.route.stack.length,
      }));
    const consultationRoute = routePaths.find((r) => r.path === '/consultation');
    const trackingRoute = routePaths.find((r) => r.path === '/customer-view/:token');
    assert.ok(consultationRoute && consultationRoute.handlers >= 2, 'consultation route must have rate limiter');
    assert.ok(trackingRoute && trackingRoute.handlers >= 2, 'customer-view route must have rate limiter');

    let capturedWhere = null;
    stubProp(prisma.orders, 'findFirst', async ({ where }) => {
      capturedWhere = where;
      if (where.tracking_token === 'NEX-482913') return null;
      return {
        id: 10n,
        order_code: 'NEX-482913',
        tracking_token: 'tok_secret_random_43',
        agreed_price: 2500000n,
        status: 'IN_TRANSIT',
        is_closed: false,
        order_type: 'Import',
        receiver_name: 'Công ty ABC',
        receiver_phone: '0912345678',
        customers: {
          company_name: 'Công ty ABC',
          tax_code: '0101234567',
          email: 'abc@company.vn',
        },
        locations_orders_pickup_location_idTolocations: { address: 'Nội Bài, Hà Nội' },
        locations_orders_delivery_location_idTolocations: { address: 'Bắc Ninh' },
        users_orders_responsible_dispatcher_idTousers: { full_name: 'ĐPV Lan', phone: '0988000111' },
        order_cargos: [{ cargo_name: 'Linh kiện', quantity: 2, actual_weight_kg: 500, chargeable_weight_kg: 500 }],
        order_notes: [{ note: '[META_JSON]{"customer_tax_code":"0101234567","eta":"2026-11-29 18:00"}' }],
        vendors: null,
      };
    });
    stubProp(prisma.trip_stops, 'findMany', async () => []);
    stubProp(prisma.compensation_claims, 'findMany', async () => []);
    stubProp(prisma.delivery_evidences, 'findMany', async () => [
      { id: 1n, type: 'SEAL', file_link: 'https://cloudinary.example/seal.jpg' },
      { id: 2n, type: 'POD', file_link: 'https://cloudinary.example/pod.jpg' },
    ]);
    stubProp(claimService, 'getOrderClaimsForTracking', async () => ({
      claims: [],
      can_submit_claim: false,
      claim_window_days: 14,
      claim_window_deadline: null,
      claim_window_expired: false,
    }));

    // Attempt predictable order_code -> rejected with 404 MSG20
    const resOrderCode = makeRes();
    await orderCustomerViewController.getOrderByToken(
      { params: { token: 'NEX-482913' }, query: {} },
      resOrderCode
    );
    assert.deepEqual(capturedWhere, { tracking_token: 'NEX-482913' });
    assert.equal(resOrderCode.statusCode, 404);
    assert.equal(resOrderCode.body.code, 'MSG20');

    // Valid token in tracking view -> no seal_image, pod_image, customer_tax_code, agreed_price
    const resTracking = makeRes();
    await orderCustomerViewController.getOrderByToken(
      { params: { token: 'tok_secret_random_43' }, query: { view: 'tracking' } },
      resTracking
    );
    assert.equal(resTracking.statusCode, 200);
    assert.equal(resTracking.body.order.seal_image, undefined);
    assert.equal(resTracking.body.order.pod_image, undefined);
    assert.equal(resTracking.body.order.customer_tax_code, undefined);
    assert.equal(resTracking.body.order.agreed_price, undefined);
    assert.equal(resTracking.body.order.contract_file_data, undefined);

    // Valid token in portal view -> includes agreed_price but NEVER seal_image or pod_image
    const resPortal = makeRes();
    await orderCustomerViewController.getOrderByToken(
      { params: { token: 'tok_secret_random_43' }, query: { view: 'portal' } },
      resPortal
    );
    assert.equal(resPortal.statusCode, 200);
    assert.equal(resPortal.body.order.agreed_price, 2500000);
    assert.equal(resPortal.body.order.seal_image, undefined);
    assert.equal(resPortal.body.order.pod_image, undefined);

    // scope=documents (trang nộp chứng từ poll định kỳ): bỏ truy vấn sự cố / bồi thường
    let extraQueries = 0;
    stubProp(prisma.trip_stops, 'findMany', async () => { extraQueries += 1; return []; });
    stubProp(claimService, 'getOrderClaimsForTracking', async () => { extraQueries += 1; return {}; });
    const resDocs = makeRes();
    await orderCustomerViewController.getOrderByToken(
      { params: { token: 'tok_secret_random_43' }, query: { view: 'portal', scope: 'documents' } },
      resDocs
    );
    assert.equal(resDocs.statusCode, 200);
    assert.equal(extraQueries, 0);
    assert.equal(resDocs.body.order.agreed_price, 2500000);
    assert.deepEqual(resDocs.body.order.claims, []);
  });

  it('CRIT-04: Contract upload and mapDbStatusToFe do NOT move to READY_FOR_PLANNING if docs are not approved (BR-08)', async () => {
    stubProp(prisma.orders, 'findFirst', async () => ({
      id: 77n,
      order_code: 'NEX-000077',
      status: 'CONFIRMED',
      document_status: 'PENDING_REVIEW',
      agreed_price: 3000000n,
      is_closed: false,
      signed_order_contract_file: null,
      order_notes: [{ content: '[META_JSON]:{"web_workflow":{"stage":"CUSTOMER_CONFIRMED"}}' }],
    }));
    stubProp(prisma.order_notes, 'findMany', async () => []);
    stubProp(prisma.order_notes, 'deleteMany', async () => ({ count: 0 }));
    stubProp(prisma.order_notes, 'create', async () => ({ id: 1n }));
    stubProp(prisma.order_notes, 'createMany', async () => ({ count: 1 }));
    stubProp(prisma, '$transaction', async (fn) => fn(prisma));

    let capturedUpdateData = null;
    stubProp(prisma.orders, 'update', async ({ data }) => {
      capturedUpdateData = data;
      return { id: 77n, status: data.status || 'CONFIRMED', ...data };
    });

    const res = makeRes();
    await orderContractInvoiceController.uploadContractFile(
      { params: { id: '77' }, body: { file_name: 'hop-dong-ky.pdf', file_size: '0.5 MB', file_url: 'https://res.cloudinary.com/demo/raw/upload/hop-dong-ky.pdf' } },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(capturedUpdateData.status, undefined);
    assert.equal(res.body.stage, 'CONTRACT_UPLOADED_PENDING_DOCS');
    assert.equal(res.body.status, 'CONFIRMED');

    const feStatusUnapproved = orderHelperService.mapDbStatusToFe(
      'CONFIRMED',
      { status: 'CONFIRMED', document_status: 'PENDING_REVIEW', ready_for_planning_at: null },
      { web_workflow: { stage: 'CONTRACT_SIGNED' } }
    );
    assert.equal(feStatusUnapproved, 'CONFIRMED');

    const feStatusApproved = orderHelperService.mapDbStatusToFe(
      'CONFIRMED',
      { status: 'CONFIRMED', document_status: 'APPROVED', ready_for_planning_at: null },
      { web_workflow: { stage: 'CONTRACT_SIGNED' } }
    );
    assert.equal(feStatusApproved, 'READY_FOR_PLANNING');
  });

  it('CRIT-06: AI PII sanitizer removes phone/email/MST & upload endpoint validates auth/token and BR-35 limits', async () => {
    const sanitized = aiService.sanitizePiiForAi(
      'Giao cho anh Nam sđt 0987.654.321, email nam@congty.vn, MST 0101234567 tại số 125 đường Láng'
    );
    assert.doesNotMatch(sanitized, /0987\.?654\.?321/);
    assert.doesNotMatch(sanitized, /nam@congty\.vn/);
    assert.doesNotMatch(sanitized, /0101234567/);

    // Upload guard rejects unauthenticated request without tracking_token
    const resNoAuth = makeRes();
    let nextCalled = false;
    await uploadRoutes.requireAuthOrTrackingToken(
      { cookies: {}, headers: {}, body: {} },
      resNoAuth,
      () => { nextCalled = true; }
    );
    assert.equal(nextCalled, false);
    assert.equal(resNoAuth.statusCode, 401);

    // Upload guard allows valid tracking_token
    stubProp(prisma.orders, 'findFirst', async ({ where }) =>
      where.tracking_token === 'valid_tok_123' ? { id: 5n, is_closed: false } : null
    );
    const resValidTok = makeRes();
    let guestReq = { cookies: {}, headers: {}, body: { tracking_token: 'valid_tok_123' } };
    await uploadRoutes.requireAuthOrTrackingToken(guestReq, resValidTok, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);
    assert.equal(guestReq.guestOrderId, 5n);

    // Upload format & 10MB validation (MSG07)
    const exeCheck = uploadController.validateDirectUploadPayload('data:application/x-msdownload;base64,TVqQ');
    assert.equal(exeCheck.valid, false);
    assert.equal(exeCheck.code, 'MSG07');

    const pdfCheck = uploadController.validateDirectUploadPayload('data:application/pdf;base64,JVBERi0xLjQ=');
    assert.equal(pdfCheck.valid, true);
  });

  it('CRIT-07: getOrderWorkload flags READY_FOR_PLANNING > 4h without trip and reassignOrder rejects closed/invalid targets', async () => {
    const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    let updateCalledInGet = false;

    stubProp(prisma.users, 'findMany', async () => [
      { id: 30n, username: 'disp1', full_name: 'ĐPV 1', role_id: 3n, status: 'ACTIVE' },
      { id: 31n, username: 'disp2', full_name: 'ĐPV 2', role_id: 3n, status: 'LOCKED' },
    ]);
    stubProp(prisma.orders, 'findMany', async () => [
      {
        id: 101n,
        order_code: 'NEX-101',
        status: 'READY_FOR_PLANNING',
        is_closed: false,
        document_status: 'APPROVED',
        responsible_dispatcher_id: 30n,
        ready_for_planning_at: sixHoursAgo,
        created_at: sixHoursAgo,
        updated_at: sixHoursAgo,
        _count: { trip_stops: 0 },
        users_orders_responsible_dispatcher_idTousers: { id: 30n, username: 'disp1', full_name: 'ĐPV 1' },
      },
      {
        id: 102n,
        order_code: 'NEX-102',
        status: 'DELIVERED',
        is_closed: true,
        document_status: 'APPROVED',
        responsible_dispatcher_id: 30n,
        created_at: sixHoursAgo,
        updated_at: sixHoursAgo,
        _count: { trip_stops: 2 },
        users_orders_responsible_dispatcher_idTousers: { id: 30n, username: 'disp1', full_name: 'ĐPV 1' },
      },
    ]);
    stubProp(prisma.system_settings, 'findMany', async () => []);
    stubProp(prisma.orders, 'update', async () => {
      updateCalledInGet = true;
      return {};
    });

    const resWorkload = makeRes();
    await oversightController.getOrderWorkload({}, resWorkload);
    assert.equal(resWorkload.statusCode, 200);
    assert.equal(updateCalledInGet, false, 'GET workload must never mutate orders');
    assert.equal(resWorkload.body.flagged_orders.length, 1);
    assert.equal(resWorkload.body.flagged_orders[0].order_code, 'NEX-101');
    assert.equal(resWorkload.body.orders[1].is_closed, true);

    // Reject closed order reassignment
    stubProp(prisma.orders, 'findUnique', async () => ({
      id: 102n,
      order_code: 'NEX-102',
      responsible_dispatcher_id: 30n,
      status: 'DELIVERED',
      is_closed: true,
    }));
    const resClosed = makeRes();
    await oversightController.reassignOrder(
      { params: { id: '102' }, body: { newDispatcherId: 32 }, user: { id: 2 } },
      resClosed
    );
    assert.equal(resClosed.statusCode, 400);

    // Reject locked dispatcher target
    stubProp(prisma.orders, 'findUnique', async () => ({
      id: 101n,
      order_code: 'NEX-101',
      responsible_dispatcher_id: 30n,
      status: 'READY_FOR_PLANNING',
      is_closed: false,
    }));
    stubProp(prisma.users, 'findUnique', async () => ({
      id: 31n,
      username: 'disp2',
      full_name: 'ĐPV 2',
      role_id: 3n,
      status: 'LOCKED',
    }));
    const resLockedDisp = makeRes();
    await oversightController.reassignOrder(
      { params: { id: '101' }, body: { newDispatcherId: 31 }, user: { id: 2 } },
      resLockedDisp
    );
    assert.equal(resLockedDisp.statusCode, 400);
  });
});
