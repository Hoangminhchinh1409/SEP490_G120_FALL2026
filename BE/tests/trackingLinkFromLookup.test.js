const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const claimService = require('../services/claimService');
const emailService = require('../services/emailService');
const orderPublicCaptchaController = require('../controllers/order/orderPublicCaptchaController');
const orderCustomerViewController = require('../controllers/order/orderCustomerViewController');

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

const makeRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(data) { this.body = data; return this; }
});

const freshCaptcha = () => {
  const { code, token } = orderPublicCaptchaController.createCaptchaChallenge();
  return { captcha_code: code, captcha_token: token };
};

const TOKEN = 'TRK_secret_token_should_never_leak_123';

const deliveredOrder = (overrides = {}) => ({
  id: 7701n,
  order_code: 'NEX-7701',
  order_type: 'Import',
  status: 'DELIVERED',
  is_closed: true,
  receiver_phone: '0911222333',
  receiver_name: 'Người nhận',
  tracking_token: TOKEN,
  created_at: new Date(),
  updated_at: new Date(),
  vendor_id: null,
  vendors: null,
  customers: { phone: '0988777666', email: 'khachhang.abc@test.vn', company_name: 'ABC', contact_person: 'Anh A' },
  order_status_history: [{ status: 'DELIVERED', changed_at: new Date() }],
  order_notes: [],
  ...overrides
});

const openWindow = async () => ({
  claims: [],
  can_submit_claim: true,
  claim_window_days: 14,
  claim_window_deadline: new Date(Date.now() + 10 * 86400000).toISOString(),
  claim_window_expired: false
});

const lookup = async (contact = '0911222333') => {
  const res = makeRes();
  await orderCustomerViewController.publicQuickLookupOrder(
    { body: { order_code: 'NEX-7701', contact, ...freshCaptcha() } },
    res
  );
  return res;
};

describe('Tra cứu Home → gửi link theo dõi / khiếu nại qua email (G39)', () => {
  it('đơn đã giao, còn hạn: trả vé + email che bớt, KHÔNG trả token / link', async () => {
    stub(prisma.orders, 'findFirst', async () => deliveredOrder());
    stub(claimService, 'getOrderClaimsForTracking', openWindow);

    const res = await lookup();
    assert.equal(res.statusCode, 200);
    const link = res.body.order.claim_link;
    assert.equal(link.available, true);
    assert.equal(link.email_hint, 'kh**********c@test.vn');
    assert.ok(link.ticket);
    assert.equal(JSON.stringify(res.body).includes(TOKEN), false, 'không được lộ tracking token');
    assert.equal(JSON.stringify(res.body).includes('/t/'), false, 'không được trả link tracking');
  });

  it('đơn đang giao: không có claim_link và không đọc cửa sổ khiếu nại', async () => {
    stub(prisma.orders, 'findFirst', async () => deliveredOrder({ status: 'IN_TRANSIT', is_closed: false }));
    let called = false;
    stub(claimService, 'getOrderClaimsForTracking', async () => { called = true; return openWindow(); });

    const res = await lookup();
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.order.claim_link, null);
    assert.equal(called, false);
  });

  it('đơn không có email: báo NO_EMAIL, không cấp vé', async () => {
    stub(prisma.orders, 'findFirst', async () => deliveredOrder({ customers: { phone: '0988777666', email: null } }));
    stub(claimService, 'getOrderClaimsForTracking', openWindow);

    const res = await lookup();
    assert.deepEqual(res.body.order.claim_link, { available: false, reason: 'NO_EMAIL' });
  });

  it('gửi link: chỉ tới email đã lưu, link /t/{token}; chặn gửi lặp trong 2 phút; vé sai → 400', async () => {
    stub(prisma.orders, 'findFirst', async () => deliveredOrder());
    stub(prisma.orders, 'findUnique', async () => deliveredOrder());
    stub(claimService, 'getOrderClaimsForTracking', openWindow);
    stub(prisma.activity_logs, 'create', async () => ({ id: 1n }));
    const sent = [];
    stub(emailService, 'sendTrackingLinkEmail', async (args) => { sent.push(args); return { success: true }; });

    const badRes = makeRes();
    await orderCustomerViewController.sendTrackingLinkFromLookup({ body: { ticket: 'abc.def' } }, badRes);
    assert.equal(badRes.statusCode, 400);

    // Vé captcha (khác purpose) không dùng thay được
    const wrongPurposeRes = makeRes();
    await orderCustomerViewController.sendTrackingLinkFromLookup(
      { body: { ticket: freshCaptcha().captcha_token } },
      wrongPurposeRes
    );
    assert.equal(wrongPurposeRes.statusCode, 400);

    // Người tra cứu nhập email khác, link vẫn chỉ gửi tới email đã lưu
    const lookupRes = await lookup('0911222333');
    const { ticket } = lookupRes.body.order.claim_link;

    const okRes = makeRes();
    await orderCustomerViewController.sendTrackingLinkFromLookup({ body: { ticket } }, okRes);
    assert.equal(okRes.statusCode, 200);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].customerEmail, 'khachhang.abc@test.vn');
    assert.match(sent[0].trackingUrl, new RegExp(`/t/${TOKEN}$`));
    assert.equal(JSON.stringify(okRes.body).includes(TOKEN), false);
    // Email kèm đủ 5 mốc hành trình; lịch sử chỉ có DELIVERED nên các mốc trước coi như đã qua (không có giờ)
    assert.deepEqual(sent[0].timeline.map((t) => t.label), ["Đã nhận đơn", "Đã gán xe", "Đã lấy hàng", "Đang giao hàng", "Đã giao hàng"]);
    assert.ok(sent[0].timeline.every((t) => t.done));
    assert.equal(sent[0].timeline[0].time, null);
    assert.ok(sent[0].timeline[4].time);

    const againRes = makeRes();
    await orderCustomerViewController.sendTrackingLinkFromLookup({ body: { ticket } }, againRes);
    assert.equal(againRes.statusCode, 429);
    assert.equal(sent.length, 1);
  });
});

describe("Mốc hành trình công khai (tra cứu + email)", () => {
  const t = (status, min) => ({ status, changed_at: new Date(Date.UTC(2026, 11, 1, 12, min)) });

  it("gộp lần IN_TRANSIT lặp, lấy lần đầu làm mốc Đang giao hàng", () => {
    const ms = orderCustomerViewController.buildPublicMilestones([
      t("CONFIRMED", 0), t("ASSIGNED", 5), t("PICKED_UP", 10), t("IN_TRANSIT", 15), t("IN_TRANSIT", 40),
    ]);
    assert.deepEqual(ms.map((m) => m.label), ["Đã nhận đơn", "Đã gán xe", "Đã lấy hàng", "Đang giao hàng"]);
    assert.equal(ms[3].time.getUTCMinutes(), 15);
  });

  it("đơn đang giao: mốc cuối chưa tới", () => {
    const tl = orderCustomerViewController.buildPublicTimeline(
      orderCustomerViewController.buildPublicMilestones([t("CONFIRMED", 0), t("IN_TRANSIT", 15)])
    );
    assert.deepEqual(tl.map((s) => s.done), [true, true, true, true, false]);
  });

  it("khách không nhận hàng: mốc cuối đổi thành Không nhận được", () => {
    const tl = orderCustomerViewController.buildPublicTimeline(
      orderCustomerViewController.buildPublicMilestones([t("IN_TRANSIT", 15), t("DELIVERED_EXCEPTION", 50)])
    );
    assert.equal(tl[4].label, "Không nhận được");
    assert.equal(tl[4].done, true);
  });
});
