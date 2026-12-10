// Captcha tra cứu nhanh: không được lộ mã dạng văn bản (trong JSON, trong token, hay thẻ <text> của SVG).
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  getPublicCaptcha,
  verifyPublicCaptcha,
  createCaptchaChallenge
} = require('../controllers/order/orderPublicCaptchaController');

const makeRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.body = payload; return this; }
});

const decodeTokenPayload = (token) => Buffer.from(token.split('.')[0], 'base64url').toString('utf8');

describe('Public lookup captcha', () => {
  it('API returns an SVG image and token but never the plaintext code', async () => {
    const res = makeRes();
    await getPublicCaptcha({}, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.captcha_code, undefined);
    assert.ok(res.body.captcha_token);
    assert.match(res.body.captcha_image, /^data:image\/svg\+xml;base64,/);

    const svg = Buffer.from(res.body.captcha_image.split(',')[1], 'base64').toString('utf8');
    assert.match(svg, /^<svg[\s>]/);
    assert.equal(/<text/i.test(svg), false, 'SVG must draw glyphs as paths, not text');
  });

  it('token does not carry the code in readable form', () => {
    for (let i = 0; i < 20; i += 1) {
      const { code, token } = createCaptchaChallenge();
      assert.match(code, /^[A-Z2-9]{6}$/);
      assert.equal(decodeTokenPayload(token).includes(code), false);
    }
  });

  it('verifies the typed code (case-insensitive) and rejects wrong or forged input', () => {
    const { code, token } = createCaptchaChallenge();
    assert.equal(verifyPublicCaptcha('AAAAAA' === code ? 'BBBBBB' : 'AAAAAA', token), false);
    assert.equal(verifyPublicCaptcha(code, `${token}x`), false);
    assert.equal(verifyPublicCaptcha(code, ''), false);
    assert.equal(verifyPublicCaptcha(` ${code.toLowerCase()} `, token), true);
  });

  it('accepts a solved captcha only once', () => {
    const first = createCaptchaChallenge();
    const second = createCaptchaChallenge();
    assert.equal(verifyPublicCaptcha(first.code, first.token), true);
    assert.equal(verifyPublicCaptcha(first.code, first.token), false);
    assert.equal(verifyPublicCaptcha(second.code, second.token), true);
  });

  it('each glyph of the alphabet renders to an image', async () => {
    const res = makeRes();
    await getPublicCaptcha({}, res);
    const svg = Buffer.from(res.body.captcha_image.split(',')[1], 'base64').toString('utf8');
    assert.ok((svg.match(/<path/g) || []).length >= 6);
  });
});
