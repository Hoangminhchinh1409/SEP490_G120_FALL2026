// Cache danh sách chuyến (tripService.getAllTrips) phải làm mới khi BẤT KỲ đường nào ghi vào bảng nguồn
// (tài xế lấy/giao hàng, sự cố, huỷ đơn…), không chỉ khi Dispatcher tạo/sửa chuyến.
const { describe, it, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../config/prisma');
const tripModel = require('../models/tripModel');
const tripService = require('../services/tripService');
const { emitModelWrite, onModelWrite } = require('../utils/dbWriteEvents');

const origFind = tripModel.findAllTrips;
let dbReads = 0;

describe('Trip list cache invalidation', () => {
  beforeEach(() => {
    dbReads = 0;
    tripModel.findAllTrips = async () => { dbReads += 1; return []; };
  });

  after(async () => {
    tripModel.findAllTrips = origFind;
    await prisma.$disconnect().catch(() => {});
  });

  it('serves the second read from cache when nothing was written', async () => {
    // Đợi qua thời gian tạm ngưng cache của các test khác (nếu có)
    tripService.invalidateTripsCache();
    await new Promise((r) => setTimeout(r, 10050));
    await tripService.getAllTrips();
    await tripService.getAllTrips();
    assert.equal(dbReads, 1);
  });

  it('re-reads after a driver/incident write to a source table, and does not re-cache right away', async () => {
    await tripService.getAllTrips(); // cached from previous test
    assert.equal(dbReads, 0);
    emitModelWrite('trip_stops', 'update'); // vd: tài xế bấm Arrived / lấy hàng
    await tripService.getAllTrips();
    await tripService.getAllTrips();
    assert.equal(dbReads, 2, 'within the cooldown each read goes to the DB');
  });

  it('ignores writes to unrelated tables', async () => {
    tripService.invalidateTripsCache();
    await new Promise((r) => setTimeout(r, 10050));
    await tripService.getAllTrips();
    emitModelWrite('blogs', 'update');
    await tripService.getAllTrips();
    assert.equal(dbReads, 1);
  });

  it('the Prisma client emits write events (no-op update matching no row)', async () => {
    const seen = [];
    const off = onModelWrite((e) => seen.push(e));
    try {
      await prisma.trips.updateMany({ where: { id: -1n }, data: { updated_at: new Date() } });
    } finally {
      off();
    }
    assert.deepEqual(seen, [{ model: 'trips', operation: 'updateMany' }]);
  });
});
