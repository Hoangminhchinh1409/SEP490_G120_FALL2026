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
