// Lỗi đợt R3 (13/12): tạo đơn trực tiếp với tên khách dài, BigInt trong danh sách địa điểm,
// địa chỉ người gửi email. Không gọi DB thật: module phụ thuộc được stub trước khi nạp.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../config/prisma');

const makeRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.body = payload; return this; }
});

const freshRequire = (modPath) => {
  delete require.cache[require.resolve(modPath)];
  return require(modPath);
};

after(async () => { await prisma.$disconnect().catch(() => {}); });

const validDirectBody = (overrides = {}) => ({
  customer_name: 'Công ty TNHH Vận tải Thử Nghiệm',
  customer_phone: '0912345678',
  customer_email: 'khach.moi@congty-thunghiem.vn',
  is_new_customer: true,
  pickup_location_id: 1,
  delivery_location_id: 2,
  receiver_name: 'Nguyễn Văn Nhận',
  receiver_phone: '0987654321',
  cargo_name: 'Linh kiện điện tử',
  weight_kg: 500,
  agreed_price: 2000000,
  ...overrides
});

describe('BUG-R3-01 tạo đơn trực tiếp với tên khách dài', () => {
  const { validateDirectOrderInput } = require('../controllers/order/orderCreationHelper');

  it('tên khách 255 ký tự vẫn hợp lệ', () => {
    const r = validateDirectOrderInput(validDirectBody({ customer_name: 'A'.repeat(255) }));
    assert.equal(r.error, undefined);
  });

  it('tên người nhận quá 100 ký tự bị từ chối (cột DB chỉ 100)', () => {
    const r = validateDirectOrderInput(validDirectBody({ receiver_name: 'B'.repeat(101) }));
    assert.match(r.error, /tối đa 100 ký tự/);
  });

  it('contact_person được cắt còn 100 ký tự, company_name giữ đủ 255', async () => {
    const helper = require('../controllers/order/orderCreationHelper');
    const origResolve = helper.resolveOrderPickupAndDeliveryLocations;
    const origTx = prisma.$transaction;
    let createdCustomer = null;
    const STOP = Object.assign(new Error('stop-after-customer'), { statusCode: 418 });

    helper.resolveOrderPickupAndDeliveryLocations = async () => ({ pickupLocationId: 1, deliveryLocationId: 2 });
    prisma.$transaction = async (fn) => fn({
      customers: {
        findFirst: async () => null,
        create: async ({ data }) => { createdCustomer = data; throw STOP; }
      }
    });
    try {
      const { createDirectOrder } = freshRequire('../controllers/order/orderCreationController');
      const res = makeRes();
      const longName = 'C'.repeat(255);
      await createDirectOrder({ user: { id: 3 }, body: validDirectBody({ customer_name: longName }) }, res);

      assert.equal(res.statusCode, 418, JSON.stringify(res.body));
      assert.equal(createdCustomer.company_name.length, 255);
      assert.equal(createdCustomer.contact_person.length, 100);
    } finally {
      helper.resolveOrderPickupAndDeliveryLocations = origResolve;
      prisma.$transaction = origTx;
    }
  });
});

describe('BUG-R3-02 mapLocation không còn BigInt', () => {
  const { mapLocation } = require('../models/locationModel');

  it('bỏ quan hệ customers gốc, giữ customer đã chuyển số', () => {
    const out = mapLocation({
      id: 7n,
      customer_id: 5n,
      created_by: 3n,
      latitude: '21.0',
      longitude: '105.8',
      customers: { id: 5n, company_name: 'Cty A', tax_code: '0101234567' }
    });
    assert.doesNotThrow(() => JSON.stringify(out));
    assert.equal('customers' in out, false);
    assert.deepEqual(out.customer, { id: 5, company_name: 'Cty A', tax_code: '0101234567' });
    assert.equal(out.id, 7);
  });
});

