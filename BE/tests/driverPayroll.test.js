const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const payroll = require('../services/oversight/driverPayrollService');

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

const POLICY = { ...payroll.DEFAULT_POLICY };
const trip = (id, planned, km, role = 'PRIMARY', counted = true) => ({
  id,
  code: `TRIP-${id}`,
  route: 'A → B',
  completed_at: '2026-11-10T05:00:00.000Z',
  role,
  planned_distance_km: planned,
  km,
  counted,
  cancelled_after_start: false
});
const cancelledTrip = (id, role = 'PRIMARY', startedRunning = true) => ({
  id,
  code: `TRIP-${id}`,
  route: 'A → B',
  completed_at: null,
  planned_start: '2026-11-12T01:00:00.000Z',
  role,
  planned_distance_km: 120,
  km: null,
  counted: false,
  cancelled_after_start: startedRunning
});

describe('Bảng lương tài xế nháp (G49) — tính theo km VietMap + chuyến huỷ sau khi đã chạy', () => {
  it('chính sách mặc định: 3.000 đ/km, chuyến huỷ sau khi chạy 500.000 đ, lái phụ 70%, phụ cấp đêm; không còn lương ngày', () => {
    assert.deepEqual(POLICY, {
      rate_per_km: 3000,
      cancelled_trip_flat: 500000,
      secondary_share_percent: 70,
      overnight_allowance: 100000
    });
  });

  it('tiền chuyến hoàn thành = km phần tài xế chạy × đơn giá/km (mọi chuyến, kể cả chuyến ngắn); lái phụ 70%', () => {
    assert.equal(payroll.computeTripPay(trip(1, 50, 50), POLICY).pay, 150000); // 50 km × 3.000
    assert.equal(payroll.computeTripPay(trip(2, 300, 300), POLICY).pay, 900000);
    assert.equal(payroll.computeTripPay(trip(3, 800, 800, 'SECONDARY'), POLICY).pay, 1680000); // 800 × 3.000 × 70%
    const partial = payroll.computeTripPay(trip(4, 200, 60), POLICY);
    assert.equal(partial.pay, 180000); // thay tài xế giữa chuyến: chỉ 60 km đã chạy
    assert.equal(partial.share, 0.3);
    const missing = payroll.computeTripPay(trip(5, null, null), POLICY);
    assert.equal(missing.pay, 0);
    assert.equal(missing.missing_km, true);
  });

  it('chuyến huỷ sau khi tài xế đã chạy: 500.000 đ (lái phụ 70% = 350.000 đ)', () => {
    assert.equal(payroll.computeCancelledTripPay(cancelledTrip(6), POLICY).pay, 500000);
    assert.equal(payroll.computeCancelledTripPay(cancelledTrip(7, 'SECONDARY'), POLICY).pay, 350000);
  });

  it('ví dụ tài xế An: 1 chuyến 300 km, 1 chuyến 800 km lái phụ, 1 chuyến huỷ giữa đường, 2 đêm', () => {
    const performance = {
      drivers: [
        {
          id: 1,
          name: 'An',
          has_activity: true,
          working_days: 14, // không còn dùng để tính tiền
          overnight_count: 2,
          incidents_company_fault: 1,
          trips: [
            trip(200, 300, 300),
            trip(201, 800, 800, 'SECONDARY'),
            cancelledTrip(202),
            cancelledTrip(203, 'PRIMARY', false), // huỷ trước khi chạy: không trả
            trip(204, 100, null, 'PRIMARY', false) // chuyến chưa xong: không trả
          ]
        },
        { id: 2, name: 'Chỉ có chuyến huỷ trước khi chạy', has_activity: true, trips: [cancelledTrip(300, 'PRIMARY', false)] },
        { id: 3, name: 'Không chạy', has_activity: false, trips: [] }
      ]
    };
    const res = payroll.computePayroll(performance, POLICY);
    assert.equal(res.drivers.length, 1);
    const an = res.drivers[0];
    assert.equal('days_pay' in an, false);
    assert.equal(an.km_pay, 2580000); // 900.000 + 1.680.000
    assert.equal(an.cancelled_pay, 500000);
    assert.equal(an.cancelled_trips, 1);
    assert.equal(an.completed_trips, 2);
    assert.equal(an.overnight_pay, 200000);
    assert.equal(an.gross_pay, 3280000);
    assert.equal(an.trips.length, 3);
    assert.equal(res.summary.gross_pay, 3280000);
    assert.equal(res.summary.cancelled_pay, 500000);
    assert.equal(res.summary.drivers_need_review, 1); // có sự cố lỗi công ty
  });

  it('chuyến hoàn thành chỉ được tiền km — không cộng thêm 500.000 đ', () => {
    const res = payroll.computePayroll({
      drivers: [{ id: 1, name: 'C', has_activity: true, trips: [trip(1, 120, 120)] }]
    }, POLICY);
    const c = res.drivers[0];
    assert.equal(c.km_pay, 360000); // 120 km × 3.000
    assert.equal(c.cancelled_pay, 0);
    assert.equal(c.cancelled_trips, 0);
    assert.equal(c.gross_pay, 360000);
    assert.deepEqual(c.trips.map((t) => t.kind), ['COMPLETED']);
  });

  it('chuyến hoàn thành thiếu km VietMap: 0 đ và đưa vào "Cần xem"', () => {
    const res = payroll.computePayroll({
      drivers: [{ id: 1, name: 'B', has_activity: true, trips: [trip(1, null, null)] }]
    }, POLICY);
    assert.equal(res.drivers[0].km_pay, 0);
    assert.equal(res.drivers[0].missing_km_trips, 1);
    assert.equal(res.summary.drivers_need_review, 1);
  });

  it('kiểm tra chính sách: số nguyên trong khoảng, báo lỗi tiếng Việt', () => {
    assert.deepEqual(payroll.validatePolicy({ ...POLICY }), POLICY);
    assert.throws(() => payroll.validatePolicy({ ...POLICY, secondary_share_percent: 120 }), /Tỷ lệ lái phụ/);
    assert.throws(() => payroll.validatePolicy({ ...POLICY, rate_per_km: 'abc' }), /Đơn giá mỗi km/);
    assert.throws(() => payroll.validatePolicy({ ...POLICY, cancelled_trip_flat: 1.5 }), /chuyến bị huỷ/);
    assert.throws(() => payroll.validatePolicy(null), /không hợp lệ/);
  });

  it('getPolicy: mặc định khi chưa cấu hình; đọc được chính sách cũ (long_trip_rate_per_km, lương ngày…) đã lưu', async () => {
    stub(prisma.system_settings, 'findFirst', async () => null);
    const def = await payroll.getPolicy();
    assert.equal(def.is_default, true);
    assert.deepEqual(def.policy, POLICY);

    stub(prisma.system_settings, 'findFirst', async () => ({
      value: {
        daily_wage: 250000,
        short_trip_threshold_km: 100,
        short_trip_flat: 150000,
        long_trip_rate_per_km: 3000,
        secondary_share_percent: 999,
        overnight_allowance: 120000,
        on_time_bonus: 300000
      },
      updated_time: new Date('2026-12-02T00:00:00Z')
    }));
    const saved = await payroll.getPolicy();
    assert.deepEqual(saved.policy, {
      rate_per_km: 3000, // lấy từ tên cũ
      cancelled_trip_flat: 500000,
      secondary_share_percent: 70, // giá trị hỏng → giữ mặc định
      overnight_allowance: 120000
    });
  });

  it('savePolicy lưu vào system_settings và ghi activity log; getPayroll chỉ nhận kỳ tháng', async () => {
    let upserted = null;
    let logged = null;
    stub(prisma.system_settings, 'findFirst', async () => null);
    stub(prisma.system_settings, 'upsert', async (args) => {
      upserted = args;
      return {};
    });
    stub(prisma.activity_logs, 'create', async (args) => {
      logged = args;
      return {};
    });
    await payroll.savePolicy({ ...POLICY, rate_per_km: 3500 }, { id: 5, role: 'MANAGER' });
    assert.equal(upserted.where.key, 'driver_payroll_policy');
    assert.deepEqual(upserted.update.value, { ...POLICY, rate_per_km: 3500 });
    assert.equal(logged.data.action, 'UPDATE_DRIVER_PAYROLL_POLICY');
    assert.equal(logged.data.changes.after.rate_per_km, 3500);

    await assert.rejects(() => payroll.getPayroll('Quý 4/2026', async () => ({ drivers: [] })), /theo tháng/);
    await assert.rejects(() => payroll.getPayroll('ALL', async () => ({ drivers: [] })), /theo tháng/);
    const res = await payroll.getPayroll('2026-11', async () => ({ drivers: [] }));
    assert.equal(res.period, '2026-11');
    assert.equal(res.status, 'DRAFT');
  });
});
