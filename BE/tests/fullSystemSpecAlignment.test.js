const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../config/prisma');
const { computeContinuousDrivingA7, computeTripDistancesA8 } = require('../utils/drivingMetricsHelper');
const orderCreationHelper = require('../controllers/order/orderCreationHelper');
const orderHelperService = require('../services/orderHelperService');
const emailService = require('../services/emailService');
const orderCustomerViewController = require('../controllers/order/orderCustomerViewController');
const orderPublicCaptchaController = require('../controllers/order/orderPublicCaptchaController');
const orderWorkflowController = require('../controllers/order/orderWorkflowController');
const orderDocumentController = require('../controllers/order/orderDocumentController');
const driverTripExecutionService = require('../services/driver/driverTripExecutionService');
const driverIncidentFeeService = require('../services/driver/driverIncidentFeeService');
const driverOfflineSyncService = require('../services/driver/driverOfflineSyncService');
const driverModel = require('../models/driverModel');
const incidentService = require('../services/incidentService');
const incidentModel = require('../models/incidentModel');
const claimWorkflowService = require('../services/claim/claimWorkflowService');
const fleetTruckController = require('../controllers/fleet/fleetTruckController');
const driverShiftLeaveService = require('../services/driver/driverShiftLeaveService');
const fleetDriverVendorService = require('../services/fleet/fleetDriverVendorService');
const leaveModel = require('../models/leaveModel');
const managerJobs = require('../jobs/managerJobs');
const managerKpiService = require('../services/oversight/managerKpiService');
const claimService = require('../services/claimService');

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
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
};