describe('BUG-R3-007 địa chỉ người gửi email', () => {
  const ENV_KEYS = ['SMTP_FROM', 'SMTP_USER'];
  const withEnv = (vars, fn) => {
    const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
    ENV_KEYS.forEach((k) => { delete process.env[k]; });
    Object.assign(process.env, vars);
    try { return fn(); } finally {
      ENV_KEYS.forEach((k) => {
        if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
      });
    }
  };
  const { getFromAddress, getSystemEmail, DEFAULT_SYSTEM_EMAIL } = require('../services/email/emailTransporter');

  it('không có SMTP_FROM → dùng SMTP_USER', () => {
    withEnv({ SMTP_USER: 'mailer@x.vn' }, () => {
      assert.equal(getFromAddress('NEXLOG Logistics'), 'NEXLOG Logistics <mailer@x.vn>');
      assert.equal(getSystemEmail(), 'mailer@x.vn');
    });
  });

  it('SMTP_FROM được ưu tiên', () => {
    withEnv({ SMTP_FROM: 'NEXLOG <noreply@nexlog.vn>', SMTP_USER: 'mailer@x.vn' }, () => {
      assert.equal(getFromAddress(), 'NEXLOG <noreply@nexlog.vn>');
      assert.equal(getSystemEmail(), 'noreply@nexlog.vn');
    });
  });

  it('SMTP_USER bị chặn hoặc trống → email mặc định', () => {
    withEnv({ SMTP_USER: 'hchi50258@gmail.com' }, () => {
      assert.equal(getFromAddress('NEXLOG Logistics'), `NEXLOG Logistics <${DEFAULT_SYSTEM_EMAIL}>`);
    });
    withEnv({}, () => {
      assert.equal(getSystemEmail(), DEFAULT_SYSTEM_EMAIL);
    });
  });
});

describe('BUG-R3-008/009 quên mật khẩu khi không gửi được email', () => {
  const { sendPasswordResetEmail } = require('../services/email/emailOrderTemplates');

  it('không có SMTP thật → ném lỗi rõ ràng, không giả vờ đã gửi', async () => {
    await assert.rejects(
      sendPasswordResetEmail({ email: 'user@congty.vn', resetUrl: 'http://localhost:3000/reset-password?token=abc' }),
      /SMTP is not configured/
    );
  });

  const captureWarn = async (nodeEnv, fn) => {
    const origEnv = process.env.NODE_ENV;
    const origWarn = console.warn;
    const warned = [];
    process.env.NODE_ENV = nodeEnv;
    console.warn = (...args) => { warned.push(args.map(String).join(' ')); };
    try { await fn(); } finally {
      process.env.NODE_ENV = origEnv;
      console.warn = origWarn;
    }
    return warned;
  };
  const resetUrl = 'http://localhost:3000/reset-password?token=' + 'a'.repeat(64);

  it('chỉ ở dev mới in link đặt lại mật khẩu ra console', async () => {
    const devWarn = await captureWarn('development', () =>
      assert.rejects(sendPasswordResetEmail({ email: 'user@congty.vn', resetUrl }), /SMTP is not configured/));
    assert.ok(devWarn.some((l) => l.includes(resetUrl)));

    for (const env of ['production', 'test']) {
      const warned = await captureWarn(env, () =>
        assert.rejects(sendPasswordResetEmail({ email: 'user@congty.vn', resetUrl }), /SMTP is not configured/));
      assert.equal(warned.some((l) => l.includes('token=')), false, `không được in token ở ${env}`);
    }
  });

  it('API vẫn trả thông báo chung, lỗi gửi mail chỉ được ghi log', async () => {
    const userModel = require('../models/userModel');
    const origFind = userModel.findUserByEmail;
    const origCreate = userModel.createPasswordResetToken;
    const origSettings = prisma.system_settings.findMany;
    const origError = console.error;
    const logged = [];
    let tokenSaved = false;

    userModel.findUserByEmail = async () => ({ id: 9n, email: 'user@congty.vn', full_name: 'User', status: 'ACTIVE' });
    userModel.createPasswordResetToken = async () => { tokenSaved = true; };
    prisma.system_settings.findMany = async () => [];
    console.error = (...args) => { logged.push(args.map(String).join(' ')); };
    try {
      const authService = freshRequire('../services/authService');
      const result = await authService.requestPasswordReset('User@CongTy.vn', 'req-1');
      assert.equal(result.message, 'Nếu email có trong hệ thống, link đặt lại mật khẩu đã được gửi.');
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(tokenSaved, true);
      assert.ok(logged.some((l) => l.includes('[forgotPassword:req-1] Reset email dispatch failed')));
    } finally {
      userModel.findUserByEmail = origFind;
      userModel.createPasswordResetToken = origCreate;
      prisma.system_settings.findMany = origSettings;
      console.error = origError;
    }
  });
});

