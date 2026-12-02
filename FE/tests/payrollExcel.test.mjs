import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildPayrollWorkbook, buildPayrollFilename } from '../src/views/manager/dashboard/managerReportExcel.js';

const payroll = {
  period: '2026-11',
  status: 'DRAFT',
  policy: {
    daily_wage: 200000,
    short_trip_threshold_km: 100,
    short_trip_flat: 150000,
    long_trip_rate_per_km: 2000,
    secondary_share_percent: 40,
    overnight_allowance: 100000
  },
  drivers: [
    {
      driver_id: 1,
      name: 'An',
      phone: '0900000001',
      working_days: 14,
      overnight_count: 2,
      days_pay: 2800000,
      trip_pay: 2740000,
      overnight_pay: 200000,
      gross_pay: 5740000,
      incidents_company_fault: 1,
      trips: [
        { id: 1, code: 'TRIP-1', route: 'A → B', role: 'PRIMARY', planned_distance_km: 300, km: 300, tier: 'LONG', share: 1, role_factor: 1, pay: 600000 },
        { id: 2, code: 'TRIP-2', route: 'A → C', role: 'SECONDARY', planned_distance_km: 800, km: 800, tier: 'LONG', share: 1, role_factor: 0.4, pay: 640000 }
      ]
    },
    {
      driver_id: 2,
      name: 'Bình',
      phone: '0900000002',
      working_days: 1,
      overnight_count: 0,
      days_pay: 200000,
      trip_pay: 150000,
      overnight_pay: 0,
      gross_pay: 350000,
      trips: [{ id: 3, code: 'TRIP-3', route: 'A → D', role: 'PRIMARY', planned_distance_km: 50, km: 50, tier: 'SHORT', share: 1, role_factor: 1, pay: 150000 }]
    }
  ],
  summary: { gross_pay: 6090000 }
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

describe('buildPayrollWorkbook (bảng lương nháp)', () => {
  it('đặt tên file theo tháng', () => {
    assert.equal(buildPayrollFilename('2026-11'), 'NEXLOG_LuongTaiXe_Nhap_Thang-11-2026.xlsx');
  });

  it('có sheet tổng hợp với điều chỉnh, tổng bằng công thức và sheet chi tiết chuyến', async () => {
    const wb = await roundTrip(buildPayrollWorkbook(ExcelJS, { payroll, adjustments: { 1: -300000 } }));
    assert.deepEqual(wb.worksheets.map((w) => w.name), ['Lương tài xế (nháp)', 'Chi tiết khoán chuyến']);
    const ws = wb.getWorksheet('Lương tài xế (nháp)');
    const an = findRow(ws, 1);
    assert.equal(an.getCell(2).value, 'An');
    const titles = findRow(ws, 'STT').values.filter(Boolean);
    assert.ok(!titles.some((t) => /thưởng|đúng giờ/i.test(String(t))), 'no on-time bonus column (G47)');
    assert.equal(an.getCell(10).value, -300000);
    assert.match(an.getCell(11).value.formula, /^E\d+\+G\d+\+I\d+\+J\d+$/);
    assert.equal(an.getCell(11).value.result, 5440000);
    assert.match(String(an.getCell(12).value), /sự cố lỗi công ty/);
    const total = findRow(ws, 'Tổng cộng (2 tài xế)');
    assert.equal(total.getCell(10).value.result, -300000);
    assert.equal(total.getCell(11).value.result, 5790000);

    const detail = wb.getWorksheet('Chi tiết khoán chuyến');
    let secondary = null;
    detail.eachRow((row) => {
      if (row.getCell(2).value === 'TRIP-2') secondary = row;
    });
    assert.equal(secondary.getCell(4).value, 'Lái phụ');
    assert.equal(secondary.getCell(8).value, 0.4);
    assert.equal(secondary.getCell(9).value, 640000);
  });

  it('kỳ không có tài xế vẫn ra file đọc được', async () => {
    const wb = await roundTrip(buildPayrollWorkbook(ExcelJS, { payroll: { ...payroll, drivers: [] } }));
    assert.ok(findRow(wb.getWorksheet('Lương tài xế (nháp)'), 'Không có tài xế nào có chuyến tính công trong kỳ.'));
  });
});
