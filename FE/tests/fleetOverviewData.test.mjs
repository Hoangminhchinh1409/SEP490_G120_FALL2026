import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import dayjs from 'dayjs';
import {
  summarizeTrucks,
  summarizeDrivers,
  buildAttentionItems
} from '../src/views/manager/fleet/fleetOverviewData.js';

const day = (n) => dayjs().add(n, 'day').format('YYYY-MM-DD');
const okTruck = (id, extra = {}) => ({
  id,
  plate_number: `29C-${id}`,
  status: 'AVAILABLE',
  inspection_expiry: day(200),
  insurance_expiry: day(200),
  maintenance_status: 'OK',
  ...extra
});
const okDriver = (id, extra = {}) => ({ id, full_name: `Tài xế ${id}`, status: 'ACTIVE', expiry: day(300), ...extra });

describe('summarizeTrucks', () => {
  it('counts statuses case-insensitively', () => {
    const s = summarizeTrucks([
      okTruck(1, { status: 'available' }),
      okTruck(2, { status: 'ON_TRIP' }),
      okTruck(3, { status: 'maintenance' }),
      okTruck(4, { status: null })
    ]);
    assert.equal(s.total, 4);
    assert.deepEqual(s.byStatus, { AVAILABLE: 2, ON_TRIP: 1, MAINTENANCE: 1, INACTIVE: 0 });
  });

  it('counts doc and maintenance alerts', () => {
    const s = summarizeTrucks([
      okTruck(1, { inspection_expiry: day(-1) }),
      okTruck(2, { insurance_expiry: day(20), maintenance_status: 'OVERDUE' }),
      okTruck(3, { maintenance_status: 'DUE_SOON' })
    ]);
    assert.equal(s.docAlert, 2);
    assert.equal(s.docExpired, 1);
    assert.equal(s.maintDue, 2);
    assert.equal(s.maintOverdue, 1);
  });

  it('handles empty input', () => {
    const s = summarizeTrucks([]);
    assert.equal(s.total, 0);
    assert.deepEqual(s.byStatus, { AVAILABLE: 0, ON_TRIP: 0, MAINTENANCE: 0, INACTIVE: 0 });
  });
});

describe('summarizeDrivers', () => {
  it('handles both expiry field names', () => {
    const s = summarizeDrivers([
      okDriver(1, { expiry: day(-1), status: 'RESTING' }),
      { id: 2, full_name: 'B', status: 'ACTIVE', license_expiry: day(10) },
      okDriver(3, { status: 'inactive' })
    ]);
    assert.equal(s.total, 3);
    assert.equal(s.licenseAlert, 2);
    assert.equal(s.licenseExpired, 1);
    assert.equal(s.byStatus.RESTING, 1);
    assert.equal(s.byStatus.INACTIVE, 1);
    assert.equal(s.byStatus.ACTIVE, 1);
  });
});

describe('buildAttentionItems', () => {
  it('returns empty result for empty inputs', () => {
    assert.deepEqual(buildAttentionItems([], []), { items: [], total: 0, overflowTarget: null });
  });

  it('overflow target follows the hidden rows, not trucks with missing dates', () => {
    const trucks = [{ id: 1, plate_number: 'X', status: 'AVAILABLE', maintenance_status: 'OK' }]; // missing dates only
    const drivers = [1, 2, 3, 4, 5, 6].map((i) => okDriver(i, { expiry: day(-i) }));
    const r = buildAttentionItems(trucks, drivers, 5);
    assert.equal(r.total, 6);
    assert.deepEqual(r.overflowTarget, { kind: 'DRIVERS', filter: 'LICENSE_ALERT' });
    const m = buildAttentionItems(
      [okTruck(1, { inspection_expiry: day(-3) }), okTruck(2, { maintenance_status: 'DUE_SOON', km_until_maintenance: 100 })],
      [],
      1
    );
    assert.deepEqual(m.overflowTarget, { kind: 'TRUCKS', filter: 'MAINT_DUE' });
  });

  it('one row per record, worst issue wins', () => {
    const { items, total } = buildAttentionItems([okTruck(1, { inspection_expiry: day(-5), maintenance_status: 'OVERDUE', km_until_maintenance: -300 })], []);
    assert.equal(total, 1);
    assert.equal(items[0].rank, 0);
    assert.equal(items[0].message, 'Đăng kiểm quá hạn 5 ngày');
    assert.equal(items[0].action, 'EDIT');
    assert.equal(items[0].kind, 'TRUCK');
    assert.equal(items[0].key, 'TRUCK-1');
    assert.equal(items[0].title, '29C-1');
  });

  it('orders by rank then severity and applies limit', () => {
    const trucks = [
      okTruck(1, { insurance_expiry: day(25) }), // rank 3
      okTruck(2, { inspection_expiry: day(-2) }), // rank 0, 2 days
      okTruck(3, { maintenance_status: 'OVERDUE', km_until_maintenance: -500 }), // rank 1
      okTruck(4, { inspection_expiry: day(-9) }), // rank 0, 9 days
      okTruck(5, { maintenance_status: 'DUE_SOON', km_until_maintenance: 400 }) // rank 3
    ];
    const drivers = [okDriver(6, { expiry: day(5) }), okDriver(7, { expiry: day(28) })]; // rank 2, rank 3
    const { items, total } = buildAttentionItems(trucks, drivers, 5);
    assert.equal(total, 7);
    assert.equal(items.length, 5);
    for (let i = 1; i < items.length; i += 1) assert.ok(items[i].rank >= items[i - 1].rank);
    assert.equal(items[0].key, 'TRUCK-4');
    assert.equal(items[1].key, 'TRUCK-2');
    assert.equal(items[2].key, 'TRUCK-3');
    assert.equal(items[3].key, 'DRIVER-6');
    assert.equal(items[3].message, 'GPLX còn 5 ngày');
    assert.equal(items[3].tone, 'orange');
  });

  it('marks documents expiring today as red', () => {
    const { items } = buildAttentionItems([okTruck(1, { insurance_expiry: day(0) })], []);
    assert.equal(items[0].tone, 'red');
    assert.equal(items[0].message, 'Bảo hiểm hết hạn hôm nay');
  });

  it('excludes missing dates', () => {
    const { total } = buildAttentionItems(
      [{ id: 1, plate_number: 'X', status: 'AVAILABLE', maintenance_status: 'OK' }],
      [{ id: 2, full_name: 'Y', status: 'ACTIVE' }]
    );
    assert.equal(total, 0);
  });

  it('builds maintenance messages', () => {
    const { items } = buildAttentionItems([okTruck(1, { maintenance_status: 'OVERDUE', km_until_maintenance: -1200 })], []);
    assert.ok(items[0].message.includes('Quá kỳ bảo dưỡng'));
    assert.ok(items[0].message.includes('km'));
    assert.equal(items[0].action, 'MAINTENANCE');
    assert.equal(items[0].tone, 'red');
    const due = buildAttentionItems([okTruck(2, { maintenance_status: 'DUE_SOON', km_until_maintenance: 300 })], []).items[0];
    assert.equal(due.message, 'Còn 300 km đến kỳ bảo dưỡng');
    assert.equal(due.tone, 'amber');
  });
});