describe('BUG-R3-010 (UTC-LC-040) cập nhật geofence_radius_m trên địa điểm', () => {
  it('updateLocation map geofence_radius_m, lat, lng, contact_name, contact_phone', async () => {
    const locationModel = require('../models/locationModel');
    const origUpdate = locationModel.update;
    let capturedId = null;
    let capturedData = null;

    locationModel.update = async (id, data) => {
      capturedId = id;
      capturedData = data;
      return { id, ...data };
    };
    try {
      const locationService = freshRequire('../services/locationService');
      await locationService.updateLocation('LOC-005', {
        geofence_radius_m: '120',
        lat: '21.1',
        lng: '105.9',
        contact_name: 'An',
        contact_phone: '0912345678'
      });
      assert.equal(capturedId, 5);
      assert.deepEqual(capturedData, {
        geofence_radius: 120,
        latitude: 21.1,
        longitude: 105.9,
        contact_name: 'An',
        contact_phone: '0912345678'
      });
    } finally {
      locationModel.update = origUpdate;
    }
  });

  it('createLocation cũng đọc geofence_radius_m', async () => {
    const locationModel = require('../models/locationModel');
    const origCreate = locationModel.create;
    let capturedData = null;

    locationModel.create = async (data) => {
      capturedData = data;
      return { id: 1, ...data };
    };
    try {
      const locationService = freshRequire('../services/locationService');
      await locationService.createLocation({
        name: 'Kho Bắc Ninh',
        address: 'Số 10 Đường YP6, Yên Phong, Bắc Ninh',
        lat: '21.1',
        lng: '105.9',
        geofence_radius_m: '150'
      }, 3);
      assert.equal(capturedData.geofence_radius, 150);
    } finally {
      locationModel.create = origCreate;
    }
  });
});

describe('BUG-R3-011 & BUG-R3-012 (UTC-CT-015/016) cancellation tiers và người ký hợp đồng', () => {
  const { formatContract } = require('../services/customerService');

  it('formatContract hiển thị tier phạt 50% từ hours_before/penalty_percent và từ cột DB hours_from/hours_to/fee_percent', () => {
    const out1 = formatContract({
      id: 1,
      contract_number: 'HD-01',
      contract_cancellation_tiers: [{ hours_before: 4, penalty_percent: 50 }]
    });
    assert.match(out1.cancellation_tiers, /50%/);
    assert.doesNotMatch(out1.cancellation_tiers, /30%/);

    const out2 = formatContract({
      id: 2,
      contract_number: 'HD-02',
      contract_cancellation_tiers: [{ hours_from: 0, hours_to: 4, fee_percent: 50 }]
    });
    assert.match(out2.cancellation_tiers, /50%/);
    assert.match(out2.cancellation_tiers, /0-4h/);
  });

  it('formatContract lấy signed_by theo người tạo hợp đồng', () => {
    const out = formatContract({
      id: 3,
      contract_number: 'HD-03',
      created_by: 3,
      users: { full_name: 'Nguyễn Văn A' }
    });
    assert.ok(out.signed_by.includes('Nguyễn Văn A'));
  });

  it('customerModel.findAllContracts include users và contract_cancellation_tiers không còn BigInt', async () => {
    const origFindMany = prisma.transport_contracts.findMany;
    let capturedArgs = null;
    prisma.transport_contracts.findMany = async (args) => {
      capturedArgs = args;
      return [{
        id: 10n,
        contract_number: 'HD-10',
        customer_id: 2n,
        vendor_id: null,
        created_by: 3n,
        waiting_fee_rate: 150000n,
        liability_cap: 200000000n,
        customers: { id: 2n, company_name: 'ADTEK', tax_code: '0101', email: 'a@b.vn' },
        vendors: null,
        users: { id: 3n, full_name: 'Nguyễn Văn A' },
        contract_cancellation_tiers: [{ id: 1n, contract_id: 10n, hours_from: 0, hours_to: 4, fee_percent: '50' }]
      }];
    };
    try {
      const customerModel = freshRequire('../models/customerModel');
      const rows = await customerModel.findAllContracts();
      assert.ok(capturedArgs.include.users);
      assert.ok(capturedArgs.include.contract_cancellation_tiers);
      assert.doesNotThrow(() => JSON.stringify(rows));
      assert.equal(rows[0].users.full_name, 'Nguyễn Văn A');
      assert.equal(rows[0].contract_cancellation_tiers[0].penalty_percent, 50);
    } finally {
      prisma.transport_contracts.findMany = origFindMany;
    }
  });
});

