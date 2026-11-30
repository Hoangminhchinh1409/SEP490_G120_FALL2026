// Ở production, response lỗi 5xx không được lộ chi tiết nội bộ (trường `error` = err.message).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { hideInternalErrors } = require('../middlewares/hideInternalErrors');

const startApp = async (isProduction) => {
  const app = express();
  app.use(hideInternalErrors({ isProduction, log: () => {} }));
  app.get('/boom', (req, res) => res.status(500).json({ message: 'Lỗi tải dữ liệu', error: 'connect ECONNREFUSED 10.0.0.5:5432' }));
  app.get('/bad', (req, res) => res.status(400).json({ message: 'Dữ liệu không hợp lệ', error: 'field x required' }));
  app.get('/list', (req, res) => res.status(500).json(['a']));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, url: `http://127.0.0.1:${server.address().port}` };
};

describe('hideInternalErrors middleware', () => {
  it('strips `error` from 5xx JSON in production but keeps message', async () => {
    const { server, url } = await startApp(true);
    try {
      const body = await (await fetch(`${url}/boom`)).json();
      assert.deepEqual(body, { message: 'Lỗi tải dữ liệu' });
      const bad = await (await fetch(`${url}/bad`)).json();
      assert.equal(bad.error, 'field x required', '4xx validation details are kept');
      assert.deepEqual(await (await fetch(`${url}/list`)).json(), ['a']);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it('keeps details outside production for debugging', async () => {
    const { server, url } = await startApp(false);
    try {
      const body = await (await fetch(`${url}/boom`)).json();
      assert.equal(body.error, 'connect ECONNREFUSED 10.0.0.5:5432');
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
