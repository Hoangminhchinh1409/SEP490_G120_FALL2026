const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const {
  computeDriverPerformance,
  getDriverPerformance
} = require('../services/oversight/driverPerformanceService');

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

// Kỳ 11/2026 (mốc UTC như parsePeriodRange)
const NOV = { start: '2026-11-01T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z' };
const driver = (id, name, extra = {}) => ({
  id,
  license_number: `GPLX${id}`,
  license_class: 'C',
  status: 'Active',
  users: { id: 100 + id, full_name: name, phone: `090000000${id}` },
  ...extra
});
const stop = (id, sequence, extra = {}) => ({
  id,
  sequence,
  stop_type: sequence === 1 ? 'Pickup' : 'Delivery',
  order_id: null,
  planned_arrival: null,
  actual_arrival: null,
  distance_from_previous_stop: null,
  locations: { name: `Điểm ${sequence}` },
  ...extra
});
const assign = (driverId, trip, extra = {}) => ({
  driver_id: driverId,
  driver_role: 'Primary',
  assignment_type: 'Original',
  assigned_time: '2026-11-01T00:00:00.000Z',
  released_time: null,
  trips: trip,
  ...extra
});
const ev = (tripId, stopId, driverId, type, time) => ({
  trip_id: tripId,
  trip_stop_id: stopId,
  driver_id: driverId,
  event_type: type,
  phone_time: time
});

