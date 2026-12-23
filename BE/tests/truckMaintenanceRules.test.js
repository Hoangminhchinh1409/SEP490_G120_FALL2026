const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const truckMaintenanceModel = require('../models/truckMaintenanceModel');
const { updateOdometer, recordMaintenance } = require('../services/fleet/truckMaintenanceService');

const DAY = 86400000;
const vnDay = (daysAgo) => new Date(Date.now() - daysAgo * DAY + 7 * 3600000).toISOString().slice(0, 10);

const restorers = [];
const stub = (prop, replacement) => {
  const original = truckMaintenanceModel[prop];
  truckMaintenanceModel[prop] = replacement;
  restorers.push(() => {
    truckMaintenanceModel[prop] = original;
  });
};

// Xe 1: đồng hồ nhập hôm qua 50.000 km, bảo dưỡng gần nhất 45.000 km cách đây 30 ngày
let truck;
let saved;
beforeEach(() => {
  saved = [];
  truck = {
    id: 1, plate_number: '29C-123.45', status: 'AVAILABLE', inspection_expiry: null,
    odometer_km: 50000, odometer_recorded_at: new Date(Date.now() - DAY), maintenance_interval_km: 10000,
    last_maintenance_km: 45000, last_maintenance_at: vnDay(30), km_since_reading: 0
  };
  stub('findTruckBasics', async () => truck);
  stub('findMaintenanceSnapshotById', async () => truck);
  stub('updateOdometerSettings', async (id, data) => {
    saved.push(data);
    return { id };
  });
  stub('recordMaintenance', async (id, data) => {
    saved.push(data);
    return { id, status: truck.status };
  });
});
afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

const rejects400 = async (fn, pattern) => {
  await assert.rejects(fn, (err) => {
    assert.equal(err.statusCode, 400, err.message);
    assert.match(err.message, pattern);
    return true;
  });
  assert.equal(saved.length, 0);
};

describe('Cập nhật số km đồng hồ', () => {
  it('từ chối số km nhỏ hơn lần nhập gần nhất', async () => {
    await rejects400(() => updateOdometer(1, { odometer_km: 46000 }), /50\.000/);
  });

  it('cho nhập số thật thấp hơn số km ước tính, miễn không thấp hơn lần nhập gần nhất', async () => {
    truck.km_since_reading = 1000;
    await updateOdometer(1, { odometer_km: 50500 });
    assert.equal(saved[0].odometerKm, 50500);
  });

  it('xe chưa từng nhập số km thì nhập được', async () => {
    Object.assign(truck, { odometer_km: null, odometer_recorded_at: null, last_maintenance_km: null });
    await updateOdometer(1, { odometer_km: 46000 });
    assert.equal(saved[0].odometerKm, 46000);
  });
});

describe('Ghi nhận bảo dưỡng', () => {
  for (const bad of ['2026-11-31', '2026-02-30', '2026-13-01']) {
    it(`từ chối ngày không tồn tại ${bad}`, async () => {
      truck.last_maintenance_at = null;
      await rejects400(() => recordMaintenance(1, { odometer_km: 50000, performed_at: bad }), /Ngày bảo dưỡng không hợp lệ/);
    });
  }

  it('bảo dưỡng hôm nay: từ chối số km nhỏ hơn đồng hồ', async () => {
    await rejects400(() => recordMaintenance(1, { odometer_km: 46000, performed_at: vnDay(0) }), /50\.000/);
  });

  it('bảo dưỡng hôm nay: số km hợp lệ trở thành số đồng hồ mới', async () => {
    await recordMaintenance(1, { odometer_km: 50200, performed_at: vnDay(0) });
    assert.equal(saved[0].odometerKm, 50200);
    assert.equal(saved[0].keepOdometer, false);
  });

  it('nhập bù lần bảo dưỡng cũ: lưu được nhưng giữ nguyên số đồng hồ hiện tại', async () => {
    await recordMaintenance(1, { odometer_km: 46000, performed_at: vnDay(20) });
    assert.equal(saved[0].odometerKm, 46000);
    assert.equal(saved[0].keepOdometer, true);
  });

  it('nhập bù lần bảo dưỡng cũ: số km không được lớn hơn đồng hồ đã nhập sau đó', async () => {
    await rejects400(() => recordMaintenance(1, { odometer_km: 51000, performed_at: vnDay(20) }), /50\.000/);
  });
});
