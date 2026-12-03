import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  buildDeliveredOrdersWorkbook,
  buildDeliveredReportFilename,
  formatRangeLabel,
  orderReviewNotes
} from '../src/views/manager/ordersWorkload/deliveredOrdersExcel.js';

const order = (over = {}) => ({
  id: 1,
  order_code: 'NEX-1',
  order_type: 'Import',
  status: 'DELIVERED',
  document_status: 'APPROVED',
  created_at: '2026-11-01T02:00:00.000Z',
  delivered_at: '2026-11-03T04:30:00.000Z',
  delivered_at_source: 'HISTORY',
  customer: { id: 1, company_name: 'Công ty A', tax_code: '0101' },
  dispatcher: { id: 5, name: 'Điều phối 1', phone: '090' },
  receiver_name: 'Người nhận',
  pickup: { name: 'Kho A', address: 'Hà Nội' },
  delivery: { name: 'Kho B', address: 'Bắc Ninh' },
  cargos: [{ cargo_name: 'Máy', quantity: 2, unit: 'kiện', actual_weight_kg: 100, chargeable_weight_kg: 120, declared_value: 0 }],
  total_quantity: 2,
  total_actual_weight_kg: 100,
  total_chargeable_weight_kg: 120,
  total_declared_value: 0,
  trip_codes: ['TRIP-1'],
  truck_plates: ['29C-1'],
  driver_names: ['Tài xế 1'],
  agreed_price: 5000000,
  surcharge_total: 300000,
  on_behalf_total: 0,
  approved_compensation: 0,
  fees: [{ label: 'Phí chờ quá giờ miễn phí', amount: 300000, is_collection_on_behalf: false, confirmed_at: '2026-11-03T05:00:00.000Z' }],
  ...over
});

const report = {
  range: { from: '2026-11-01', to: '2026-11-30' },
  orders: [order(), order({ id: 2, order_code: 'NEX-2', customer: { id: 2, company_name: 'Công ty B' }, agreed_price: 2000000, surcharge_total: 0, fees: [], document_status: 'Pending Documents' })]
};

describe('Excel đơn đã giao', () => {
  it('tên file và nhãn kỳ', () => {
    assert.equal(buildDeliveredReportFilename(report.range), 'NEXLOG_DonDaGiao_01-11-2026_den_30-11-2026.xlsx');
    assert.equal(formatRangeLabel(report.range), 'Từ 01/11/2026 đến 30/11/2026');
    assert.equal(formatRangeLabel(null), 'Toàn bộ thời gian');
  });

  it('dựng đủ 4 sheet theo đúng thứ tự, tổng khớp dữ liệu', async () => {
    const wb = buildDeliveredOrdersWorkbook(ExcelJS, { report, exporterName: 'Quản lý A', exportedAt: new Date('2026-12-01T03:00:00Z') });
    assert.deepEqual(wb.worksheets.map((w) => w.name), ['Tổng hợp', 'Chi tiết đơn hàng', 'Phụ phí', 'Hàng hóa']);

    const detail = wb.getWorksheet('Chi tiết đơn hàng');
    let revenueTotal = null;
    detail.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.value?.formula?.startsWith('SUBTOTAL') && cell.value.result === 7300000) revenueTotal = cell.value;
      });
    });
    assert.ok(revenueTotal, 'dòng tổng doanh thu = 5.000.000 + 300.000 + 2.000.000');

    // Ngày giao hiển thị theo giờ VN (04:30Z → 11:30)
    let deliveredCell = null;
    detail.eachRow((row) => row.eachCell((cell) => {
      if (cell.value instanceof Date && cell.numFmt === 'dd/mm/yyyy hh:mm' && !deliveredCell) deliveredCell = cell.value;
    }));
    assert.equal(deliveredCell.toISOString(), '2026-11-03T11:30:00.000Z');

    const buf = await wb.xlsx.writeBuffer();
    assert.ok(buf.byteLength > 5000);
  });

  it('gắn lưu ý cho đơn cần kế toán xem kỹ', () => {
    assert.deepEqual(orderReviewNotes(order()), []);
    assert.deepEqual(orderReviewNotes(order({ document_status: 'Pending Documents', delivered_at_source: 'UPDATED_AT' })), [
      'Ngày giao lấy theo lần cập nhật cuối của đơn',
      'Chứng từ: Chờ chứng từ'
    ]);
  });

  it('không có đơn vẫn tạo được file', async () => {
    const wb = buildDeliveredOrdersWorkbook(ExcelJS, { report: { range: report.range, orders: [] } });
    assert.equal(wb.worksheets.length, 4);
    await wb.xlsx.writeBuffer();
  });
});