describe('Hiệu suất tài xế — bảng công chuyến (UC-41, LI-03)', () => {
  it('không còn trường tiền công / ngoài bán kính', () => {
    const res = computeDriverPerformance({ drivers: [driver(1, 'An', { license_class: null })], dateRange: NOV });
    const d = res.drivers[0];
    assert.equal('estimated_trip_pay' in d, false);
    assert.equal('outside_radius_count' in d, false);
    assert.equal('total_estimated_pay' in res.summary, false);
    assert.equal(d.has_activity, false);
    assert.equal(d.license_class, null);
  });

  it('lái chính + lái phụ cùng xe: mỗi người nhận đủ km, tách vai trò, đếm đêm qua đêm và giờ chạy', () => {
    const trip = {
      id: 1,
      trip_code: 'TRIP-0001',
      status: 'Completed',
      planned_distance: 300,
      planned_start: '2026-11-10T13:00:00.000Z',
      updated_at: '2026-11-11T05:00:00.000Z',
      trip_stops: [
        stop(11, 1, { actual_arrival: '2026-11-10T13:00:00.000Z' }),
        stop(12, 2, {
          order_id: 501,
          distance_from_previous_stop: 300,
          planned_arrival: '2026-11-11T02:00:00.000Z',
          actual_arrival: '2026-11-11T02:20:00.000Z'
        })
      ]
    };
    const res = computeDriverPerformance({
      drivers: [driver(1, 'An'), driver(2, 'Bình')],
      tripDrivers: [assign(1, trip), assign(2, trip, { driver_role: 'Secondary' })],
      events: [
        ev(1, 11, 1, 'Arrived', '2026-11-10T13:00:00.000Z'),
        ev(1, 11, 1, 'Left', '2026-11-10T14:30:00.000Z'), // 21:30 giờ VN ngày 10
        ev(1, 12, 1, 'Arrived', '2026-11-11T02:20:00.000Z') // 09:20 giờ VN ngày 11
      ],
      dateRange: NOV
    });
    const an = res.drivers.find((d) => d.id === 1);
    const binh = res.drivers.find((d) => d.id === 2);
    assert.equal(an.completed_trips, 1);
    assert.equal(an.completed_as_primary, 1);
    assert.equal(binh.completed_as_secondary, 1);
    assert.equal(an.total_distance_km, 300);
    assert.equal(binh.total_distance_km, 300);
    assert.equal(an.overnight_count, 1);
    assert.equal(an.working_days, 2);
    assert.equal(an.trip_run_hours, 11.8); // 14:30 → 02:20 = 11h50
    assert.equal('on_time_rate' in an, false); // bỏ chỉ số đúng giờ (G47)
    assert.equal(an.wait_avg_minutes, 90); // Arrived → Left tại điểm lấy hàng
    assert.equal(an.wait_over_limit, 1);
  });

  it('thay tài xế giữa chuyến: km chia theo chặng, sự cố gán cho người phụ trách lúc báo', () => {
    const trip = {
      id: 2,
      trip_code: 'TRIP-0002',
      status: 'COMPLETED',
      planned_distance: 200,
      planned_start: '2026-11-05T01:00:00.000Z',
      updated_at: '2026-11-05T10:00:00.000Z',
      trip_stops: [
        stop(21, 1, { actual_arrival: '2026-11-05T01:00:00.000Z' }),
        stop(22, 2, { distance_from_previous_stop: 60, actual_arrival: '2026-11-05T03:00:00.000Z' }),
        stop(23, 3, { distance_from_previous_stop: 140, actual_arrival: '2026-11-05T09:00:00.000Z' })
      ]
    };
    const res = computeDriverPerformance({
      drivers: [driver(1, 'An'), driver(3, 'Cường')],
      tripDrivers: [
        assign(1, trip, { released_time: '2026-11-05T04:00:00.000Z' }),
        assign(3, trip, { assignment_type: 'Replacement', assigned_time: '2026-11-05T04:00:00.000Z' })
      ],
      incidents: [
        { id: 900, trip_id: 2, reported_by: 1, fault: 'THIRD_PARTY', reported_time: '2026-11-05T03:30:00.000Z' },
        { id: 901, trip_id: 2, reported_by: null, fault: 'COMPANY', reported_time: '2026-11-05T08:00:00.000Z' }
      ],
      dateRange: NOV
    });
    const an = res.drivers.find((d) => d.id === 1);
    const cuong = res.drivers.find((d) => d.id === 3);
    assert.equal(an.total_distance_km, 60);
    assert.equal(cuong.total_distance_km, 140);
    assert.equal(an.partial_trips, 1);
    assert.equal(cuong.partial_trips, 1);
    assert.equal(an.incidents_objective, 1);
    assert.equal(an.incidents_company_fault, 0);
    assert.equal(cuong.incidents_company_fault, 1);
    assert.equal(cuong.incidents_objective, 0);
  });

  it('lọc kỳ theo ngày hoàn thành; chuyến dở theo planned_start; khiếu nại chỉ tính đã duyệt', () => {
    const lateOct = {
      id: 3,
      trip_code: 'TRIP-0003',
      status: 'Completed',
      planned_distance: 50,
      planned_start: '2026-10-31T10:00:00.000Z', // tạo tháng 10 nhưng hoàn thành tháng 11
      updated_at: '2026-11-01T03:00:00.000Z',
      trip_stops: [
        stop(31, 1),
        stop(32, 2, { order_id: 700, actual_arrival: '2026-11-01T02:00:00.000Z' })
      ]
    };
    const doneInOct = {
      id: 4,
      trip_code: 'TRIP-0004',
      status: 'Completed',
      planned_distance: 80,
      planned_start: '2026-10-29T01:00:00.000Z',
      updated_at: '2026-10-29T09:00:00.000Z',
      trip_stops: [stop(41, 1), stop(42, 2, { actual_arrival: '2026-10-29T08:00:00.000Z' })]
    };
    const open = {
      id: 5,
      trip_code: 'TRIP-0005',
      status: 'Assigned',
      planned_distance: 40,
      planned_start: '2026-11-20T01:00:00.000Z',
      updated_at: '2026-11-19T01:00:00.000Z',
      trip_stops: [stop(51, 1), stop(52, 2)]
    };
    const res = computeDriverPerformance({
      drivers: [driver(1, 'An')],
      tripDrivers: [assign(1, lateOct), assign(1, doneInOct), assign(1, open)],
      claims: [
        { id: 1, order_id: 700, incident_id: null, status: 'APPROVED' },
        { id: 2, order_id: 700, incident_id: null, status: 'PENDING' },
        { id: 3, order_id: 700, incident_id: null, status: 'CLOSED_REJECTED' }
      ],
      dateRange: NOV
    });
    const an = res.drivers[0];
    assert.equal(an.completed_trips, 1);
    assert.equal(an.total_distance_km, 50);
    assert.equal(an.unfinished_trips, 1);
    assert.equal(an.claims_approved, 1);
    assert.deepEqual(an.trips.map((t) => t.code).sort(), ['TRIP-0003', 'TRIP-0005']);
  });

  it('đếm số chuyến chạm ngưỡng lái liên tục 4h từ thông báo MSG44 của chính tài xế', () => {
    const trip = {
      id: 6,
      trip_code: 'TRIP-0006',
      status: 'Completed',
      planned_distance: 400,
      planned_start: '2026-11-12T00:00:00.000Z',
      updated_at: '2026-11-12T10:00:00.000Z',
      trip_stops: [stop(61, 1), stop(62, 2, { actual_arrival: '2026-11-12T09:00:00.000Z' })]
    };
    const res = computeDriverPerformance({
      drivers: [driver(1, 'An'), driver(2, 'Bình')],
      tripDrivers: [assign(1, trip)],
      notifications: [
        { user_account_id: 101, target_id: 6 },
        { user_account_id: 101, target_id: 6 },
        { user_account_id: 102, target_id: 6 }, // Bình không ở chuyến này
        { user_account_id: 101, target_id: 999 } // chuyến ngoài kỳ
      ],
      dateRange: NOV
    });
    assert.equal(res.drivers.find((d) => d.id === 1).continuous_driving_alerts, 1);
    assert.equal(res.drivers.find((d) => d.id === 2).continuous_driving_alerts, 0);
    assert.equal(res.summary.continuous_driving_alerts, 1);
  });

  it('chuyến tính công nhưng tài xế không bấm thao tác nào vẫn được tính ngày chạy', () => {
    // Giống TRIP-1599: không có thao tác, các điểm được đóng cùng lúc
    const noActions = {
      id: 9,
      trip_code: 'TRIP-0009',
      status: 'Completed',
      planned_distance: 30,
      planned_start: '2026-11-02T08:00:00.000Z',
      updated_at: '2026-11-02T13:20:00.000Z',
      trip_stops: [
        stop(91, 1, { actual_arrival: '2026-11-02T13:19:36.000Z' }),
        stop(92, 2, { actual_arrival: '2026-11-02T13:19:36.000Z' })
      ]
    };
    // Giống TRIP-6132: tài xế thay thế nhận phần sau nhưng mọi thao tác do tài xế cũ bấm
    const replaced = {
      id: 10,
      trip_code: 'TRIP-0010',
      status: 'Completed',
      planned_distance: 60,
      planned_start: '2026-11-03T14:00:00.000Z',
      updated_at: '2026-11-04T13:20:00.000Z',
      trip_stops: [
        stop(101, 1, { actual_arrival: '2026-11-03T14:34:00.000Z' }),
        stop(102, 2, { distance_from_previous_stop: 20, actual_arrival: '2026-11-03T14:48:00.000Z' }),
        stop(103, 3, { distance_from_previous_stop: 40, actual_arrival: '2026-11-04T13:19:36.000Z' })
      ]
    };
    const res = computeDriverPerformance({
      drivers: [driver(1, 'An'), driver(2, 'Bình'), driver(3, 'Cường')],
      tripDrivers: [
        assign(1, noActions, { assigned_time: '2026-11-02T08:00:00.000Z' }),
        assign(2, replaced, { assigned_time: '2026-11-03T14:30:00.000Z', released_time: '2026-11-03T15:06:00.000Z' }),
        assign(3, replaced, { assignment_type: 'Replacement', assigned_time: '2026-11-03T15:06:00.000Z' })
      ],
      events: [
        ev(10, 101, 2, 'Arrived', '2026-11-03T14:34:00.000Z'),
        ev(10, 101, 2, 'Left', '2026-11-03T14:45:00.000Z'),
        ev(10, 102, 2, 'Arrived', '2026-11-03T14:48:00.000Z')
      ],
      dateRange: NOV
    });
    const an = res.drivers.find((d) => d.id === 1);
    const binh = res.drivers.find((d) => d.id === 2);
    const cuong = res.drivers.find((d) => d.id === 3);
    assert.equal(an.completed_trips, 1);
    assert.equal(an.working_days, 1);
    assert.equal(an.trips_without_actions, 1);
    assert.equal(cuong.completed_trips, 1);
    assert.equal(cuong.total_distance_km, 40);
    assert.equal(cuong.working_days, 1); // ngày đến điểm 3 (04/11 giờ VN), không phải ngày của tài xế cũ
    assert.equal(cuong.trips_without_actions, 1);
    assert.equal(binh.working_days, 1);
    assert.equal(binh.trips_without_actions, 0);
  });

  it('chuyến huỷ: đánh dấu "huỷ sau khi đã chạy" chỉ khi tài xế có thao tác ngoài bước nhận chuyến', () => {
    const mk = (id) => ({
      id,
      trip_code: `TRIP-00${id}`,
      status: 'Cancelled',
      planned_distance: 120,
      planned_start: '2026-11-12T01:00:00.000Z',
      updated_at: '2026-11-12T05:00:00.000Z',
      trip_stops: [stop(id * 10 + 1, 1), stop(id * 10 + 2, 2)]
    });
    const res = computeDriverPerformance({
      drivers: [driver(1, 'An'), driver(2, 'Bình'), driver(3, 'Cường')],
      tripDrivers: [assign(1, mk(11)), assign(2, mk(12)), assign(3, mk(13))],
      events: [
        ev(11, 111, 1, 'Accepted', '2026-11-12T00:30:00.000Z'),
        ev(11, 111, 1, 'Arrived', '2026-11-12T01:05:00.000Z'), // đã chạy tới điểm lấy hàng
        ev(12, 121, 2, 'Accepted', '2026-11-12T00:30:00.000Z') // chỉ nhận chuyến
      ],
      dateRange: NOV
    });
    const trip = (id) => res.drivers.find((d) => d.id === id).trips[0];
    assert.equal(trip(1).cancelled_after_start, true);
    assert.equal(trip(2).cancelled_after_start, false);
    assert.equal(trip(3).cancelled_after_start, false);
    assert.equal(trip(1).counted, false);
  });

  it('chuyến hoàn thành (tài xế đã bấm Đến / Rời…) chỉ được tính km, không bao giờ bị gắn cờ huỷ', () => {
    const done = {
      id: 14,
      trip_code: 'TRIP-0014',
      status: 'Completed',
      planned_distance: 120,
      planned_start: '2026-11-12T01:00:00.000Z',
      updated_at: '2026-11-12T05:00:00.000Z',
      trip_stops: [
        stop(141, 1, { actual_arrival: '2026-11-12T01:05:00.000Z' }),
        stop(142, 2, { distance_from_previous_stop: 120, actual_arrival: '2026-11-12T04:00:00.000Z' })
      ]
    };
    const res = computeDriverPerformance({
      drivers: [driver(1, 'An')],
      tripDrivers: [assign(1, done)],
      events: [
        ev(14, 141, 1, 'Accepted', '2026-11-12T00:30:00.000Z'),
        ev(14, 141, 1, 'Arrived', '2026-11-12T01:05:00.000Z'),
        ev(14, 141, 1, 'Left', '2026-11-12T01:30:00.000Z'),
        ev(14, 142, 1, 'Arrived', '2026-11-12T04:00:00.000Z')
      ],
      dateRange: NOV
    });
    const t = res.drivers[0].trips[0];
    assert.equal(t.counted, true);
    assert.equal(t.cancelled_after_start, false);
    assert.equal(t.km, 120);
  });

  it('tài xế được gán sau khi chuyến đã hoàn thành không được tính km / chuyến', () => {
    const trip = {
      id: 8,
      trip_code: 'TRIP-0008',
      status: 'Completed',
      planned_distance: 81.3,
      planned_start: '2026-11-01T09:00:00.000Z',
      updated_at: '2026-11-01T09:20:00.000Z',
      trip_stops: [stop(81, 1, { actual_arrival: '2026-11-01T09:02:18.000Z' }), stop(82, 2)]
    };
    const res = computeDriverPerformance({
      drivers: [driver(1, 'An'), driver(2, 'Bình')],
      tripDrivers: [
        assign(1, trip, { assigned_time: '2026-11-01T09:02:16.000Z', released_time: '2026-11-01T09:05:15.000Z' }),
        assign(2, trip, { assignment_type: 'Replacement', assigned_time: '2026-11-01T09:05:15.000Z', released_time: '2026-11-01T09:19:22.000Z' })
      ],
      events: [ev(8, 81, 1, 'Arrived', '2026-11-01T09:02:18.000Z')],
      dateRange: NOV
    });
    const an = res.drivers.find((d) => d.id === 1);
    const binh = res.drivers.find((d) => d.id === 2);
    assert.equal(an.completed_trips, 1);
    assert.equal(an.total_distance_km, 81.3);
    assert.equal(binh.completed_trips, 0);
    assert.equal(binh.total_distance_km, 0);
    assert.equal(binh.trips[0].counted, false);
  });

  it('chuyến có thao tác trải dài > 72h (quên bấm / dữ liệu sai) không tính giờ chạy và số đêm, chỉ đánh dấu', () => {
    const trip = {
      id: 7,
      trip_code: 'TRIP-0007',
      status: 'Completed',
      planned_distance: 30,
      planned_start: '2026-11-25T01:00:00.000Z',
      updated_at: '2026-12-01T07:12:00.000Z',
      trip_stops: [stop(71, 1), stop(72, 2, { actual_arrival: '2026-11-30T07:10:00.000Z' })]
    };
    const res = computeDriverPerformance({
      drivers: [driver(1, 'An')],
      tripDrivers: [assign(1, trip)],
      events: [
        ev(7, 71, 1, 'DEPARTED', '2026-11-25T01:50:00.000Z'),
        ev(7, 72, 1, 'Arrived', '2026-11-30T07:10:00.000Z')
      ],
      dateRange: NOV
    });
    const an = res.drivers[0];
    assert.equal(an.completed_trips, 1);
    assert.equal(an.total_distance_km, 30);
    assert.equal(an.trip_run_hours, 0);
    assert.equal(an.trip_run_measured, 0);
    assert.equal(an.overnight_count, 0);
    assert.equal(an.span_anomaly_trips, 1);
    assert.equal(an.trips[0].span_anomaly, true);
    assert.equal(res.summary.span_anomaly_trips, 1);
  });

  it('getDriverPerformance lọc chuyến theo kỳ trong truy vấn DB (nới 7 ngày hai phía) và không đọc cấu hình tiền công', async () => {
    let tripDriverArgs = null;
    let settingsKey = null;
    stub(prisma.driver_profiles, 'findMany', async () => [driver(1, 'An')]);
    stub(prisma.trip_drivers, 'findMany', async (args) => {
      tripDriverArgs = args;
      return [];
    });
    stub(prisma.system_settings, 'findFirst', async (args) => {
      settingsKey = args.where.key;
      return { value: 45 };
    });
    const res = await getDriverPerformance('2026-11');
    const range = tripDriverArgs.where.trips.planned_start;
    assert.equal(range.gte.toISOString(), '2026-10-25T00:00:00.000Z');
    assert.equal(range.lt.toISOString(), '2026-12-08T00:00:00.000Z');
    assert.equal(settingsKey, 'waiting_too_long_minutes');
    assert.equal(res.summary.wait_limit_minutes, 45);
    assert.equal(res.drivers.length, 1);
  });
});
