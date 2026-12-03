const test = require('node:test');
const assert = require('node:assert/strict');
const { buildMaintenanceInfo, dueSoonThreshold } = require('../services/fleet/truckMaintenanceService');

const row = (over = {}) => ({
  odometer_km: 50000,
  odometer_recorded_at: '2026-11-01T00:00:00Z',
  maintenance_interval_km: 10000,
  last_maintenance_km: 45000,
  last_maintenance_at: '2026-10-15',
  maintenance_started_at: null,
  km_since_reading: '0',
  ...over
});

test('chưa có ODO thì trạng thái NO_ODOMETER, không tính kỳ kế', () => {
  const info = buildMaintenanceInfo(row({ odometer_km: null, last_maintenance_km: null }), 'AVAILABLE');
  assert.equal(info.maintenance_status, 'NO_ODOMETER');
  assert.equal(info.current_odometer_km, null);
  assert.equal(info.next_maintenance_km, null);
});

test('có ODO nhưng chưa ghi nhận lần bảo dưỡng nào thì NO_HISTORY', () => {
  const info = buildMaintenanceInfo(row({ last_maintenance_km: null }), 'AVAILABLE');
  assert.equal(info.maintenance_status, 'NO_HISTORY');
  assert.equal(info.current_odometer_km, 50000);
});

test('ODO hiện tại cộng dồn quãng đường chuyến sau lần ghi', () => {
  const info = buildMaintenanceInfo(row({ km_since_reading: '1234.6' }), 'AVAILABLE');
  assert.equal(info.current_odometer_km, 51235);
  assert.equal(info.next_maintenance_km, 55000);
  assert.equal(info.km_until_maintenance, 3765);
  assert.equal(info.maintenance_status, 'OK');
});

test('còn trong ngưỡng 10% chu kỳ thì DUE_SOON', () => {
  const info = buildMaintenanceInfo(row({ km_since_reading: 4100 }), 'AVAILABLE');
  assert.equal(info.km_until_maintenance, 900);
  assert.equal(info.maintenance_status, 'DUE_SOON');
});

test('vượt kỳ bảo dưỡng thì OVERDUE với số km âm', () => {
  const info = buildMaintenanceInfo(row({ km_since_reading: 5300 }), 'AVAILABLE');
  assert.equal(info.km_until_maintenance, -300);
  assert.equal(info.maintenance_status, 'OVERDUE');
});

test('ngưỡng sắp đến kỳ tối thiểu 500 km', () => {
  assert.equal(dueSoonThreshold(3000), 500);
  assert.equal(dueSoonThreshold(20000), 2000);
});

test('giờ nằm xưởng chỉ tính khi xe đang ở trạng thái bảo dưỡng', () => {
  const started = new Date(Date.now() - 5 * 3600 * 1000 - 60000).toISOString();
  assert.equal(buildMaintenanceInfo(row({ maintenance_started_at: started }), 'MAINTENANCE').downtime_hours, 5);
  assert.equal(buildMaintenanceInfo(row({ maintenance_started_at: started }), 'AVAILABLE').downtime_hours, null);
});