describe('BUG-R3-013 (UTC-CT-025) giá trị mặc định khi tạo hợp đồng', () => {
  it('chuỗi rỗng / không hợp lệ rơi về mặc định free_waiting=60, waiting_fee=150000, liability_cap=200000000', async () => {
    const customerModel = require('../models/customerModel');
    const origCreate = customerModel.createContract;
    let captured = null;
    customerModel.createContract = async (data) => {
      captured = data;
      return { id: 1, ...data };
    };
    try {
      const customerService = freshRequire('../services/customerService');
      await customerService.createContract({
        partner_id: 1,
        free_waiting_mins: 'abc',
        waiting_fee_per_hour: '',
        liability_cap_vnd: null
      });
      assert.equal(captured.free_waiting_time, 60);
      assert.equal(captured.waiting_fee_rate, 150000);
      assert.equal(captured.liability_cap, 200000000);
    } finally {
      customerModel.createContract = origCreate;
    }
  });

  it('phí chờ âm vẫn bị từ chối với 400', async () => {
    const customerService = require('../services/customerService');
    await assert.rejects(
      customerService.createContract({ partner_id: 1, waiting_fee_per_hour: -50000 }),
      (err) => err.statusCode === 400 && /Phí chờ không hợp lệ/.test(err.message)
    );
  });
});

describe('BUG-R3-014 (UTC-CT-035) createContract trả 500 ẩn chi tiết lỗi DB', () => {
  it('lỗi DB bất ngờ trả HTTP 500 Internal Server Error và không lộ err.message', async () => {
    const customerService = require('../services/customerService');
    const origCreate = customerService.createContract;
    const origError = console.error;
    customerService.createContract = async () => {
      throw new Error('P2002 database connection failed on secret_host');
    };
    console.error = () => {};
    try {
      const contractController = freshRequire('../controllers/contract/contractController');
      const res = makeRes();
      await contractController.createContract({ body: { partner_id: 1 } }, res);
      assert.equal(res.statusCode, 500);
      assert.deepEqual(res.body, { message: 'Internal Server Error' });
    } finally {
      customerService.createContract = origCreate;
      console.error = origError;
    }
  });
});

describe('BUG-R3-015 (UTC-TR-018) formatTrip trả total_weight = 0 khi chưa có đơn', () => {
  const { formatTrip } = require('../services/trip/tripFormatter');

  it('chuyến không có stops/orders trả total_weight = 0 thay vì null', () => {
    const formatted = formatTrip({
      id: 99,
      trip_code: 'TRIP-0099',
      status: 'Assigned',
      stops: [],
      trip_trucks: [],
      trip_drivers: []
    });
    assert.equal(formatted.total_weight, 0);
  });
});

describe('BUG-R3-016 (UTC-TR-033) createTrip từ chối khi thiếu planned_distance / planned_duration', () => {
  it('không còn dùng 65.6 km / 97 min mặc định mà ném lỗi 400', async () => {
    const tripModel = require('../models/tripModel');
    const leaveModel = require('../models/leaveModel');
    const origFindOrder = tripModel.findOrderByCodeOrId;
    const origTruckFind = prisma.trucks.findUnique;
    const origTripTrucksFind = prisma.trip_trucks.findMany;
    const origDriverFind = prisma.driver_profiles.findUnique;
    const origTripDriversFind = prisma.trip_drivers.findMany;
    const origShiftsFind = prisma.driver_shifts.findMany;
    const origLeaves = leaveModel.getLeaveRequests;

    tripModel.findOrderByCodeOrId = async () => ({
      id: 1,
      order_code: 'ORD-001',
      status: 'READY_FOR_PLANNING',
      customer_id: 1,
      order_cargos: [{ actual_weight_kg: 500 }]
    });
    prisma.trucks.findUnique = async () => ({
      id: 1n,
      plate_number: '29H-123.45',
      status: 'Available',
      allowed_payload: 2500,
      required_license_class: 'B2'
    });
    prisma.trip_trucks.findMany = async () => [];
    prisma.driver_profiles.findUnique = async () => ({
      id: 1n,
      status: 'Available',
      license_class: 'C',
      license_expiry: '2030-12-31',
      users: { status: 'ACTIVE', full_name: 'Tài xế A' }
    });
    prisma.trip_drivers.findMany = async () => [];
    prisma.driver_shifts.findMany = async () => [];
    leaveModel.getLeaveRequests = async () => [];

    try {
      const tripService = freshRequire('../services/tripService');
      await assert.rejects(
        tripService.createTrip({ order_id: 1, truck_id: 1, driver_id: 1 }, 3),
        (err) => err.statusCode === 400 && /planned_distance/.test(err.message)
      );
      await assert.rejects(
        tripService.createTrip({ order_id: 1, truck_id: 1, driver_id: 1, planned_distance: 45 }, 3),
        (err) => err.statusCode === 400 && /planned_duration/.test(err.message)
      );
    } finally {
      tripModel.findOrderByCodeOrId = origFindOrder;
      prisma.trucks.findUnique = origTruckFind;
      prisma.trip_trucks.findMany = origTripTrucksFind;
      prisma.driver_profiles.findUnique = origDriverFind;
      prisma.trip_drivers.findMany = origTripDriversFind;
      prisma.driver_shifts.findMany = origShiftsFind;
      leaveModel.getLeaveRequests = origLeaves;
    }
  });
});

