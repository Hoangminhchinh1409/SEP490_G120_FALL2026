import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildDeliveredOrdersWorkbook, DETAIL_SHEET, IMPORT_HEADERS } from '../src/views/manager/ordersWorkload/deliveredOrdersExcel.js';
import { parseReturnedWorkbook, toYmd, toMoney } from '../src/views/manager/ordersWorkload/accountingImport.js';

const order = (id, code, price, accounting = null) => ({
  id,
  order_code: code,
  status: 'DELIVERED',
  document_status: 'APPROVED',
  delivered_at: '2026-11-03T04:30:00.000Z',
  delivered_at_source: 'HISTORY',
  customer: { id, company_name: `Công ty ${id}` },
  dispatcher: { id: 5, name: 'Điều phối 1' },
  cargos: [],
  agreed_price: price,
  surcharge_total: 0,
  on_behalf_total: 0,
  approved_compensation: 0,
  fees: [],
  accounting
});

const report = {
  range: { from: '2026-11-01', to: '2026-11-30' },
  orders: [
    order(1, 'NEX-1', 5000000),
    order(2, 'NEX-2', 2000000),
    order(3, 'NEX-3', 1000000, { status: 'ACCEPTED', review_result: 'MATCHED', payment_status: 'PARTIAL', paid_amount: 400000, paid_date: '2026-11-20' })
  ]
};

const headerInfo = (ws) => {
  let headerRow = null;
  const cols = {};
  ws.eachRow((row, r) => {
    if (headerRow) return;
    row.eachCell((cell) => { if (cell.value === IMPORT_HEADERS.orderCode) headerRow = r; });
    if (headerRow) row.eachCell((cell, c) => { cols[cell.value] = c; });
  });
  return { headerRow, cols };
};

// Giả lập kế toán: mở file, điền các ô nền vàng, lưu lại
const fillLikeAccountant = async (buffer, fills) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.getWorksheet(DETAIL_SHEET);
  const { headerRow, cols } = headerInfo(ws);
  for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
    const f = fills[ws.getRow(r).getCell(cols[IMPORT_HEADERS.orderCode]).value];
    if (!f) continue;
    Object.entries(f).forEach(([title, value]) => { ws.getRow(r).getCell(cols[title]).value = value; });
  }
  return wb.xlsx.writeBuffer();
};

describe('File kế toán — xuất, điền, đọc lại', () => {
  it('điền sẵn kết quả kế toán đã xác nhận lần trước', async () => {
    const wb = buildDeliveredOrdersWorkbook(ExcelJS, { report });
    const ws = wb.getWorksheet(DETAIL_SHEET);
    const { headerRow, cols } = headerInfo(ws);
    const row3 = ws.getRow(headerRow + 3);
    assert.equal(row3.getCell(cols[IMPORT_HEADERS.orderCode]).value, 'NEX-3');
    assert.equal(row3.getCell(cols[IMPORT_HEADERS.review]).value, 'Đã khớp');
    assert.equal(row3.getCell(cols[IMPORT_HEADERS.payment]).value, 'Thu một phần');
    assert.equal(row3.getCell(cols[IMPORT_HEADERS.paidAmount]).value, 400000);
    assert.equal(ws.getRow(headerRow + 1).getCell(cols[IMPORT_HEADERS.review]).value, null);
  });

  it('đọc lại đúng dữ liệu kế toán điền', async () => {
    const exported = await buildDeliveredOrdersWorkbook(ExcelJS, { report }).xlsx.writeBuffer();
    const returned = await fillLikeAccountant(exported, {
      'NEX-1': {
        [IMPORT_HEADERS.review]: 'Đã khớp',
        [IMPORT_HEADERS.payment]: 'Đã thu đủ',
        [IMPORT_HEADERS.paidAmount]: 5000000,
        [IMPORT_HEADERS.paidDate]: new Date(Date.UTC(2026, 11, 2)),
        [IMPORT_HEADERS.paymentRef]: 'FT26337A1B2C'
      },
      'NEX-2': { [IMPORT_HEADERS.review]: 'Sai lệch', [IMPORT_HEADERS.note]: { richText: [{ text: 'Thiếu ' }, { text: 'biên bản' }] } }
    });

    const parsed = await parseReturnedWorkbook(ExcelJS, returned);
    assert.deepEqual(parsed.problems, []);
    assert.equal(parsed.rows.length, 3, 'dừng ở dòng tổng cộng');
    const [r1, r2, r3] = parsed.rows;
    assert.equal(r1.order_code, 'NEX-1');
    assert.equal(r1.review_result, 'Đã khớp');
    assert.equal(r1.payment_status, 'Đã thu đủ');
    assert.equal(r1.paid_amount, 5000000);
    assert.equal(r1.paid_date, '2026-12-02');
    assert.equal(r1.payment_ref, 'FT26337A1B2C');
    assert.equal(r1.file_revenue, 5000000, 'đọc kết quả công thức tổng doanh thu');
    assert.equal(r2.accountant_note, 'Thiếu biên bản');
    assert.equal(r3.paid_date, '2026-11-20', 'ngày điền sẵn đọc lại không lệch múi giờ');
  });

  it('file xuất trước khi đổi tên cột (Số chứng từ) vẫn đọc được mã giao dịch', async () => {
    const wb = buildDeliveredOrdersWorkbook(ExcelJS, { report });
    const ws = wb.getWorksheet(DETAIL_SHEET);
    const { headerRow, cols } = headerInfo(ws);
    assert.equal(ws.getRow(headerRow).getCell(cols[IMPORT_HEADERS.paymentRef]).value, 'Mã giao dịch ngân hàng');
    ws.getRow(headerRow).getCell(cols[IMPORT_HEADERS.paymentRef]).value = 'Số chứng từ';
    ws.getRow(headerRow + 1).getCell(cols[IMPORT_HEADERS.paymentRef]).value = 'FT-OLD-1';
    const parsed = await parseReturnedWorkbook(ExcelJS, await wb.xlsx.writeBuffer());
    assert.equal(parsed.rows[0].payment_ref, 'FT-OLD-1');
  });

  it('báo lỗi khi file không đúng mẫu', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Sheet1').addRow(['abc']);
    const buf = await wb.xlsx.writeBuffer();
    await assert.rejects(() => parseReturnedWorkbook(ExcelJS, buf), /Không tìm thấy sheet/);
  });

  it('chuẩn hóa ngày và số tiền', () => {
    assert.equal(toYmd('05/12/2026'), '2026-12-05');
    assert.equal(toYmd(46000), '2025-12-09');
    assert.equal(toMoney('1.200.000 đ'), 1200000);
    assert.equal(toMoney('abc'), 'abc'); // giữ chữ để máy chủ báo lỗi dòng
    assert.equal(toMoney('1000000.50'), '1000000.50');
    assert.equal(toMoney('1,500,000'), 1500000);
  });
});
