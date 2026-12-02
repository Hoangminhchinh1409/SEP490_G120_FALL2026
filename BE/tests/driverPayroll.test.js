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
  counted
});

describe('Bảng lương tài xế nháp (G49)', () => {
  it('tiền khoán: chuyến ngắn theo chuyến, chuyến dài theo km, lái phụ 40%, thay tài xế theo tỷ lệ km', () => {
    assert.equal(payroll.computeTripPay(trip(1, 50, 50), POLICY).pay, 150000);
    assert.equal(payroll.computeTripPay(trip(2, 300, 300), POLICY).pay, 600000);
    assert.equal(payroll.computeTripPay(trip(3, 800, 800, 'SECONDARY'), POLICY).pay, 640000);
    const partial = payroll.computeTripPay(trip(4, 200, 60), POLICY);
    assert.equal(partial.tier, 'LONG');
    assert.equal(partial.pay, 120000); // 200 km × 2.000 × 60/200
    assert.equal(payroll.computeTripPay(trip(5, null, null), POLICY).pay, 150000); // thiếu km kế hoạch: tính như chuyến ngắn
  });

  it('ví dụ tài xế An tháng 11: 14 ngày, 10 chuyến ngắn, 1 chuyến 300 km, 1 chuyến 800 km lái phụ, 2 đêm', () => {
    const performance = {
      drivers: [
        {
          id: 1,
          name: 'An',
          has_activity: true,
          working_days: 14,
          overnight_count: 2,
          completed_trips: 12,
          on_time_rate: 100, // dữ liệu cũ còn trường này: không được sinh thưởng
          on_time_measured: 12,
          incidents_company_fault: 1,
          trips: [
            ...Array.from({ length: 10 }, (_, i) => trip(100 + i, 50, 50)),
            trip(200, 300, 300),
            trip(201, 800, 800, 'SECONDARY'),
            trip(202, 100, null, 'PRIMARY', false) // chuyến chưa xong: không tính
          ]
        },
        { id: 2, name: 'Không chạy', has_activity: false, trips: [] }
      ]
    };
    const res = payroll.computePayroll(performance, POLICY);
    assert.equal(res.drivers.length, 1);
    const an = res.drivers[0];
    assert.equal(an.days_pay, 2800000);
    assert.equal(an.trip_pay, 2740000);
    assert.equal(an.overnight_pay, 200000);
    assert.equal('on_time_bonus' in an, false); // bỏ thưởng đúng giờ (G47)
    assert.equal(an.gross_pay, 5740000);
    assert.equal(an.trips.length, 12);
    assert.equal(res.summary.gross_pay, 5740000);
    assert.equal(res.summary.drivers_need_review, 1); // có sự cố lỗi công ty: Manager cần xem để điều chỉnh tay
  });

  it('chính sách không còn các trường thưởng đúng giờ; chính sách cũ đã lưu có trường này vẫn đọc được', async () => {
    assert.deepEqual(Object.keys(payroll.DEFAULT_POLICY).filter((k) => k.startsWith('on_time')), []);
    stub(prisma.system_settings, 'findFirst', async () => ({
      value: { ...POLICY, on_time_bonus: 300000, on_time_bonus_min_rate: 95, on_time_bonus_min_stops: 10 },
      updated_time: new Date('2026-12-02T00:00:00Z')
    }));
    const saved = await payroll.getPolicy();
    assert.deepEqual(saved.policy, POLICY);
  });

  it('kiểm tra chính sách: số nguyên trong khoảng, báo lỗi tiếng Việt', () => {
    assert.deepEqual(payroll.validatePolicy({ ...POLICY }), POLICY);
    assert.throws(() => payroll.validatePolicy({ ...POLICY, secondary_share_percent: 120 }), /Tỷ lệ lái phụ/);
    assert.throws(() => payroll.validatePolicy({ ...POLICY, daily_wage: 'abc' }), /Lương ngày/);
    assert.throws(() => payroll.validatePolicy({ ...POLICY, short_trip_flat: 1.5 }), /Đơn giá chuyến ngắn/);
    assert.throws(() => payroll.validatePolicy(null), /không hợp lệ/);
  });

  it('getPolicy dùng mặc định khi chưa cấu hình, ghép đè từng trường hợp lệ khi đã lưu', async () => {
    stub(prisma.system_settings, 'findFirst', async () => null);
    const def = await payroll.getPolicy();
    assert.equal(def.is_default, true);
    assert.deepEqual(def.policy, POLICY);

    stub(prisma.system_settings, 'findFirst', async () => ({
      value: { daily_wage: 250000, secondary_share_percent: 999 },
      updated_time: new Date('2026-12-02T00:00:00Z')
    }));
    const saved = await payroll.getPolicy();
    assert.equal(saved.policy.daily_wage, 250000);
    assert.equal(saved.policy.secondary_share_percent, 40); // giá trị hỏng → giữ mặc định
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
    await payroll.savePolicy({ ...POLICY, daily_wage: 220000 }, { id: 5, role: 'MANAGER' });
    assert.equal(upserted.where.key, 'driver_payroll_policy');
    assert.equal(upserted.update.value.daily_wage, 220000);
    assert.equal(logged.data.action, 'UPDATE_DRIVER_PAYROLL_POLICY');
    assert.equal(logged.data.changes.after.daily_wage, 220000);

    await assert.rejects(() => payroll.getPayroll('Quý 4/2026', async () => ({ drivers: [] })), /theo tháng/);
    await assert.rejects(() => payroll.getPayroll('ALL', async () => ({ drivers: [] })), /theo tháng/);
    const res = await payroll.getPayroll('2026-11', async () => ({ drivers: [] }));
    assert.equal(res.period, '2026-11');
    assert.equal(res.status, 'DRAFT');
  });
});
