import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  buildManagerReportWorkbook,
  buildReportFilename,
  computeDelta,
  formatPeriodLabel
} from '../src/views/manager/dashboard/managerReportExcel.js';

const sampleDashboard = {
  period: '2026-11',
  generatedAt: '2026-11-30T03:15:00.000Z',
  previousPeriod: '2026-10',
  previousKpiCards: {
    revenueVnd: 100000000,
    revenuePerKmVnd: 20000,
    avgDispatcherSlaMinutes: 40,
    successfulDeliveries: 50,
    avgOrderCycleDays: 0,
    perfectOrderRatePercent: 80
  },
  kpiCards: {
    revenueVnd: 125000000,
    revenuePerKmVnd: 18000,
    avgDispatcherSlaMinutes: 30,
    successfulDeliveries: 50,
    avgOrderCycleDays: 1.5,
    orderCycleTime: '1,5 ngày',
    perfectOrderRatePercent: 75,
    perfectOrderCount: 45,
    perfectOrderBase: 60
  },
  fleetGauges: { truckUsePercent: 92, truckDaysUsed: 276, truckDaysAvailable: 300, vehicleFillPercent: 55 },
  incidentsByTypeChart: [
    { type: 'DAMAGE', label: 'Hàng hư hỏng', count: 3, color: '#EF4444' },
    { type: 'LOSS', label: 'Mất hàng', count: 1, color: '#F59E0B' },
    { type: 'ACCIDENT', label: 'Tai nạn', count: 0, color: '#3B82F6' }
  ],
  revenueTrendChart: [
    { date: '01/11', revenue: 5000000, orders: 2 },
    { date: '02/11', revenue: 0, orders: 0 },
    { date: '03/11', revenue: 7500000, orders: 3 }
  ]
};

const sampleDrivers = [
  { id: 1, name: 'Nguyễn Văn A', phone: '0912345678', license_number: '010203040506', license_class: 'C', has_activity: true, completed_trips: 12, completed_as_primary: 10, completed_as_secondary: 2, partial_trips: 0, total_distance_km: 845.5, working_days: 14, overnight_count: 2, trip_run_hours: 40.5, on_time_rate: 95, on_time_stops: 19, on_time_measured: 20, wait_over_limit: 0, continuous_driving_alerts: 0, incidents_company_fault: 0, claims_approved: 0 },
  { id: 2, name: 'Trần Thị B', phone: '0987654321', license_number: '060504030201', license_class: 'FC', has_activity: true, completed_trips: 8, completed_as_primary: 8, completed_as_secondary: 0, partial_trips: 1, total_distance_km: 512, working_days: 9, overnight_count: 0, trip_run_hours: 25, on_time_rate: 62, on_time_stops: 5, on_time_measured: 8, wait_over_limit: 2, continuous_driving_alerts: 1, incidents_company_fault: 1, claims_approved: 1 },
  { id: 3, name: 'Lê Văn C', phone: '0901112223', license_number: '111222333444', license_class: 'B2', has_activity: true, completed_trips: 0, completed_as_primary: 0, completed_as_secondary: 0, partial_trips: 0, total_distance_km: 0, working_days: 0, overnight_count: 0, trip_run_hours: 0, on_time_rate: null, on_time_stops: 0, on_time_measured: 0, wait_over_limit: 0, continuous_driving_alerts: 0, incidents_company_fault: 0, claims_approved: 0 },
  { id: 4, name: 'Phạm Văn D', phone: '0900000000', license_number: '999', license_class: 'C', has_activity: false, completed_trips: 0, total_distance_km: 0 }
];

const roundTrip = async (wb) => {
  const buffer = await wb.xlsx.writeBuffer();
  const loaded = new ExcelJS.Workbook();
  await loaded.xlsx.load(buffer);
  return loaded;
};

const findRow = (ws, firstCellText) => {
  let found = null;
  ws.eachRow((row) => {
    if (!found && row.getCell(1).value === firstCellText) found = row;
  });
  return found;
};

describe('computeDelta (same rules as the dashboard cards)', () => {
  it('compares relative change and marks the right direction as good', () => {
    assert.deepEqual(computeDelta(125, 100), { value: 0.25, mode: 'percent', level: 'good', label: '▲ Tăng · Tốt' });
    assert.equal(computeDelta(30, 40, { higherIsBetter: false }).level, 'good');
    assert.equal(computeDelta(50, 40, { higherIsBetter: false }).level, 'bad');
  });

  it('uses percentage points for rates and skips empty previous periods', () => {
    assert.equal(computeDelta(75, 80, { mode: 'points' }).value, -5);
    assert.equal(computeDelta(10, 0).value, null);
    assert.equal(computeDelta(10, null).label, 'Chưa có dữ liệu kỳ trước');
    assert.equal(computeDelta(50, 50).label, 'Không đổi');
  });
});