describe('BUG-R3-059 & BUG-R3-060 (UTC-WL-012 / RA-005 guard) Order Workload và Reassign', () => {
  it('getOrderWorkload trả summary.active_dispatchers đếm đúng ĐPV đang ACTIVE', async () => {
    const accountingService = require('../services/oversight/accountingConfirmationService');
    const origUsersFind = prisma.users.findMany;
    const origOrdersFind = prisma.orders.findMany;
    const origSettingsFind = prisma.system_settings.findMany;
    const origAccounting = accountingService.getAccountingOverview;

    prisma.users.findMany = async () => [
      { id: 3n, username: 'disp1', full_name: 'ĐPV 1', email: 'd1@x.vn', phone: '0901', role_id: 3n, status: 'ACTIVE' },
      { id: 4n, username: 'disp2', full_name: 'ĐPV 2', email: 'd2@x.vn', phone: '0902', role_id: 3n, status: 'LOCKED' }
    ];
    prisma.orders.findMany = async () => [];
    prisma.system_settings.findMany = async () => [];
    accountingService.getAccountingOverview = async () => null;
    try {
      const oversightController = freshRequire('../controllers/oversight/oversightController');
      const res = makeRes();
      await oversightController.getOrderWorkload({}, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.dispatchers.length, 2);
      assert.equal(res.body.summary.total_dispatchers, 2);
      assert.equal(res.body.summary.active_dispatchers, 1);
    } finally {
      prisma.users.findMany = origUsersFind;
      prisma.orders.findMany = origOrdersFind;
      prisma.system_settings.findMany = origSettingsFind;
      accountingService.getAccountingOverview = origAccounting;
    }
  });

  it('reassignOrder trả 404 khi params.id không phải số hợp lệ', async () => {
    const oversightController = require('../controllers/oversight/oversightController');
    const res = makeRes();
    await oversightController.reassignOrder({
      params: { id: 'not-a-number' },
      body: { newDispatcherId: 4, reason: 'Điều chuyển giảm tải' },
      user: { id: 2 }
    }, res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.message, 'Không tìm thấy đơn hàng cần điều chuyển.');
  });
});

