require('dotenv').config();
const assert = require('assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const prisma = require('../config/prisma');
const userModel = require('../models/userModel');
const apiRoutes = require('../routes');
const fleetService = require('../services/fleetService');
const oversightService = require('../services/oversightService');
const { runJob06_AutoLockExpiredTrucks } = require('../jobs/managerJobs');

BigInt.prototype.toJSON = function () {
  const n = Number(this);
  return Number.isSafeInteger(n) ? n : this.toString();
};

const makeJwt = async (userId) => {
  const s = await userModel.getAuthSessionState(userId);
  const pwdv = s?.password_changed_at ? new Date(s.password_changed_at).getTime() : 0;
  return jwt.sign({ id: Number(s.id), role_id: Number(s.role_id), pwdv }, process.env.JWT_SECRET, { expiresIn: '1h' });
};

async function call(baseUrl, path, { method = 'GET', token = null, body = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function main() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', apiRoutes);
  app.use((err, _req, res, _next) => {
    const sc = Number(err?.statusCode || err?.status || 500);
    if (sc >= 400 && sc < 500) return res.status(sc).json({ message: err.message });
    return res.status(500).json({ message: 'Internal Server Error' });
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const createdShiftIds = [];
  const results = [];
  const check = (id, desc, ok, detail) => {
    results.push({ id, desc, ok, detail });
    if (!ok) throw new Error(`FAIL ${id}: ${desc} -> ${detail}`);
  };

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}/api`;
    const managerToken = await makeJwt(12);

    // BUG-MGR-09: Block status change & delete on ON_TRIP truck (id=26 is On Trip from seed)
    const r09a = await call(baseUrl, '/manager/trucks/26/status', {
      method: 'PATCH', token: managerToken, body: { status: 'MAINTENANCE' }
    });
    const r09b = await call(baseUrl, '/manager/trucks/26', { method: 'DELETE', token: managerToken });
    check('BUG-MGR-09', 'Chặn đổi trạng thái / xóa xe đang ON_TRIP (409)', r09a.status === 409 && r09b.status === 409, `patch=${r09a.status}, del=${r09b.status}`);

    // BUG-MGR-10: Missing records return 404 consistently
    const [r10a, r10b, r10c, r10d, r10e] = await Promise.all([
      call(baseUrl, '/manager/trucks/999999', { method: 'PUT', token: managerToken, body: { model: 'X' } }),
      call(baseUrl, '/manager/trucks/999999/status', { method: 'PATCH', token: managerToken, body: { status: 'MAINTENANCE' } }),
      call(baseUrl, '/manager/trucks/999999', { method: 'DELETE', token: managerToken }),
      call(baseUrl, '/manager/drivers/999999', { method: 'PUT', token: managerToken, body: { license_class: 'C' } }),
      call(baseUrl, '/manager/shifts/999999/approve', { method: 'PATCH', token: managerToken })
    ]);
    const all404 = [r10a, r10b, r10c, r10d, r10e].every((r) => r.status === 404);
    check('BUG-MGR-10', 'Sửa/xóa/duyệt ID không tồn tại trả 404 đồng nhất', all404, [r10a.status, r10b.status, r10c.status, r10d.status, r10e.status].join(','));

    // BUG-MGR-11 & BUG-MGR-21: No fake fallback values in getVehicles / getAllTrucks / getAllDrivers
    const [r11, dispTrucks, dispDrivers] = await Promise.all([
      call(baseUrl, '/manager/vehicles', { token: managerToken }),
      fleetService.getAllTrucks(),
      fleetService.getAllDrivers()
    ]);
    const noFakeGarage = dispTrucks.every((t) => !String(t.service_garage || '').includes('Thaco Long Biên'));
    const noFakeIdCard = dispDrivers.every((d) => d.id_card === null);
    check('BUG-MGR-11/21', 'Không tự điền dữ liệu giả ở Manager & Dispatcher Fleet', r11.status === 200 && noFakeGarage && noFakeIdCard, `garageOk=${noFakeGarage}, idCardNull=${noFakeIdCard}`);

    // BUG-MGR-12: Invalid shift times rejected & overnight cross-midnight overlap detected
    const r12Bad1 = await call(baseUrl, '/manager/shifts', {
      method: 'POST', token: managerToken, body: { driver_id: 29, date: '2026-12-10', start_time: '8:00', end_time: '12:00' }
    });
    const r12Bad2 = await call(baseUrl, '/manager/shifts', {
      method: 'POST', token: managerToken, body: { driver_id: 29, date: '2026-12-10', start_time: '08:00', end_time: '25:00' }
    });
    const r12Bad3 = await call(baseUrl, '/manager/shifts', {
      method: 'POST', token: managerToken, body: { driver_id: 29, date: '2026-12-10', start_time: '08:00', end_time: '08:00' }
    });
    const r12Night = await call(baseUrl, '/manager/shifts', {
      method: 'POST', token: managerToken, body: { driver_id: 29, date: '2026-12-10', start_time: '22:00', end_time: '06:00' }
    });
    if (r12Night.data?.shift?.id) createdShiftIds.push(Number(r12Night.data.shift.id));
    const r12OverlapNextDay = await call(baseUrl, '/manager/shifts', {
      method: 'POST', token: managerToken, body: { driver_id: 29, date: '2026-12-11', start_time: '04:00', end_time: '08:00' }
    });
    check(
      'BUG-MGR-12',
      'Validate giờ strict + hỗ trợ ca qua đêm + chặn chồng lấn qua nửa đêm',
      r12Bad1.status === 400 && r12Bad2.status === 400 && r12Bad3.status === 400 && r12Night.status === 201 && r12OverlapNextDay.status === 409,
      `bad=${r12Bad1.status}/${r12Bad2.status}/${r12Bad3.status}, night=${r12Night.status}, overlap=${r12OverlapNextDay.status}`
    );

    // BUG-MGR-13: BR-34 warning includes >4h continuous
    const has4hWarning = String(r12Night.data?.warning || '').includes('4 giờ');
    check('BUG-MGR-13', 'Cảnh báo BR-34 kiểm tra ca > 4 giờ liên tục', has4hWarning, r12Night.data?.warning || 'none');

    // BUG-MGR-14: Re-approving/rejecting already Approved shift -> 409; deleting non-trip shift -> 200
    const nightId = Number(r12Night.data.shift.id);
    const r14ReApprove = await call(baseUrl, `/manager/shifts/${nightId}/approve`, { method: 'PATCH', token: managerToken });
    const r14RejectApproved = await call(baseUrl, `/manager/shifts/${nightId}/reject`, { method: 'PATCH', token: managerToken, body: { reason: 'Test' } });
    const r14Delete = await call(baseUrl, `/manager/shifts/${nightId}`, { method: 'DELETE', token: managerToken });
    check(
      'BUG-MGR-14',
      'Chặn duyệt/từ chối ca đã Approved (409) & xóa ca không lỗi',
      r14ReApprove.status === 409 && r14RejectApproved.status === 409 && r14Delete.status === 200,
      `reApprove=${r14ReApprove.status}, reject=${r14RejectApproved.status}, del=${r14Delete.status}`
    );
    createdShiftIds.length = 0;

    // BUG-MGR-16: Driver performance metrics & sorting
    const perf = await oversightService.getDriverPerformance('2026-11', { refresh: true });
    const drv6 = perf.drivers.find((d) => Number(d.id) === 6);
    const isSorted = perf.drivers.every((d, i) => i === 0 || perf.drivers[i - 1].completed_trips >= d.completed_trips);
    const hasRealRoute = drv6?.trips?.some((t) => t.route && t.route.includes('→'));
    check(
      'BUG-MGR-16',
      'Hiệu suất tài xế có tỷ lệ đúng giờ, lộ trình thật & sắp xếp giảm dần',
      isSorted && drv6 && 'on_time_rate' in drv6 && hasRealRoute,
      `sorted=${isSorted}, onTime=${drv6?.on_time_rate}, realRoute=${hasRealRoute}`
    );

    // BUG-MGR-17: Quarter & invalid periods
    const q4 = oversightService.parsePeriodRange('Quý 4/2026');
    const r17Bad1 = await call(baseUrl, '/manager/dashboard/stats?period=2026-13', { token: managerToken });
    const r17Bad2 = await call(baseUrl, '/manager/drivers/performance?period=13/2026', { token: managerToken });
    const r17Bad3 = await call(baseUrl, '/manager/drivers/performance?period=abc', { token: managerToken });
    check(
      'BUG-MGR-17',
      'Parse Quý 4 đúng tháng 10-12 & trả 400 với kỳ sai (2026-13, 13/2026, abc)',
      q4.start.startsWith('2026-10-01') && q4.end.startsWith('2027-01-01') && r17Bad1.status === 400 && r17Bad2.status === 400 && r17Bad3.status === 400,
      `q4=${q4.start.slice(0, 10)}..${q4.end.slice(0, 10)}, bad=${r17Bad1.status}/${r17Bad2.status}/${r17Bad3.status}`
    );

    // BUG-MGR-18: No internal error property leaked on error responses
    check('BUG-MGR-18', 'Không lộ trường error nội bộ trong response lỗi', r17Bad1.data.error === undefined && r10a.data.error === undefined, 'ok');

    // BUG-MGR-19: JOB-06 does not lock ON_TRIP truck & deduplicates daily alerts
    const jobRes1 = await runJob06_AutoLockExpiredTrucks();
    const jobRes2 = await runJob06_AutoLockExpiredTrucks();
    const truck26 = await prisma.trucks.findUnique({ where: { id: 26n }, select: { status: true } });
    check(
      'BUG-MGR-19',
      'JOB-06 không khóa xe ON_TRIP & không gửi trùng cảnh báo trong ngày',
      truck26.status === 'On Trip' && jobRes2.alertsSent === 0,
      `truck26=${truck26.status}, firstAlerts=${jobRes1.alertsSent}, secondAlerts=${jobRes2.alertsSent}`
    );

    // BUG-MGR-20: Search injection cannot bypass role_id in [3,4]
    const [r20a, r20b] = await Promise.all([
      call(baseUrl, '/manager/accounts?search=' + encodeURIComponent('a,role_id.eq.1'), { token: managerToken }),
      call(baseUrl, '/manager/accounts?search=' + encodeURIComponent('(x)'), { token: managerToken })
    ]);
    const onlyStaff = (r20a.data?.accounts || []).every((a) => [3, 4].includes(Number(a.role_id)));
    check('BUG-MGR-20', 'Tìm kiếm tài khoản an toàn trước filter injection', r20a.status === 200 && r20b.status === 200 && onlyStaff, `statuses=${r20a.status}/${r20b.status}, onlyStaff=${onlyStaff}`);

    console.log(JSON.stringify({ all_passed: true, count: results.length, results }, null, 2));
  } finally {
    if (createdShiftIds.length > 0) {
      await prisma.driver_shifts.deleteMany({ where: { id: { in: createdShiftIds.map((x) => BigInt(x)) } } }).catch(() => {});
    }
    await new Promise((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('VERIFY_FAIL:', err);
    process.exit(1);
  });