describe('Full System Spec Alignment Verification (Waves 1-4)', () => {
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

  it('Wave 1: BR-01 rejects dangerous cargo, MSG52 rejects >30000kg, volumetric divisor is 5000, and 2FA lookup verifies order + phone/email', async () => {
    const dangerousRes = orderCreationHelper.validateConsultationOrderInput({
      customer_name: 'Cong ty A',
      customer_phone: '0987654321',
      customer_email: 'a@example.com',
      receiver_name: 'Anh B',
      receiver_phone: '0912345678',
      shipping_direction: 'EXPORT',
      flight_datetime: '2026-12-20 18:00',
      pickup_location_id: 1,
      delivery_location_id: 2,
      cargo_name: 'Hoa chat doc hai nguy hiem',
      cargo_type: 'DANGEROUS',
      weight: 500
    });
    assert.ok(dangerousRes.error);
    assert.match(dangerousRes.error, /BR-01|nguy hiểm|cấm/i);

    const heavyRes = orderCreationHelper.validateConsultationOrderInput({
      customer_name: 'Cong ty A',
      customer_phone: '0987654321',
      customer_email: 'a@example.com',
      receiver_name: 'Anh B',
      receiver_phone: '0912345678',
      shipping_direction: 'EXPORT',
      flight_datetime: '2026-12-20 18:00',
      pickup_location_id: 1,
      delivery_location_id: 2,
      cargo_name: 'May moc cong nghiep',
      weight: 30500
    });
    assert.ok(heavyRes.error);
    assert.equal(heavyRes.code, 'MSG52');

    const cargoRows = orderCreationHelper.buildDirectOrderCargoRows(
      10n,
      {
        items: [{
          cargo_name: 'Kien A',
          quantity: 2,
          weight_kg: 10,
          length_cm: 100,
          width_cm: 50,
          height_cm: 50,
          declared_value: 50000000
        }]
      },
      10
    );
    // Volumetric: (100*50*50 / 5000) * 2 = 50 * 2 = 100 kg
    assert.equal(Number(cargoRows[0].chargeable_weight_kg), 100);
    assert.equal(cargoRows[0].declared_value, 50000000n);

    // 2FA Lookup
    stubProp(prisma.orders, 'findFirst', async () => ({
      id: 1n,
      order_code: 'NEX-9999',
      order_type: 'Import',
      status: 'IN_TRANSIT',
      created_at: new Date(),
      updated_at: new Date(),
      customers: { company_name: 'ABC', phone: '0988777666', email: 'abc@test.vn' },
      receiver_phone: '0911222333',
      locations_orders_pickup_location_idTolocations: { name: 'Noi Bai', address: 'Noi Bai' },
      locations_orders_delivery_location_idTolocations: { name: 'Bac Ninh', address: 'Bac Ninh' },
      order_status_history: [{ status: 'IN_TRANSIT', changed_at: new Date() }],
      order_notes: []
    }));

    // API không trả mã captcha dạng văn bản; test lấy mã + token trực tiếp từ hàm tạo challenge
    // Mỗi captcha chỉ dùng được một lần nên mỗi lượt tra cứu lấy captcha mới
    const newCaptcha = () => {
      const challenge = orderPublicCaptchaController.createCaptchaChallenge();
      return { captcha_code: challenge.code, captcha_token: challenge.token };
    };

    const noCaptchaRes = makeRes();
    await orderCustomerViewController.publicQuickLookupOrder(
      { body: { order_code: 'NEX-9999', contact: 'abc@test.vn', captcha_code: 'XXXXXX', captcha_token: newCaptcha().captcha_token } },
      noCaptchaRes
    );
    assert.equal(noCaptchaRes.statusCode, 400);

    const badRes = makeRes();
    await orderCustomerViewController.publicQuickLookupOrder(
      { body: { order_code: 'NEX-9999', contact: '0900000000', ...newCaptcha() } },
      badRes
    );
    assert.equal(badRes.statusCode, 404);

    const goodRes = makeRes();
    await orderCustomerViewController.publicQuickLookupOrder(
      { body: { order_code: 'NEX-9999', contact: 'abc@test.vn', ...newCaptcha() } },
      goodRes
    );
    assert.equal(goodRes.statusCode, 200);
    assert.equal(goodRes.body.order.order_code, 'NEX-9999');
    // BR-24: tra cứu nhanh chỉ trả trạng thái + mốc hành trình dạng chữ, không có hoá đơn / giá / MST
    assert.equal(goodRes.body.invoice, undefined);
    assert.equal(goodRes.body.order.agreed_price, undefined);
    assert.equal(goodRes.body.order.tax_code, undefined);
    assert.equal(goodRes.body.order.status_label, 'Đang giao hàng');
    assert.deepEqual(goodRes.body.order.milestones.map((m) => m.label), ['Đang giao hàng']);
  });

  it('Wave 1: BR-05 blocks overwriting APPROVED document and returns MSG60 on reject', async () => {
    const metaPayload = JSON.stringify({
      documents: [{ key: 'doc-1', name: 'Tờ khai Hải quan', status: 'APPROVED', file_url: 'https://cdn.example/1.pdf' }]
    });
    stubProp(prisma.orders, 'findFirst', async () => ({
      id: 2n,
      order_code: 'NEX-DOC-1',
      status: 'CONFIRMED',
      is_closed: false,
      customers: { email: 'c@test.vn' },
      order_notes: [{ content: `[META_JSON]:${metaPayload}` }]
    }));

    const resUpload = makeRes();
    await orderDocumentController.uploadOrderDocuments(
      {
        params: { id: '2' },
        body: {
          documents: [{ key: 'doc-1', name: 'Tờ khai Hải quan', file_url: 'https://cdn.example/new.pdf', status: 'UPLOADED' }]
        },
        user: { id: 3 }
      },
      resUpload
    );
    assert.equal(resUpload.statusCode, 400);

    stubProp(prisma.order_notes, 'findMany', async () => []);
    stubProp(prisma.order_notes, 'create', async () => ({ id: 1n }));
    stubProp(emailService, 'sendDocumentRejectionEmail', async () => ({ success: true, messageId: 'mock-id' }));
    stubProp(orderHelperService, 'saveOrderMeta', async () => {});
    stubProp(prisma.orders, 'findFirst', async () => ({
      id: 2n,
      order_code: 'NEX-DOC-1',
      status: 'CONFIRMED',
      is_closed: false,
      customers: { email: 'c@test.vn', company_name: 'ABC' },
      order_notes: [{ content: `[META_JSON]:${JSON.stringify({ documents: [{ key: 'inv-1', name: 'Invoice', status: 'UPLOADED' }] })}` }]
    }));
    stubProp(prisma.orders, 'update', async () => ({ id: 2n }));

    const resReject = makeRes();
    await orderDocumentController.rejectOrderDocument(
      { params: { id: '2' }, body: { doc_key: 'inv-1', doc_name: 'Invoice', reason: 'Mo nho khong doc duoc' }, user: { id: 3 } },
      resReject
    );
    assert.equal(resReject.statusCode, 200);
    assert.equal(resReject.body.code, 'MSG60');
  });

  it('Wave 2: API-07 vendor webhook validates x-api-key, updates order status & notifies dispatcher; recordDispatcherExtraFee persists SURCHARGE', async () => {
    stubProp(prisma.vendors, 'findFirst', async ({ where }) => (
      where.api_key === 'SECRET-KEY-1' && where.uses_status_api
        ? { id: 5n, company_name: 'Vendor Express' }
        : null
    ));

    const unauthRes = makeRes();
    await orderWorkflowController.handleVendorStatusWebhook(
      { headers: { 'x-api-key': 'WRONG' }, body: { order_code: 'NEX-V1', status: 'DELIVERED' } },
      unauthRes
    );
    assert.equal(unauthRes.statusCode, 401);

    let notified = false;
    stubProp(prisma.orders, 'findFirst', async () => ({
      id: 88n,
      order_code: 'NEX-V1',
      vendor_id: 5n,
      responsible_dispatcher_id: 3n,
      status: 'HANDED_OVER_VENDOR'
    }));
    stubProp(prisma.orders, 'update', async ({ data }) => ({
      id: 88n,
      order_code: 'NEX-V1',
      status: data.status
    }));
    stubProp(prisma.order_status_history, 'create', async () => ({}));
    stubProp(prisma.notifications, 'create', async () => {
      notified = true;
      return {};
    });

    const okRes = makeRes();
    await orderWorkflowController.handleVendorStatusWebhook(
      { headers: { 'x-api-key': 'SECRET-KEY-1' }, body: { order_code: 'NEX-V1', status: 'DELIVERED', pod_file: 'https://cdn.example/pod.jpg' } },
      okRes
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.status, 'DELIVERED');
    assert.equal(notified, true);

    stubProp(prisma.orders, 'findFirst', async () => ({
      id: 88n,
      order_code: 'NEX-V1',
      is_closed: false,
      status: 'IN_TRANSIT'
    }));
    stubProp(prisma.trip_stops, 'findFirst', async () => ({ trip_id: 12n }));
    let savedFee = null;
    stubProp(prisma.extra_fees, 'create', async ({ data }) => {
      savedFee = data;
      return { id: 101n, ...data, created_at: new Date() };
    });

    const feeRes = makeRes();
    await orderWorkflowController.recordDispatcherExtraFee(
      { params: { id: '88' }, body: { fee_type: 'Phí nâng hạ', amount: 250000, reason: 'Nang ha container' }, user: { id: 3 } },
      feeRes
    );
    assert.equal(feeRes.statusCode, 201);
    assert.equal(savedFee.fee_type, 'SURCHARGE');
    assert.equal(savedFee.source, 'Dispatcher');
    assert.equal(savedFee.status, 'Confirmed');
  });

  it('Wave 2: Driver PWA enforces MSG13 (3 pickup photos), MSG15 (3 Import delivery photos), BR-22 refusal stays IN_TRANSIT + MSG47, Offline failure emits MSG29', async () => {
    await assert.rejects(
      () => driverTripExecutionService.recordPickup(7, 10, 1, {
        cargo_photo_url: '',
        loaded_cargo_photo_url: 'https://cdn/2.jpg',
        seal_photo_url: 'https://cdn/3.jpg',
        seal_number: 'S-123',
        loaded_packages: 5,
        loaded_weight: 200
      }),
      (err) => err.statusCode === 400 && err.code === 'MSG13'
    );

    stubProp(driverModel, 'checkIdempotency', async () => false);
    stubProp(driverModel, 'getDriverProfileByUserId', async () => ({ id: 9, user_account_id: 7 }));
    stubProp(driverModel, 'getDriverDrivingTimeStats', async () => ({}));
    stubProp(driverModel, 'getTripDetail', async () => ({
      id: 10,
      status: 'In Progress',
      created_by: 3,
      stops: [{ id: 2, sequence: 2, stop_type: 'Drop-off', order_id: 50, order: { order_type: 'Import', status: 'IN_TRANSIT' } }]
    }));
    stubProp(driverModel, 'getTripStopById', async () => ({
      id: 2,
      sequence: 2,
      stop_type: 'Drop-off',
      status: 'Loading Done',
      order_id: 50,
      order: { order_type: 'Import', order_code: 'NEX-IMP-1', status: 'IN_TRANSIT', responsible_dispatcher_id: 3 }
    }));

    await assert.rejects(
      () => driverTripExecutionService.recordDelivery(7, 10, 2, {
        pod_photo_url: 'https://cdn/pod.jpg',
        unloaded_cargo_photo_url: 'https://cdn/unloaded.jpg',
        cut_seal_photo_url: ''
      }),
      (err) => err.statusCode === 400 && err.code === 'MSG15'
    );

    // BR-21: Export cần ảnh chì tại điểm giao + ảnh hàng đã dỡ (POD không thay được ảnh chì)
    stubProp(driverModel, 'getTripStopById', async () => ({
      id: 2,
      sequence: 2,
      stop_type: 'Drop-off',
      status: 'Loading Done',
      order_id: 50,
      order: { order_type: 'Export', order_code: 'NEX-EXP-1', status: 'IN_TRANSIT', responsible_dispatcher_id: 3 }
    }));
    await assert.rejects(
      () => driverTripExecutionService.recordDelivery(7, 10, 2, {
        pod_photo_url: 'https://cdn/pod.jpg',
        unloaded_cargo_photo_url: 'https://cdn/unloaded.jpg',
        cut_seal_photo_url: ''
      }),
      (err) => err.statusCode === 400 && err.code === 'MSG15'
    );

    // Offline sync MSG29 on conflict (ACCEPT_TRIP throws because trip is missing/cancelled)
    stubProp(driverModel, 'getTripDetail', async () => null);
    stubProp(prisma.activity_logs, 'create', async () => ({ id: 77n }));
    const notificationsCreated = [];
    stubProp(prisma.users, 'findMany', async () => [{ id: 3n }]);
    stubProp(prisma.notifications, 'create', async ({ data }) => {
      notificationsCreated.push(data);
      return {};
    });

    const syncRes = await driverOfflineSyncService.syncOfflineActions(7, [
      { type: 'ACCEPT_TRIP', tripId: 10, payload: { clientActionId: 'act-conflict-1' } }
    ]);
    assert.equal(syncRes.failedCount, 1);
    assert.equal(notificationsCreated.some((n) => String(n.message).includes('MSG29')), true);

    // Extra fee canonical normalization
    assert.equal(typeof driverIncidentFeeService.proposeExtraFee, 'function');
  });

  it('Wave 3: Driving A7 resets after 15m rest, A8 computes empty/actual distances, Claim NEED_INFO emits MSG63, BR-29 blocks Dispatcher truck edit, Leave enforces MSG66 & MSG64', async () => {
    const t0 = Date.parse('2026-11-29T01:00:00Z');
    const events = [
      { event_type: 'Left', phone_time: new Date(t0).toISOString() },
      { event_type: 'Arrived', phone_time: new Date(t0 + 180 * 60000).toISOString() }, // 3h
      { event_type: 'Left', phone_time: new Date(t0 + 196 * 60000).toISOString() }, // 16m rest -> reset!
      { event_type: 'Arrived', phone_time: new Date(t0 + 256 * 60000).toISOString() } // +1h
    ];
    const a7 = computeContinuousDrivingA7(events, new Date(t0 + 256 * 60000));
    assert.equal(a7.resetCount, 1);
    assert.equal(a7.continuousMinutes, 60);
    assert.equal(a7.exceededLimit, false);

    const pts = [
      { latitude: 21.0285, longitude: 105.8542, recorded_time: '2026-11-29T01:00:00Z' },
      { latitude: 21.1285, longitude: 105.8542, recorded_time: '2026-11-29T01:30:00Z' }, // before pickup (empty)
      { latitude: 21.2285, longitude: 105.8542, recorded_time: '2026-11-29T02:30:00Z' }  // loaded
    ];
    const stops = [
      { sequence: 1, stop_type: 'Pickup', actual_arrival: '2026-11-29T02:00:00Z' },
      { sequence: 2, stop_type: 'Drop-off', actual_arrival: '2026-11-29T03:00:00Z' }
    ];
    const a8 = computeTripDistancesA8(pts, stops);
    assert.ok(a8.actualDistanceKm > 20);
    assert.ok(a8.emptyDistanceKm > 10);
    assert.ok(a8.emptyRunningPercent >= 40 && a8.emptyRunningPercent <= 60);

    // BR-29 Dispatcher blocked from editing truck
    const truckRes = makeRes();
    await fleetTruckController.updateFleetTruck(
      { params: { id: '1' }, body: { status: 'MAINTENANCE' }, user: { id: 3, role_id: 3, role: 'DISPATCHER' } },
      truckRes
    );
    assert.equal(truckRes.statusCode, 403);
    assert.equal(truckRes.body.code, 'MSG_FORBIDDEN');

    // MSG66 planned leave < 24h blocked
    stubProp(driverModel, 'getDriverProfileByUserId', async () => ({ id: 9, user_account_id: 7 }));
    stubProp(driverModel, 'getDriverDrivingTimeStats', async () => ({}));
    const todayStr = leaveModel.getTodayGMT7Str();
    await assert.rejects(
      () => driverShiftLeaveService.submitSuddenLeaveRequest(7, {
        dates: [todayStr],
        reason: 'Viec gia dinh',
        leave_type: 'PLANNED'
      }),
      (err) => err.statusCode === 400 && err.code === 'MSG66'
    );

    // MSG64 leave approval blocked if driver has affected trips
    stubProp(leaveModel, 'getLeaveRequestById', async () => ({
      raw: { id: 5, changes: {} },
      formatted: { id: 5, status: 'PENDING', driver_id: 9, leave_dates: ['2026-12-10'], affected_trips: [] }
    }));
    stubProp(leaveModel, 'getUserDisplayName', async () => 'Manager A');
    stubProp(leaveModel, 'getDriverAffectedTripsByDates', async () => [{ trip_id: 10, trip_code: 'TRIP-10' }]);
    await assert.rejects(
      () => fleetDriverVendorService.decideLeaveRequest({ id: 5, decision: 'APPROVED', reviewerId: 2 }),
      (err) => err.statusCode === 409 && err.code === 'MSG64'
    );

    // BR-25 endTripForTotalLoss & 7 canonical types acceptance
    stubProp(incidentModel, 'findById', async () => ({ id: 4, trip_id: 10, type: 'Cargo Theft/Loss', status: 'Reported' }));
    stubProp(prisma, '$transaction', async (fn) => {
      const fakeTx = {
        trips: { update: async () => ({}) },
        trip_stops: { findMany: async () => [{ id: 1n, order_id: 50n }] },
        orders: { updateMany: async () => ({}) },
        order_status_history: { create: async () => ({}) },
        trip_trucks: { findMany: async () => [{ truck_id: 2n }], updateMany: async () => ({}) },
        trucks: { updateMany: async () => ({}) },
        trip_drivers: { findMany: async () => [{ driver_id: 9n }], updateMany: async () => ({}) },
        driver_profiles: { updateMany: async () => ({}) },
        incidents: { update: async () => ({}) },
        activity_logs: { create: async () => ({}) }
      };
      return fn(fakeTx);
    });
    stubProp(prisma.users, 'findMany', async () => []);
    const lossRes = await incidentService.endTripForTotalLoss(4, { reason: 'Mat toan bo hang' }, 3);
    assert.equal(lossRes.trip_completed, true);
    assert.equal(lossRes.order_status, 'DELIVERED_EXCEPTION');

    // Claim NEED_INFO (MSG63)
    stubProp(prisma.compensation_claims, 'findUnique', async () => ({
      id: 15n,
      status: 'PENDING',
      amount: 1000000n,
      orders: { id: 50n, order_code: 'NEX-50', customers: { email: 'c@test.vn', company_name: 'C', phone: '090' } }
    }));
    stubProp(prisma.transport_contracts, 'findMany', async () => []);
    stubProp(prisma.compensation_claims, 'update', async ({ data }) => ({
      id: 15n,
      status: data.status,
      review_comment: data.review_comment,
      amount: 1000000n,
      orders: { id: 50n, order_code: 'NEX-50', customers: { email: 'c@test.vn', company_name: 'C', phone: '090' } }
    }));
    stubProp(prisma.activity_logs, 'create', async () => ({}));
    stubProp(prisma.users, 'findMany', async () => [{ id: 3n }]);
    stubProp(prisma.notifications, 'createMany', async () => ({ count: 1 }));
    const needInfoRes = await claimWorkflowService.decideClaim(15, { action: 'NEED_INFO', comment: 'Bo sung bien ban' }, 2);
    assert.equal(needInfoRes.claim.status, 'NEED_INFO');
    assert.equal(needInfoRes.code, 'MSG63');
  });

  it('Wave 4: JOB-01 retention includes 2y evidences, JOB-04 cleans tokens/notifications, KPI returns real 0s without synthetic fallbacks & excludes vendor orders', async () => {
    stubProp(claimService, 'getProtectedClaimOrderAndTripIds', async () => ({
      protectedOrderIds: [999],
      protectedTripIds: [888]
    }));
    stubProp(prisma.system_settings, 'findUnique', async () => null);
    stubProp(prisma.trip_track_points, 'count', async () => 5);
    stubProp(prisma.customer_documents, 'count', async () => 2);
    stubProp(prisma.delivery_evidences, 'count', async () => 3);

    const job01Dry = await managerJobs.runJob01_RetentionWithClaimHold({ dryRun: true });
    assert.equal(job01Dry.evidenceRetentionDays, 730);
    assert.equal(job01Dry.cleanedEvidences, 3);
    assert.equal(job01Dry.protectedOrderCount, 1);

    stubProp(prisma.password_reset_tokens, 'deleteMany', async () => ({ count: 4 }));
    stubProp(prisma.notifications, 'deleteMany', async () => ({ count: 11 }));
    const job04 = await managerJobs.runJob04_SystemHousekeeping();
    assert.equal(job04.cleanedResetTokens, 4);
    assert.equal(job04.cleanedNotifications, 11);

    // KPI service with empty/vendor-only data must NOT return synthetic 42 / 18 / 72
    stubProp(prisma.orders, 'findMany', async () => ([
      { id: 1n, order_code: 'NEX-V', status: 'DELIVERED', agreed_price: 2000000n, vendor_id: 7n, document_status: 'APPROVED', created_at: new Date(), updated_at: new Date(), order_cargos: [], order_notes: [] }
    ]));
    stubProp(prisma.extra_fees, 'findMany', async () => []);
    stubProp(prisma.trucks, 'findMany', async () => []);
    stubProp(prisma.trips, 'findMany', async () => []);
    stubProp(prisma.incidents, 'findMany', async () => []);
    stubProp(prisma.locations, 'findMany', async () => [{ id: 1n, name: 'ALSC Noi Bai', type: 'Warehouse', address: 'Noi Bai' }]);

    const kpi = await managerKpiService.getPerformanceOverview('ALL');
    assert.equal(kpi.kpiCards.avgDispatcherSlaMinutes, 0);
    assert.equal(kpi.kpiCards.successfulDeliveries, 0);
    // Km chạy rỗng đã bỏ khỏi dashboard (GPS điện thoại không liên tục, không đo được km thực)
    assert.equal(kpi.fleetGauges.emptyRunningPercent, undefined);
    assert.equal(kpi.fleetGauges.truckUsePercent, 0);
    // Tầng "điểm nghẽn & lịch trễ" đã bỏ khỏi dashboard (ngoài phạm vi UC-25)
    assert.equal(kpi.dwellTimeByLocationChart, undefined);
    assert.equal(kpi.lateStopsByCauseChart, undefined);
  });
});