describe('BUG-R3-065 & BUG-R3-066 (UTC-DR-002 / DR-010) validate createDriver', () => {
  const fleetDriverVendorController = require('../controllers/fleet/fleetDriverVendorController');

  it('cả full_name và phone đều rỗng trả 400 "Họ tên và số điện thoại là bắt buộc."', async () => {
    const res = makeRes();
    await fleetDriverVendorController.createDriver({ body: { full_name: '', phone: '' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Họ tên và số điện thoại là bắt buộc.');
  });

  it('password vượt quá 72 byte UTF-8 trả 400 "Mật khẩu không được vượt quá 72 byte." trước khi truy vấn DB', async () => {
    const res = makeRes();
    await fleetDriverVendorController.createDriver({
      body: {
        full_name: 'Nguyễn Văn A',
        phone: '0912345678',
        password: 'ê'.repeat(80)
      }
    }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Mật khẩu không được vượt quá 72 byte.');
  });
});

describe('BUG-R3-070 (UTC-SH-007) chặn giờ kết thúc trước giờ bắt đầu khi không phải ca qua đêm hợp lệ', () => {
  it('start 08:00 - end 06:00 bị từ chối 400; ca qua đêm 22:00 - 06:00 vẫn được chấp nhận', async () => {
    const driverModel = require('../models/driverModel');
    const origFindDriver = prisma.driver_profiles.findUnique;
    const origCheckOverlap = driverModel.checkShiftOverlap;
    const origInsert = driverModel.insertShiftRecord;
    const origDaily = driverModel.calculateDriverDailyHours;
    const origWeekly = driverModel.calculateDriverWeeklyHours;
    let insertCalled = 0;

    prisma.driver_profiles.findUnique = async () => ({
      id: 1n,
      status: 'ACTIVE',
      users: { status: 'ACTIVE' }
    });
    driverModel.checkShiftOverlap = async () => false;
    driverModel.insertShiftRecord = async (payload) => {
      insertCalled += 1;
      return { id: 100, ...payload };
    };
    driverModel.calculateDriverDailyHours = async () => 8;
    driverModel.calculateDriverWeeklyHours = async () => 8;

    try {
      const fleetService = freshRequire('../services/fleetService');
      await assert.rejects(
        fleetService.createShift({
          driver_id: 1,
          date: '2026-12-20',
          start_time: '08:00',
          end_time: '06:00',
          creatorId: 2
        }),
        (err) => err.statusCode === 400 && /Giờ kết thúc phải sau giờ bắt đầu/.test(err.message)
      );
      assert.equal(insertCalled, 0);

      const nightRes = await fleetService.createShift({
        driver_id: 1,
        date: '2026-12-20',
        start_time: '22:00',
        end_time: '06:00',
        creatorId: 2
      });
      assert.equal(insertCalled, 1);
      assert.ok(nightRes.shift);
      assert.match(nightRes.shift.end_time, /^2026-12-21T06:00:00\+07:00$/);
    } finally {
      prisma.driver_profiles.findUnique = origFindDriver;
      driverModel.checkShiftOverlap = origCheckOverlap;
      driverModel.insertShiftRecord = origInsert;
      driverModel.calculateDriverDailyHours = origDaily;
      driverModel.calculateDriverWeeklyHours = origWeekly;
    }
  });
});

describe('BUG-R3-073 & BUG-R3-074 (UTC-MI-011/012) chặn sớm validate REJECT ở decideIncidentCompensation', () => {
  const incidentReviewController = require('../controllers/incident/incidentReviewController');

  it('REJECT thiếu rejection_reason trả 400 đúng thông báo trước khi đụng DB/claim', async () => {
    const res = makeRes();
    await incidentReviewController.decideIncidentCompensation({
      params: { id: '1' },
      body: { action: 'REJECT', rejection_reason: '', contract_clause_ref: 'Điều 8' },
      user: { id: 2 }
    }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Bắt buộc nhập lý do chi tiết khi từ chối bồi thường.');
  });

  it('REJECT thiếu contract_clause_ref trả 400 đúng thông báo trước khi đụng DB/claim', async () => {
    const res = makeRes();
    await incidentReviewController.decideIncidentCompensation({
      params: { id: '1' },
      body: { action: 'REJECT', rejection_reason: 'Lỗi do khách', contract_clause_ref: '' },
      user: { id: 2 }
    }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.message, 'Bắt buộc viện dẫn điều khoản hợp đồng áp dụng khi từ chối bồi thường.');
  });
});

describe('BUG-R3-082 (UTC-TC-005) chuẩn hóa contract_type ở getContracts', () => {
  it('contract_type rỗng hoặc không hợp lệ fallback về VENDOR / CUSTOMER theo vendor_id', async () => {
    const origFindMany = prisma.transport_contracts.findMany;
    prisma.transport_contracts.findMany = async () => [
      {
        id: 1n,
        contract_number: 'HD-V1',
        contract_type: '68a852fd7138cd7393b0',
        vendor_id: 5n,
        customer_id: null,
        valid_from: new Date('2026-01-01'),
        valid_to: new Date('2026-12-31'),
        status: 'ACTIVE',
        vendors: { id: 5n, company_name: 'Nhà xe A' },
        customers: null
      },
      {
        id: 2n,
        contract_number: 'HD-C1',
        contract_type: 'Customer',
        vendor_id: null,
        customer_id: 9n,
        valid_from: new Date('2026-01-01'),
        valid_to: new Date('2026-12-31'),
        status: 'ACTIVE',
        vendors: null,
        customers: { id: 9n, company_name: 'Khách B' }
      }
    ];
    try {
      const contractController = freshRequire('../controllers/contract/contractController');
      const res = makeRes();
      await contractController.getContracts({}, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.contracts[0].contract_type, 'VENDOR');
      assert.equal(res.body.contracts[1].contract_type, 'CUSTOMER');
    } finally {
      prisma.transport_contracts.findMany = origFindMany;
    }
  });
});