describe('buildManagerReportWorkbook', () => {
  it('names the file and period in Vietnamese', () => {
    assert.equal(buildReportFilename('2026-11'), 'NEXLOG_BaoCao_Thang-11-2026.xlsx');
    assert.equal(formatPeriodLabel('2026-11'), 'Tháng 11/2026');
  });

  it('produces a valid .xlsx with the 4 report sheets', async () => {
    const wb = await roundTrip(buildManagerReportWorkbook(ExcelJS, { dashboardData: sampleDashboard, drivers: sampleDrivers, period: '2026-11' }));
    assert.deepEqual(wb.worksheets.map((ws) => ws.name), ['Tổng quan', 'Doanh thu theo ngày', 'Sự cố theo loại', 'Bảng công chuyến']);
  });

  it('writes KPI values as real numbers with currency / percent formats and the comparison', async () => {
    const wb = await roundTrip(buildManagerReportWorkbook(ExcelJS, { dashboardData: sampleDashboard, drivers: sampleDrivers, period: '2026-11' }));
    const ws = wb.getWorksheet('Tổng quan');
    assert.match(String(ws.getCell('A2').value), /Tháng 11\/2026/);

    const revenue = findRow(ws, 'Doanh thu');
    assert.equal(revenue.getCell(2).value, 125000000);
    assert.match(revenue.getCell(2).numFmt, /#,##0/);
    assert.equal(revenue.getCell(3).value, 100000000);
    assert.equal(revenue.getCell(4).value, 0.25);
    assert.equal(revenue.getCell(5).value, '▲ Tăng · Tốt');

    const sla = findRow(ws, 'SLA điều phối (trung bình)');
    assert.equal(sla.getCell(5).value, '▼ Giảm · Tốt');

    const perfect = findRow(ws, 'Tỷ lệ đơn hoàn hảo');
    assert.equal(perfect.getCell(2).value, 0.75);
    assert.equal(perfect.getCell(4).value, -5);
    assert.match(perfect.getCell(4).numFmt, /điểm/);

    const cycle = findRow(ws, 'Thời gian nhận đơn → giao (TB)');
    assert.equal(cycle.getCell(3).value, '—', 'previous 0 means no data, not a comparison');

    const truck = findRow(ws, 'Sử dụng xe (ngày-xe)');
    assert.equal(truck.getCell(2).value, 0.92);
    assert.equal(truck.getCell(5).value, 'Quá tải');
  });

  it('adds totals with formulas on the daily revenue and incident sheets', async () => {
    const wb = await roundTrip(buildManagerReportWorkbook(ExcelJS, { dashboardData: sampleDashboard, drivers: sampleDrivers, period: '2026-11' }));
    const rev = findRow(wb.getWorksheet('Doanh thu theo ngày'), 'Tổng cộng');
    assert.match(rev.getCell(2).value.formula, /^SUM\(B\d+:B\d+\)$/);
    assert.equal(rev.getCell(2).value.result, 12500000);
    assert.equal(rev.getCell(3).value.result, 5);

    const inc = findRow(wb.getWorksheet('Sự cố theo loại'), 'Tổng cộng');
    assert.equal(inc.getCell(2).value.result, 4);
    const damage = findRow(wb.getWorksheet('Sự cố theo loại'), 'Hàng hư hỏng');
    assert.equal(damage.getCell(3).value.result, 0.75);
  });

  it('lists drivers with trips as a payroll-input sheet (no money columns), filters, frozen header and totals', async () => {
    const wb = await roundTrip(buildManagerReportWorkbook(ExcelJS, { dashboardData: sampleDashboard, drivers: sampleDrivers, driverSummary: { wait_limit_minutes: 45 }, period: '2026-11' }));
    const ws = wb.getWorksheet('Bảng công chuyến');
    const header = findRow(ws, 'STT');
    const titles = header.values.filter(Boolean);
    assert.ok(titles.includes('Lái phụ') && titles.includes('Ngày có chạy') && titles.includes('Chờ > 45 phút'));
    assert.ok(!titles.some((t) => /Ước tính|bán kính|lương/i.test(String(t))), 'no pay / radius columns');
    const b = findRow(ws, 2);
    assert.equal(b.getCell(2).value, 'Trần Thị B');
    assert.ok(!titles.some((t) => /đúng giờ/i.test(String(t))), 'no on-time columns (G47)');
    assert.equal(b.getCell(14).value, 2, 'column 14 is "Chờ > N phút"');
    assert.equal(b.getCell(15).value, 1, 'column 15 is "Chạm 4h"');
    assert.equal(findRow(ws, 4), null, 'drivers without trips are left out');
    assert.ok(ws.autoFilter, 'header has filters');
    assert.equal(ws.views[0].state, 'frozen');
    const total = findRow(ws, 'Tổng cộng (3 tài xế)');
    assert.equal(total.getCell(6).value.result, 20);
    assert.equal(total.getCell(8).value.result, 2);
    assert.equal(total.getCell(10).value.result, 1357.5);
  });

  it('still builds a readable file when the period has no data', async () => {
    const empty = { kpiCards: {}, fleetGauges: {}, incidentsByTypeChart: [], revenueTrendChart: [] };
    const wb = await roundTrip(buildManagerReportWorkbook(ExcelJS, { dashboardData: empty, drivers: [], period: '2026-12' }));
    assert.equal(wb.worksheets.length, 4);
    assert.ok(findRow(wb.getWorksheet('Doanh thu theo ngày'), 'Chưa có số liệu doanh thu trong kỳ.'));
    assert.ok(findRow(wb.getWorksheet('Bảng công chuyến'), 'Chưa có dữ liệu tài xế trong kỳ.'));
  });
});
