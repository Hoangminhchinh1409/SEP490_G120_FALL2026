// Chống dò mật khẩu: /api/auth/login giới hạn số lần đăng nhập SAI theo tài khoản và theo IP.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const authController = require('../controllers/auth/authController');
const { getClientIp } = require('../utils/ipHelper');

const restores = [];
let server;
let baseUrl;

const login = async (identifier, password = 'wrong') => {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password })
  });
  return res.status;
};

describe('Login brute-force protection', () => {
  before(async () => {
    const orig = authController.login;
    authController.login = (req, res) => (req.body.password === 'right'
      ? res.status(200).json({ message: 'Login successful' })
      : res.status(401).json({ message: 'Sai tên đăng nhập hoặc mật khẩu. Vui lòng thử lại.', code: 'MSG04' }));
    restores.push(() => { authController.login = orig; });

    delete require.cache[require.resolve('../routes/authRoutes')];
    const authRoutes = require('../routes/authRoutes');
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRoutes);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    while (restores.length) restores.pop()();
    delete require.cache[require.resolve('../routes/authRoutes')];
    await new Promise((resolve) => server.close(resolve));
  });

  it('blocks an account after 5 failed attempts with 429, case-insensitively', async () => {
    for (let i = 0; i < 5; i += 1) {
      assert.equal(await login(i % 2 ? 'Victim@Nexlog.vn' : 'victim@nexlog.vn'), 401);
    }
    assert.equal(await login('victim@nexlog.vn'), 429);
    assert.equal(await login('victim@nexlog.vn', 'right'), 429);
  });

  it('does not count successful logins and does not block other accounts', async () => {
    for (let i = 0; i < 8; i += 1) {
      assert.equal(await login('ok-user@nexlog.vn', 'right'), 200);
    }
    assert.equal(await login('other@nexlog.vn'), 401);
  });

  it('limits total failed attempts per IP across many accounts', async () => {
    let lastStatus = 0;
    for (let i = 0; i < 30; i += 1) {
      lastStatus = await login(`spray-${i}@nexlog.vn`);
    }
    assert.equal(lastStatus, 429);
  });

  it('getClientIp uses the proxy-validated req.ip instead of a spoofable X-Forwarded-For header', () => {
    const req = { ip: '203.0.113.7', headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.7' }, socket: { remoteAddress: '10.0.0.1' } };
    assert.equal(getClientIp(req), '203.0.113.7');
    assert.equal(getClientIp({ ip: '::ffff:198.51.100.2', headers: {} }), '198.51.100.2');
    assert.equal(getClientIp({ headers: {}, socket: { remoteAddress: '::1' } }), '127.0.0.1');
  });
});
