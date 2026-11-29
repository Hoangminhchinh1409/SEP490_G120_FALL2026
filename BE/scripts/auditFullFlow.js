require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const prisma = require('../config/prisma');
const userModel = require('../models/userModel');
const apiRoutes = require('../routes');

BigInt.prototype.toJSON = function () {
  const n = Number(this);
  return Number.isSafeInteger(n) ? n : this.toString();
};

const makeJwtForUser = async (userId) => {
  const state = await userModel.getAuthSessionState(userId);
  const pwdv = state?.password_changed_at ? new Date(state.password_changed_at).getTime() : 0;
  return jwt.sign(
    { id: Number(state.id), role_id: Number(state.role_id), pwdv },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
};

async function req(baseUrl, path, { method = 'GET', token = null, body = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  const contentType = res.headers.get('content-type') || '';
  let data;
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = Buffer.from(await res.arrayBuffer());
  }
  return { status: res.status, contentType, data };
}

async function main() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use(cookieParser());
  app.use('/api', apiRoutes);
  app.use((err, _req, res, _next) => {
    res.status(err.status || 500).json({ message: err.message || 'Internal Server Error' });
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const findings = [];
  const passed = [];
  const record = (ok, area, title, detail) => {
    if (ok) passed.push({ area, title, detail });
    else findings.push({ area, title, detail });
  };

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}/api`;

    const [managerToken, dispatcherToken, driverToken] = await Promise.all([
      makeJwtForUser(12),
      makeJwtForUser(1),
      makeJwtForUser(11)
    ]);

    // 1. Order code prefix audit
    const allOrders = await prisma.orders.findMany({
      select: { id: true, order_code: true, status: true, tracking_token: true }
    });
    const nonNex = allOrders.filter((o) => !String(o.order_code).startsWith('NEX-'));
    record(
      nonNex.length === 0,
      'Order Code',
      '100% mã đơn bắt đầu bằng NEX-',
      `${allOrders.length} đơn, sai prefix: ${nonNex.length}`
    );

    // 2. RBAC & Auth Audit
    const rUnauthOrders = await req(baseUrl, '/orders');
    record(rUnauthOrders.status === 401, 'RBAC', 'GET /api/orders từ chối chưa đăng nhập (401)', `status=${rUnauthOrders.status}`);

    const rMgrOrders = await req(baseUrl, '/orders', { token: managerToken });
    record(rMgrOrders.status === 403, 'RBAC', 'GET /api/orders chặn Manager (403)', `status=${rMgrOrders.status}`);

    const rDrvOrders = await req(baseUrl, '/orders', { token: driverToken });
    record(rDrvOrders.status === 403, 'RBAC', 'GET /api/orders chặn Driver (403)', `status=${rDrvOrders.status}`);

    const rDispOrders = await req(baseUrl, '/orders', { token: dispatcherToken });
    record(
      rDispOrders.status === 200 && Array.isArray(rDispOrders.data?.orders),
      'RBAC',
      'GET /api/orders cho phép Dispatcher (200)',
      `count=${rDispOrders.data?.orders?.length}`
    );

    const rMgrWorkload = await req(baseUrl, '/manager/orders/workload', { token: managerToken });
    record(rMgrWorkload.status === 200, 'Manager API', 'GET /api/manager/orders/workload trả dữ liệu hợp lệ', `status=${rMgrWorkload.status}`);

    const rMgrDash = await req(baseUrl, '/manager/dashboard/stats?from=2026-11-01&to=2026-11-25', { token: managerToken });
    record(rMgrDash.status === 200, 'Manager API', 'GET /api/manager/dashboard/stats hoạt động với filter tháng 11', `status=${rMgrDash.status}`);

    const rDrvActive = await req(baseUrl, '/driver/trips/active', { token: driverToken });
    record(rDrvActive.status === 200, 'Driver API', 'GET /api/driver/trips/active hoạt động cho driver01', `status=${rDrvActive.status}`);

    const rDrvHistory = await req(baseUrl, '/driver/trips/history', { token: driverToken });
    record(rDrvHistory.status === 200, 'Driver API', 'GET /api/driver/trips/history hoạt động cho driver01', `status=${rDrvHistory.status}`);

    const rDrvAccessMgr = await req(baseUrl, '/manager/orders/workload', { token: driverToken });
    record(rDrvAccessMgr.status === 403, 'RBAC', 'Driver không được truy cập /api/manager/*', `status=${rDrvAccessMgr.status}`);

    // 3. Public Invoice Lookup & Security Audit
    const rCap = await req(baseUrl, '/orders/public-invoice-captcha');
    record(
      rCap.status === 200 && Boolean(rCap.data?.captcha_code) && Boolean(rCap.data?.captcha_token),
      'Public Invoice',
      'GET /public-invoice-captcha cấp captcha hợp lệ',
      `status=${rCap.status}`
    );

    const rInvOk = await req(baseUrl, '/orders/public-invoice-lookup', {
      method: 'POST',
      body: {
        invoice_number: 'HD-2026-11001',
        tax_code: '0101234567',
        from_date: '2026-11-01',
        to_date: '2026-11-10',
        captcha_code: rCap.data.captcha_code,
        captcha_token: rCap.data.captcha_token
      }
    });
    const invLeak = JSON.stringify(rInvOk.data || {}).includes('tracking_token');
    record(
      rInvOk.status === 200 && rInvOk.data?.invoice?.invoice_number === 'HD-2026-11001' && !invLeak,
      'Public Invoice',
      'Tra cứu HD-2026-11001 đúng MST & không lộ tracking_token',
      `status=${rInvOk.status}, leak=${invLeak}`
    );

    if (rInvOk.data?.invoice?.download_token) {
      const rPdf = await req(baseUrl, `/orders/public-invoice-file/${encodeURIComponent(rInvOk.data.invoice.download_token)}?format=pdf`);
      const isPdf = Buffer.isBuffer(rPdf.data) && rPdf.data.slice(0, 5).toString() === '%PDF-';
      record(rPdf.status === 200 && isPdf, 'Public Invoice', 'Xuất PDF hóa đơn hợp lệ', `status=${rPdf.status}, bytes=${rPdf.data?.length}`);

      const rXml = await req(baseUrl, `/orders/public-invoice-file/${encodeURIComponent(rInvOk.data.invoice.download_token)}?format=xml`);
      const isXml = Buffer.isBuffer(rXml.data) && rXml.data.toString('utf8').startsWith('<?xml');
      record(rXml.status === 200 && isXml, 'Public Invoice', 'Xuất XML hóa đơn hợp lệ', `status=${rXml.status}`);
    } else {
      record(false, 'Public Invoice', 'Xuất PDF/XML hóa đơn', 'Không có download_token để kiểm tra');
    }

    const rCap2 = await req(baseUrl, '/orders/public-invoice-captcha');
    const rInvWrongDate = await req(baseUrl, '/orders/public-invoice-lookup', {
      method: 'POST',
      body: {
        invoice_number: 'HD-2026-11001',
        tax_code: '0101234567',
        from_date: '2026-11-20',
        to_date: '2026-11-25',
        captcha_code: rCap2.data.captcha_code,
        captcha_token: rCap2.data.captcha_token
      }
    });
    record(rInvWrongDate.status === 404, 'Public Invoice', 'Lọc ngoài khoảng ngày phát hành phải trả 404', `status=${rInvWrongDate.status}`);

    const rCap3 = await req(baseUrl, '/orders/public-invoice-captcha');
    const rInvWrongTax = await req(baseUrl, '/orders/public-invoice-lookup', {
      method: 'POST',
      body: {
        invoice_number: 'HD-2026-11001',
        tax_code: '0900111222',
        captcha_code: rCap3.data.captcha_code,
        captcha_token: rCap3.data.captcha_token
      }
    });
    record(rInvWrongTax.status === 404, 'Public Invoice', 'Tra cứu chéo MST khách hàng khác phải trả 404', `status=${rInvWrongTax.status}`);

    // 4. Public Tracking Token & Trip Replay
    const liveOrder = allOrders.find((o) => o.order_code === 'NEX-110401');
    const rTrackOk = await req(baseUrl, `/orders/customer-view/${liveOrder.tracking_token}`);
    record(rTrackOk.status === 200, 'Public Tracking', 'GET /orders/customer-view/:token hợp lệ', `status=${rTrackOk.status}`);

    const rTrackBad = await req(baseUrl, '/orders/customer-view/INVALID_TOKEN_123456');
    record(rTrackBad.status === 404, 'Public Tracking', 'Token tra cứu sai phải trả 404', `status=${rTrackBad.status}`);

    const t1108 = await prisma.trips.findUnique({ where: { trip_code: 'TRIP-1108' } });
    const rReplay = await req(baseUrl, `/manager/trips/${t1108.id}/replay`, { token: managerToken });
    record(rReplay.status === 200, 'Trip Replay', 'GET /manager/trips/:id/replay hoạt động với tọa độ GPS thật', `status=${rReplay.status}`);

    // 5. State Machine & Safety Checks on BOTH /orders/:id/assign AND /dispatcher/trips
    const draftOrder = allOrders.find((o) => o.order_code === 'NEX-110301');
    const cancelledOrder = allOrders.find((o) => o.order_code === 'NEX-110105');
    const readyOrder1 = allOrders.find((o) => o.order_code === 'NEX-110303');
    const readyOrder2 = allOrders.find((o) => o.order_code === 'NEX-110304');

    // 5a: Legacy /orders/:id/assign on DRAFT
    const rAssignDraft = await req(baseUrl, `/orders/${draftOrder.id}/assign`, {
      method: 'POST',
      token: dispatcherToken,
      body: { truck_id: 23, driver_id: 20 }
    });
    record(
      rAssignDraft.status >= 400 && rAssignDraft.status < 500,
      'State Machine (/orders/:id/assign)',
      'Chặn gán chuyến đơn DRAFT trên POST /api/orders/:id/assign',
      `status=${rAssignDraft.status}, msg=${rAssignDraft.data?.message}`
    );

    // 5b: /dispatcher/trips on DRAFT order
    const rTripDraft = await req(baseUrl, '/dispatcher/trips', {
      method: 'POST',
      token: dispatcherToken,
      body: { order_id: Number(draftOrder.id), truck_id: 23, driver_id: 20, planned_start: '2026-11-26T08:00:00+07:00' }
    });
    record(
      rTripDraft.status === 400 && String(rTripDraft.data?.message || '').includes('READY_FOR_PLANNING'),
      'State Machine (/dispatcher/trips)',
      'Chặn lập chuyến cho đơn DRAFT trên POST /api/dispatcher/trips',
      `status=${rTripDraft.status}, msg=${rTripDraft.data?.message}`
    );

    // 5c: /dispatcher/trips on CANCELLED order
    const rTripCancelled = await req(baseUrl, '/dispatcher/trips', {
      method: 'POST',
      token: dispatcherToken,
      body: { order_id: Number(cancelledOrder.id), truck_id: 23, driver_id: 20, planned_start: '2026-11-26T08:00:00+07:00' }
    });
    record(
      rTripCancelled.status === 400 && String(rTripCancelled.data?.message || '').includes('READY_FOR_PLANNING'),
      'State Machine (/dispatcher/trips)',
      'Chặn lập chuyến cho đơn CANCELLED trên POST /api/dispatcher/trips',
      `status=${rTripCancelled.status}, msg=${rTripCancelled.data?.message}`
    );

    // 5d: /dispatcher/trips with MAINTENANCE truck (id 25)
    const rTripMaintTruck = await req(baseUrl, '/dispatcher/trips', {
      method: 'POST',
      token: dispatcherToken,
      body: { order_id: Number(readyOrder2.id), truck_id: 25, driver_id: 20, planned_start: '2026-11-26T08:00:00+07:00' }
    });
    record(
      rTripMaintTruck.status === 400 && String(rTripMaintTruck.data?.message || '').includes('MAINTENANCE'),
      'Fleet Safety (/dispatcher/trips)',
      'Chặn gán xe đang MAINTENANCE (id=25)',
      `status=${rTripMaintTruck.status}, msg=${rTripMaintTruck.data?.message}`
    );

    // 5e: /dispatcher/trips with INACTIVE truck (id 31)
    const rTripInactiveTruck = await req(baseUrl, '/dispatcher/trips', {
      method: 'POST',
      token: dispatcherToken,
      body: { order_id: Number(readyOrder2.id), truck_id: 31, driver_id: 20, planned_start: '2026-11-26T08:00:00+07:00' }
    });
    record(
      rTripInactiveTruck.status === 400 && String(rTripInactiveTruck.data?.message || '').includes('INACTIVE'),
      'Fleet Safety (/dispatcher/trips)',
      'Chặn gán xe INACTIVE (id=31)',
      `status=${rTripInactiveTruck.status}, msg=${rTripInactiveTruck.data?.message}`
    );

    // 5f: /dispatcher/trips with On Trip truck (id 26)
    const rTripBusyTruck = await req(baseUrl, '/dispatcher/trips', {
      method: 'POST',
      token: dispatcherToken,
      body: { order_id: Number(readyOrder2.id), truck_id: 26, driver_id: 20, planned_start: '2026-11-26T08:00:00+07:00' }
    });
    record(
      rTripBusyTruck.status === 400 && String(rTripBusyTruck.data?.message || '').includes('On Trip'),
      'Fleet Safety (/dispatcher/trips)',
      'Chặn gán xe đang On Trip (id=26)',
      `status=${rTripBusyTruck.status}, msg=${rTripBusyTruck.data?.message}`
    );

    // 5g: /dispatcher/trips with B2 driver (id 29) on C-required truck (id 23)
    const rTripBadLicense = await req(baseUrl, '/dispatcher/trips', {
      method: 'POST',
      token: dispatcherToken,
      body: { order_id: Number(readyOrder1.id), truck_id: 23, driver_id: 29, planned_start: '2026-11-26T08:00:00+07:00' }
    });
    record(
      rTripBadLicense.status === 400 && String(rTripBadLicense.data?.message || '').includes('bằng lái hạng B2'),
      'Driver Safety (/dispatcher/trips)',
      'Chặn gán tài xế bằng B2 (id=29) lái xe hạng C (id=23)',
      `status=${rTripBadLicense.status}, msg=${rTripBadLicense.data?.message}`
    );

    // 5h: Cancel IN_TRANSIT order with proper cancellation_reason field
    const rCancelTransit = await req(baseUrl, `/orders/${liveOrder.id}/cancel`, {
      method: 'POST',
      token: dispatcherToken,
      body: { cancellation_reason: 'Thử hủy khi đang giao' }
    });
    record(
      rCancelTransit.status === 400,
      'State Machine',
      'Chặn hủy đơn đang IN_TRANSIT (với cancellation_reason hợp lệ)',
      `status=${rCancelTransit.status}, msg=${rCancelTransit.data?.message}`
    );

    // 5i: Manager Incidents & Claims listing
    const [rInc, rClaims] = await Promise.all([
      req(baseUrl, '/manager/incidents', { token: managerToken }),
      req(baseUrl, '/manager/claims', { token: managerToken })
    ]);
    record(rInc.status === 200, 'Manager Incidents', 'GET /manager/incidents hoạt động', `status=${rInc.status}, count=${rInc.data?.incidents?.length ?? rInc.data?.data?.length ?? '?'}`);
    record(rClaims.status === 200, 'Manager Claims', 'GET /manager/claims hoạt động', `status=${rClaims.status}, count=${rClaims.data?.claims?.length ?? rClaims.data?.data?.length ?? '?'}`);

    console.log(JSON.stringify({
      passed_count: passed.length,
      findings_count: findings.length,
      findings,
      passed
    }, null, 2));
  } finally {
    await new Promise((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('AUDIT_FATAL:', err);
    process.exit(1);
  });
