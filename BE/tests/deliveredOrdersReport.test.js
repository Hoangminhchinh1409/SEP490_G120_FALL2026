const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  isSuccessfullyDelivered,
  resolveDeliveredAt,
  isCollectionOnBehalf,
  feeLabel,
  parseRange
} = require('../services/oversight/deliveredOrdersReportService');

describe('Báo cáo đơn đã giao — đơn giao thành công', () => {
  it('nhận DELIVERED / COMPLETED', () => {
    assert.equal(isSuccessfullyDelivered({ status: 'DELIVERED' }), true);
    assert.equal(isSuccessfullyDelivered({ status: 'Completed' }), true);
  });
  it('loại đơn bị từ chối nhận, đang chạy hoặc có lý do hủy', () => {
    assert.equal(isSuccessfullyDelivered({ status: 'DELIVERED_EXCEPTION' }), false);
    assert.equal(isSuccessfullyDelivered({ status: 'IN_TRANSIT' }), false);
    assert.equal(isSuccessfullyDelivered({ status: 'DELIVERED', cancellation_reason: 'x' }), false);
  });
  it('CLOSED chỉ tính khi không phải đóng sau từ chối nhận / hủy', () => {
    assert.equal(isSuccessfullyDelivered({ status: 'CLOSED', order_status_history: [] }), true);
    assert.equal(isSuccessfullyDelivered({ status: 'CLOSED', order_status_history: [{ status: 'DELIVERED_EXCEPTION' }] }), false);
    assert.equal(
      isSuccessfullyDelivered({ status: 'CLOSED', order_status_history: [{ status: 'DELIVERED_EXCEPTION' }, { status: 'DELIVERED' }] }),
      true
    );
  });
});

describe('Báo cáo đơn đã giao — ngày giao', () => {
  it('ưu tiên lịch sử trạng thái, lấy lần mới nhất', () => {
    const r = resolveDeliveredAt({
      order_status_history: [
        { status: 'DELIVERED', changed_at: '2026-11-01T01:00:00Z' },
        { status: 'DELIVERED', changed_at: '2026-11-02T01:00:00Z' },
        { status: 'CLOSED', changed_at: '2026-11-09T01:00:00Z' }
      ],
      trip_stops: [{ stop_type: 'Drop-off', status: 'Done', actual_arrival: '2026-10-01T00:00:00Z' }]
    });
    assert.equal(r.source, 'HISTORY');
    assert.equal(r.at.toISOString(), '2026-11-02T01:00:00.000Z');
  });
  it('thiếu lịch sử thì lấy điểm trả hàng hoàn tất, rồi ảnh biên bản giao, cuối cùng lần cập nhật', () => {
    assert.equal(resolveDeliveredAt({ trip_stops: [{ stop_type: 'Drop-off', status: 'Done', actual_arrival: '2026-11-05T00:00:00Z' }, { stop_type: 'Pickup', status: 'Done', actual_arrival: '2026-11-06T00:00:00Z' }] }).at.toISOString(), '2026-11-05T00:00:00.000Z');
    assert.equal(resolveDeliveredAt({ delivery_evidences: [{ type: 'POD', captured_time: '2026-11-07T00:00:00Z' }] }).source, 'POD');
    assert.equal(resolveDeliveredAt({ updated_at: '2026-11-08T00:00:00Z' }).source, 'UPDATED_AT');
  });
});

describe('Báo cáo đơn đã giao — phụ phí & kỳ', () => {
  it('tách thu / chi hộ khỏi doanh thu', () => {
    assert.equal(isCollectionOnBehalf('COLLECTION_ON_BEHALF'), true);
    assert.equal(isCollectionOnBehalf('Trả kho thay khách'), true);
    assert.equal(isCollectionOnBehalf('SURCHARGE'), false);
    assert.equal(feeLabel('Waiting'), 'Phí chờ quá giờ miễn phí');
    assert.equal(feeLabel('Storage'), 'Phí lưu kho');
  });
  it('kỳ tính theo ngày giờ Việt Nam, bao gồm cả ngày cuối', () => {
    const r = parseRange('2026-11-01', '2026-11-30');
    assert.equal(r.start.toISOString(), '2026-10-31T17:00:00.000Z');
    assert.equal(r.endExclusive.toISOString(), '2026-11-30T17:00:00.000Z');
    assert.equal(parseRange(), null);
  });
  it('báo lỗi rõ ràng khi ngày sai', () => {
    assert.throws(() => parseRange('2026-02-30', '2026-03-01'), /không hợp lệ/);
    assert.throws(() => parseRange('2026-11-10', '2026-11-01'), /phải sau/);
    assert.throws(() => parseRange('2026-11-10'), /đủ ngày/);
    assert.throws(() => parseRange('2024-01-01', '2026-01-01'), /tối đa 1 năm/);
  });
});
