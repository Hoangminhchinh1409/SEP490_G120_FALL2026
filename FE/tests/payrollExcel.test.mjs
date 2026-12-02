import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildPayrollWorkbook, buildPayrollFilename } from '../src/views/manager/dashboard/managerReportExcel.js';

const payroll = {
  period: '2026-11',
  status: 'DRAFT',
  policy: {
    rate_per_km: 2000,
    cancelled_trip_flat: 500000,
    secondary_share_percent: 40,
    overnight_allowance: 100000
  },
  drivers: [
    {
      driver_id: 1,
      name: 'An',
      phone: '0900000001',
      completed_trips: 2,
      total_distance_km: 1100,
      km_pay: 1240000,
      cancelled_trips: 1,
      cancelled_pay: 500000,
      overnight_count: 2,
      overnight_pay: 200000,
      gross_pay: 1940000,
      incidents_company_fault: 1,
      trips: [
        { id: 1, code: 'TRIP-1', route: 'A → B', kind: 'COMPLETED', role: 'PRIMARY', planned_distance_km: 300, km: 300, share: 1, role_factor: 1, pay: 600000 },
        { id: 2, code: 'TRIP-2', route: 'A → C', kind: 'COMPLETED', role: 'SECONDARY', planned_distance_km: 800, km: 800, share: 1, role_factor: 0.4, pay: 640000 },
        { id: 3, code: 'TRIP-3', route: 'A → E', kind: 'CANCELLED', role: 'PRIMARY', planned_distance_km: 120, km: null, share: 1, role_factor: 1, pay: 500000 }
      ]
    },
    {
      driver_id: 2,
      name: 'Bình',
      phone: '0900000002',
      completed_trips: 1,
      total_distance_km: 50,
      km_pay: 100000,
      cancelled_trips: 0,
      cancelled_pay: 0,
      overnight_count: 0,
      overnight_pay: 0,
      gross_pay: 100000,
      trips: [{ id: 4, code: 'TRIP-4', route: 'A → D', kind: 'COMPLETED', role: 'PRIMARY', planned_distance_km: 50, km: 50, share: 1, role_factor: 1, pay: 100000 }]
    }
  ],
  summary: { gross_pay: 2040000 }
};

const roundTrip = async (wb) => {
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(await wb.xlsx.writeBuffer());
  return loaded;
};
const findRow = (ws, text) => {
  let found = null;
  ws.eachRow((row) => {
    if (!found && row.getCell(1).value === text) found = row;
  });
  return found;
};

describe('buildPayrollWorkbook (bảng lương nháp — theo km + chuyến huỷ)', () => {
  it('đặt tên file theo tháng', () => {
    assert.equal(buildPayrollFilename('2026-11'), 'NEXLOG_LuongTaiXe_Nhap_Thang-11-2026.xlsx');
  });

  it('sheet tổng hợp: tiền km, chuyến huỷ, phụ cấp, điều chỉnh, tổng bằng công thức; không còn lương ngày', async () => {
    const wb = await roundTrip(buildPayrollWorkbook(ExcelJS, { payroll, adjustments: { 1: -300000 } }));
    assert.deepEqual(wb.worksheets.map((w) => w.name), ['Lương tài xế (nháp)', 'Chi tiết chuyến']);
    const ws = wb.getWorksheet('Lương tài xế (nháp)');
    const titles = findRow(ws, 'STT').values.filter(Boolean);
    assert.ok(!titles.some((t) => /lương ngày|ngày chạy|thưởng|đúng giờ|khoán/i.test(String(t))), 'no daily wage / bonus columns');
    assert.ok(titles.includes('Tiền km') && titles.includes('Tiền chuyến huỷ'));
    const an = findRow(ws, 1);
    assert.equal(an.getCell(2).value, 'An');
    assert.equal(an.getCell(6).value, 1240000);
    assert.equal(an.getCell(8).value, 500000);
    assert.equal(an.getCell(11).value, -300000);
    assert.match(an.getCell(12).value.formula, /^F\d+\+H\d+\+J\d+\+K\d+$/);
    assert.equal(an.getCell(12).value.result, 1640000);
    assert.match(String(an.getCell(13).value), /sự cố lỗi công ty/);
    const total = findRow(ws, 'Tổng cộng (2 tài xế)');
    assert.equal(total.getCell(5).value.result, 1150);
    assert.equal(total.getCell(11).value.result, -300000);
    assert.equal(total.getCell(12).value.result, 1740000);

    const detail = wb.getWorksheet('Chi tiết chuyến');
    const byCode = {};
    detail.eachRow((row) => {
      if (String(row.getCell(2).value || '').startsWith('TRIP-')) byCode[row.getCell(2).value] = row;
    });
    assert.equal(byCode['TRIP-2'].getCell(5).value, 'Lái phụ');
    assert.equal(byCode['TRIP-2'].getCell(8).value, 0.4);
    assert.equal(byCode['TRIP-2'].getCell(9).value, 640000);
    assert.equal(byCode['TRIP-3'].getCell(4).value, 'Huỷ sau khi chạy');
    assert.equal(byCode['TRIP-3'].getCell(9).value, 500000);
  });

  it('kỳ không có tài xế vẫn ra file đọc được', async () => {
    const wb = await roundTrip(buildPayrollWorkbook(ExcelJS, { payroll: { ...payroll, drivers: [] } }));
    assert.ok(findRow(wb.getWorksheet('Lương tài xế (nháp)'), 'Không có tài xế nào có chuyến được trả tiền trong kỳ.'));
  });
});
