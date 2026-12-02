// Báo cáo Excel của Dashboard Quản lý (Screen 16 + Screen 41).
// Một file .xlsx gồm 4 sheet: Tổng quan · Doanh thu theo ngày · Sự cố theo loại · Bảng công chuyến.
// Số liệu ghi dạng SỐ (kèm định dạng tiền / %) để người dùng vẫn cộng, lọc, vẽ biểu đồ trong Excel.
// buildManagerReportWorkbook nhận ExcelJS làm tham số để trang chỉ tải thư viện khi bấm "Xuất báo cáo".

// ---------------------------------------------------------------------------
// Bảng màu & định dạng
// ---------------------------------------------------------------------------
const COLORS = {
  brand: 'FF1E3A5F', // xanh đậm thương hiệu (banner, tiêu đề bảng)
  brandSoft: 'FFE8EEF6', // nền tiêu đề mục
  border: 'FFD0D7E2',
  zebra: 'FFF7F9FC',
  muted: 'FF64748B',
  text: 'FF0F172A',
  white: 'FFFFFFFF',
  totalFill: 'FFEEF2F7',
  goodText: 'FF047857',
  goodFill: 'FFD1FAE5',
  badText: 'FFB91C1C',
  badFill: 'FFFEE2E2',
  warnText: 'FFB45309',
  warnFill: 'FFFEF3C7'
};

const FONT = 'Arial';

const NUM_FMT = {
  vnd: '#,##0" đ"',
  int: '#,##0',
  km: '#,##0.0" km"',
  hours: '#,##0.0" giờ"',
  minutes: '#,##0" phút"',
  days: '#,##0.0" ngày"',
  orders: '#,##0" đơn"',
  percent: '0.0%',
  deltaPercent: '+0.0%;-0.0%;0.0%',
  deltaPoints: '+0.0" điểm";-0.0" điểm";0.0" điểm"'
};

const STATUS_STYLE = {
  good: { text: COLORS.goodText, fill: COLORS.goodFill },
  warn: { text: COLORS.warnText, fill: COLORS.warnFill },
  bad: { text: COLORS.badText, fill: COLORS.badFill },
  neutral: { text: COLORS.muted, fill: COLORS.zebra }
};

// Ngưỡng đội xe — giống FLEET_THRESHOLDS trên màn hình (ManagerKpiAndGaugesSection)
const fleetStatus = {
  truckUse: (v) => {
    if (v > 85) return { level: 'bad', label: 'Quá tải' };
    if (v >= 40) return { level: 'good', label: 'Tối ưu' };
    return { level: 'warn', label: 'Dư xe' };
  },
  vehicleFill: (v) => (v >= 60 ? { level: 'good', label: 'Hiệu quả cao' } : { level: 'warn', label: 'Nên ghép thêm' })
};

const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thinBorder = {
  top: { style: 'thin', color: { argb: COLORS.border } },
  left: { style: 'thin', color: { argb: COLORS.border } },
  bottom: { style: 'thin', color: { argb: COLORS.border } },
  right: { style: 'thin', color: { argb: COLORS.border } }
};

// Tổng độ rộng (đơn vị ký tự Excel) của các cột 1..lastCol — để ước lượng số dòng khi chữ xuống dòng
const totalWidth = (ws, lastCol) => {
  let w = 0;
  for (let c = 1; c <= lastCol; c += 1) w += ws.getColumn(c).width || 10;
  return w;
};
// Chiều cao dòng đủ chứa đoạn chữ dài trong ô gộp (Excel không tự giãn dòng cho ô gộp)
const fitRowHeight = (ws, row, text, lastCol, { lineHeight = 13, minHeight = 16, fontScale = 1 } = {}) => {
  const charsPerLine = Math.max(10, Math.floor(totalWidth(ws, lastCol) * 1.15 / fontScale));
  const lines = Math.max(1, Math.ceil(String(text || '').length / charsPerLine));
  ws.getRow(row).height = Math.max(minHeight, lines * lineHeight + 4);
};

const toNumber = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// "2026-11" → "Tháng 11/2026"; "T11/2026" cho cột so sánh
export const formatPeriodLabel = (period) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(period || ''));
  return m ? `Tháng ${m[2]}/${m[1]}` : String(period || '');
};
const shortPeriodLabel = (period) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(period || ''));
  return m ? `T${m[2]}/${m[1]}` : null;
};

export const buildReportFilename = (period) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(period || ''));
  return m ? `NEXLOG_BaoCao_Thang-${m[2]}-${m[1]}.xlsx` : 'NEXLOG_BaoCao.xlsx';
};

/**
 * So sánh với kỳ trước — cùng quy tắc với DeltaLine trên màn hình:
 * - Kỳ trước = 0 / không có → không so sánh (0 thường là "chưa có dữ liệu").
 * - mode 'percent': chênh lệch tương đối; 'points': chênh lệch điểm % (chỉ số vốn là %).
 * Trả về { value, mode, level: 'good'|'bad'|'neutral', label }.
 */
export const computeDelta = (current, previous, { higherIsBetter = true, mode = 'percent' } = {}) => {
  const prev = Number(previous);
  if (previous == null || !Number.isFinite(prev) || prev <= 0) {
    return { value: null, mode, level: 'neutral', label: 'Chưa có dữ liệu kỳ trước' };
  }
  const cur = toNumber(current);
  const raw = mode === 'points' ? cur - prev : (cur - prev) / prev;
  const rounded = mode === 'points' ? Math.round(raw * 10) / 10 : Math.round(raw * 1000) / 1000;
  if (rounded === 0) return { value: 0, mode, level: 'neutral', label: 'Không đổi' };
  const isUp = rounded > 0;
  const isGood = isUp === higherIsBetter;
  return { value: rounded, mode, level: isGood ? 'good' : 'bad', label: `${isUp ? '▲ Tăng' : '▼ Giảm'} · ${isGood ? 'Tốt' : 'Cần chú ý'}` };
};

// ---------------------------------------------------------------------------
// Khối dựng dùng chung
// ---------------------------------------------------------------------------
const addBanner = (ws, { title, subtitle, meta, lastCol }) => {
  ws.mergeCells(1, 1, 1, lastCol);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: FONT, size: 16, bold: true, color: { argb: COLORS.white } };
  titleCell.fill = fill(COLORS.brand);
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 32;

  ws.mergeCells(2, 1, 2, lastCol);
  const subCell = ws.getCell(2, 1);
  subCell.value = subtitle;
  subCell.font = { name: FONT, size: 11, bold: true, color: { argb: COLORS.brand } };
  subCell.fill = fill(COLORS.brandSoft);
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 22;

  ws.mergeCells(3, 1, 3, lastCol);
  const metaCell = ws.getCell(3, 1);
  metaCell.value = meta;
  metaCell.font = { name: FONT, size: 9, italic: true, color: { argb: COLORS.muted } };
  metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  fitRowHeight(ws, 3, meta, lastCol, { lineHeight: 13, minHeight: 18, fontScale: 0.9 });
  return 5; // dòng trống ở 4, nội dung bắt đầu dòng 5
};

const addSectionTitle = (ws, row, text, lastCol) => {
  ws.mergeCells(row, 1, row, lastCol);
  const cell = ws.getCell(row, 1);
  cell.value = text.toUpperCase();
  cell.font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } };
  cell.border = { bottom: { style: 'medium', color: { argb: COLORS.brand } } };
  cell.alignment = { vertical: 'middle' };
  ws.getRow(row).height = 20;
  return row + 1;
};

const styleHeaderRow = (row) => {
  row.height = 30;
  row.eachCell((cell) => {
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.white } };
    cell.fill = fill(COLORS.brand);
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });
};

const styleBodyRow = (row, index, colCount) => {
  row.height = 20;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = row.getCell(c);
    cell.font = { name: FONT, size: 10, color: { argb: COLORS.text }, ...(cell.font || {}) };
    cell.border = thinBorder;
    if (index % 2 === 1 && !cell.fill) cell.fill = fill(COLORS.zebra);
    cell.alignment = { vertical: 'middle', ...(cell.alignment || {}) };
  }
};

const styleTotalRow = (row, colCount) => {
  row.height = 22;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = row.getCell(c);
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } };
    cell.fill = fill(COLORS.totalFill);
    cell.border = { ...thinBorder, top: { style: 'medium', color: { argb: COLORS.brand } } };
    cell.alignment = { vertical: 'middle', ...(cell.alignment || {}) };
  }
};

const applyStatus = (cell, level) => {
  const s = STATUS_STYLE[level] || STATUS_STYLE.neutral;
  cell.font = { name: FONT, size: 10, bold: true, color: { argb: s.text } };
  cell.fill = fill(s.fill);
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
};

const addNotes = (ws, startRow, notes, lastCol) => {
  let r = startRow;
  notes.forEach((note) => {
    ws.mergeCells(r, 1, r, lastCol);
    const cell = ws.getCell(r, 1);
    cell.value = note;
    cell.font = { name: FONT, size: 9, italic: true, color: { argb: COLORS.muted } };
    cell.alignment = { vertical: 'top', wrapText: true };
    fitRowHeight(ws, r, note, lastCol, { lineHeight: 13, minHeight: 16, fontScale: 0.9 });
    r += 1;
  });
  return r;
};

const setupPrint = (ws, { landscape = false, repeatRow, onePage = false } = {}) => {
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: landscape ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: onePage ? 1 : 0,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
  };
  if (repeatRow) ws.pageSetup.printTitlesRow = `${repeatRow}:${repeatRow}`;
  ws.headerFooter = { oddFooter: '&L&8NEXLOG · Báo cáo quản lý&R&8Trang &P/&N' };
};

// ---------------------------------------------------------------------------
// Sheet 1 — Tổng quan
// ---------------------------------------------------------------------------
const buildOverviewSheet = (wb, ctx) => {
  const { dashboardData, periodLabel, metaText } = ctx;
  const k = dashboardData.kpiCards || {};
  const g = dashboardData.fleetGauges || {};
  const prev = dashboardData.previousKpiCards || null;
  const prevLabel = shortPeriodLabel(dashboardData.previousPeriod) || 'Kỳ trước';
  const prevValue = (key) => {
    if (!prev) return null;
    const v = Number(prev[key]);
    return Number.isFinite(v) && v > 0 ? v : null;
  };

  const ws = wb.addWorksheet('Tổng quan', { properties: { tabColor: { argb: COLORS.brand } }, views: [{ showGridLines: false }] });
  ws.columns = [
    { key: 'name', width: 34 },
    { key: 'current', width: 20 },
    { key: 'previous', width: 20 },
    { key: 'delta', width: 16 },
    { key: 'status', width: 24 },
    { key: 'note', width: 52 }
  ];
  const LAST = 6;
  let r = addBanner(ws, { title: 'NEXLOG · BÁO CÁO HIỆU SUẤT VẬN HÀNH', subtitle: `Kỳ báo cáo: ${periodLabel}`, meta: metaText, lastCol: LAST });

  // --- Bảng KPI ---
  r = addSectionTitle(ws, r, 'Chỉ số vận hành & doanh thu', LAST);
  const header = ws.getRow(r);
  header.values = ['Chỉ số', 'Kỳ này', `Kỳ trước (${prevLabel})`, 'Thay đổi', 'Đánh giá', 'Cách tính'];
  styleHeaderRow(header);
  r += 1;

  const perfectBase = toNumber(k.perfectOrderBase);
  const hasCycle = toNumber(k.avgOrderCycleDays) > 0;
  const kpis = [
    { name: 'Doanh thu', key: 'revenueVnd', fmt: NUM_FMT.vnd, note: 'Tổng doanh thu đơn trong kỳ, chưa gồm tiền thu hộ' },
    { name: 'Doanh thu / km kế hoạch', key: 'revenuePerKmVnd', fmt: NUM_FMT.vnd, note: 'Doanh thu nội bộ ÷ km kế hoạch (VietMap)' },
    { name: 'SLA điều phối (trung bình)', key: 'avgDispatcherSlaMinutes', fmt: NUM_FMT.minutes, higherIsBetter: false, note: 'Từ lúc đơn sẵn sàng lập kế hoạch đến lúc gán xe' },
    { name: 'Đơn giao thành công', key: 'successfulDeliveries', fmt: NUM_FMT.orders, note: 'Đơn nội bộ hoàn tất trong kỳ' },
    {
      name: 'Thời gian nhận đơn → giao (TB)',
      key: 'avgOrderCycleDays',
      fmt: NUM_FMT.days,
      higherIsBetter: false,
      emptyText: hasCycle ? null : (k.orderCycleTime || 'Chưa có đơn hoàn thành'),
      note: 'Từ lúc tạo đơn đến lúc đã giao'
    },
    {
      name: 'Tỷ lệ đơn hoàn hảo',
      key: 'perfectOrderRatePercent',
      fmt: NUM_FMT.percent,
      asPercent: true,
      mode: 'points',
      note: perfectBase > 0
        ? `${toNumber(k.perfectOrderCount)}/${perfectBase} đơn đạt chuẩn (đúng hạn, đủ hàng, không sự cố, đủ chứng từ)`
        : 'Chưa có đơn trong kỳ'
    }
  ];

  kpis.forEach((kpi, i) => {
    const row = ws.getRow(r);
    const current = toNumber(k[kpi.key]);
    const previous = prevValue(kpi.key);
    const delta = computeDelta(current, previous, { higherIsBetter: kpi.higherIsBetter !== false, mode: kpi.mode || 'percent' });
    const scale = kpi.asPercent ? 1 / 100 : 1;

    row.getCell(1).value = kpi.name;
    row.getCell(1).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.text } };
    if (kpi.emptyText) {
      row.getCell(2).value = kpi.emptyText;
      row.getCell(2).alignment = { horizontal: 'right' };
      row.getCell(2).font = { name: FONT, size: 10, italic: true, color: { argb: COLORS.muted } };
    } else {
      row.getCell(2).value = current * scale;
      row.getCell(2).numFmt = kpi.fmt;
      row.getCell(2).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } };
    }
    if (previous != null) {
      row.getCell(3).value = previous * scale;
      row.getCell(3).numFmt = kpi.fmt;
    } else {
      row.getCell(3).value = '—';
      row.getCell(3).alignment = { horizontal: 'center' };
      row.getCell(3).font = { name: FONT, size: 10, color: { argb: COLORS.muted } };
    }
    if (delta.value != null && !kpi.emptyText) {
      row.getCell(4).value = delta.value;
      row.getCell(4).numFmt = delta.mode === 'points' ? NUM_FMT.deltaPoints : NUM_FMT.deltaPercent;
      row.getCell(4).alignment = { horizontal: 'center' };
    } else {
      row.getCell(4).value = '—';
      row.getCell(4).alignment = { horizontal: 'center' };
    }
    row.getCell(5).value = kpi.emptyText ? 'Chưa có dữ liệu' : delta.label;
    row.getCell(6).value = kpi.note;
    row.getCell(6).alignment = { wrapText: true };
    row.getCell(6).font = { name: FONT, size: 9, color: { argb: COLORS.muted } };
    styleBodyRow(row, i, LAST);
    applyStatus(row.getCell(5), kpi.emptyText ? 'neutral' : delta.level);
    if (delta.level !== 'neutral' && !kpi.emptyText) {
      row.getCell(4).font = { name: FONT, size: 10, bold: true, color: { argb: STATUS_STYLE[delta.level].text } };
    }
    row.height = 30;
    r += 1;
  });

  // --- Bảng đội xe ---
  r += 1;
  r = addSectionTitle(ws, r, 'Hiệu suất khai thác đội xe', LAST);
  const fleetHeader = ws.getRow(r);
  fleetHeader.values = ['Chỉ số', 'Giá trị', 'Chi tiết', '', 'Đánh giá', 'Ngưỡng & cách tính'];
  ws.mergeCells(r, 3, r, 4);
  styleHeaderRow(fleetHeader);
  r += 1;

  const truckUse = toNumber(g.truckUsePercent);
  const vehicleFill = toNumber(g.vehicleFillPercent);
  const fleetRows = [
    {
      name: 'Sử dụng xe (ngày-xe)',
      value: truckUse,
      detail: toNumber(g.truckDaysAvailable) > 0
        ? `${toNumber(g.truckDaysUsed)}/${toNumber(g.truckDaysAvailable)} ngày-xe có chuyến`
        : 'Chưa có xe sẵn sàng trong kỳ',
      status: fleetStatus.truckUse(truckUse),
      note: 'Số ngày xe có chuyến ÷ số ngày xe sẵn sàng. Dưới 40%: dư xe · 40–85%: tối ưu · trên 85%: quá tải'
    },
    {
      name: 'Độ đầy xe',
      value: vehicleFill,
      detail: 'Khối lượng thực chở ÷ tải trọng cho phép',
      status: fleetStatus.vehicleFill(vehicleFill),
      note: 'Từ 60%: hiệu quả cao · dưới 60%: nên ghép thêm hàng'
    }
  ];
  fleetRows.forEach((f, i) => {
    const row = ws.getRow(r);
    row.getCell(1).value = f.name;
    row.getCell(1).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.text } };
    row.getCell(2).value = f.value / 100;
    row.getCell(2).numFmt = NUM_FMT.percent;
    row.getCell(2).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } };
    ws.mergeCells(r, 3, r, 4);
    row.getCell(3).value = f.detail;
    row.getCell(5).value = f.status.label;
    row.getCell(6).value = f.note;
    row.getCell(6).alignment = { wrapText: true };
    row.getCell(6).font = { name: FONT, size: 9, color: { argb: COLORS.muted } };
    styleBodyRow(row, i, LAST);
    applyStatus(row.getCell(5), f.status.level);
    row.height = 30;
    r += 1;
  });

  r += 1;
  addNotes(ws, r, [
    `Cột "Thay đổi" so sánh với ${prevLabel}: chỉ số tiền / số đơn / thời gian tính theo % chênh lệch; tỷ lệ đơn hoàn hảo tính theo điểm %.`,
    'Chỉ so sánh khi kỳ trước có phát sinh số liệu. "Tốt" / "Cần chú ý" đã tính chiều có lợi của từng chỉ số (VD: SLA, thời gian giao giảm là tốt).',
    'Chi tiết theo ngày, theo loại sự cố và bảng công chuyến tài xế ở các sheet bên cạnh.'
  ], LAST);

  setupPrint(ws, { landscape: true });
  return ws;
};

// ---------------------------------------------------------------------------
// Sheet 2 — Doanh thu theo ngày
// ---------------------------------------------------------------------------
const buildRevenueSheet = (wb, ctx) => {
  const list = Array.isArray(ctx.dashboardData.revenueTrendChart) ? ctx.dashboardData.revenueTrendChart : [];
  const ws = wb.addWorksheet('Doanh thu theo ngày', { properties: { tabColor: { argb: 'FF0E7490' } }, views: [{ showGridLines: false }] });
  ws.columns = [{ width: 16 }, { width: 22 }, { width: 22 }, { width: 24 }];
  const LAST = 4;
  let r = addBanner(ws, { title: 'DOANH THU & ĐƠN HÀNG THEO NGÀY', subtitle: `Kỳ báo cáo: ${ctx.periodLabel}`, meta: ctx.metaText, lastCol: LAST });

  const headerRowNum = r;
  ws.getRow(r).values = ['Ngày', 'Doanh thu', 'Đơn giao thành công', 'Doanh thu / đơn'];
  styleHeaderRow(ws.getRow(r));
  r += 1;

  if (list.length === 0) {
    ws.mergeCells(r, 1, r, LAST);
    ws.getCell(r, 1).value = 'Chưa có số liệu doanh thu trong kỳ.';
    ws.getCell(r, 1).font = { name: FONT, size: 10, italic: true, color: { argb: COLORS.muted } };
    setupPrint(ws, { repeatRow: headerRowNum });
    return ws;
  }

  const firstData = r;
  list.forEach((item, i) => {
    const row = ws.getRow(r);
    row.getCell(1).value = item.date;
    row.getCell(1).alignment = { horizontal: 'center' };
    row.getCell(2).value = toNumber(item.revenue);
    row.getCell(2).numFmt = NUM_FMT.vnd;
    row.getCell(3).value = toNumber(item.orders);
    row.getCell(3).numFmt = NUM_FMT.int;
    row.getCell(3).alignment = { horizontal: 'center' };
    row.getCell(4).value = { formula: `IF(C${r}>0,B${r}/C${r},0)`, result: toNumber(item.orders) > 0 ? toNumber(item.revenue) / toNumber(item.orders) : 0 };
    row.getCell(4).numFmt = NUM_FMT.vnd;
    styleBodyRow(row, i, LAST);
    r += 1;
  });
  const lastData = r - 1;

  const totalRevenue = list.reduce((s, it) => s + toNumber(it.revenue), 0);
  const totalOrders = list.reduce((s, it) => s + toNumber(it.orders), 0);
  const total = ws.getRow(r);
  total.getCell(1).value = 'Tổng cộng';
  total.getCell(1).alignment = { horizontal: 'center' };
  total.getCell(2).value = { formula: `SUM(B${firstData}:B${lastData})`, result: totalRevenue };
  total.getCell(2).numFmt = NUM_FMT.vnd;
  total.getCell(3).value = { formula: `SUM(C${firstData}:C${lastData})`, result: totalOrders };
  total.getCell(3).numFmt = NUM_FMT.int;
  total.getCell(3).alignment = { horizontal: 'center' };
  total.getCell(4).value = { formula: `IF(C${r}>0,B${r}/C${r},0)`, result: totalOrders > 0 ? totalRevenue / totalOrders : 0 };
  total.getCell(4).numFmt = NUM_FMT.vnd;
  styleTotalRow(total, LAST);

  // Thanh dữ liệu cho cột doanh thu — nhìn nhanh ngày cao/thấp
  ws.addConditionalFormatting({
    ref: `B${firstData}:B${lastData}`,
    rules: [{ type: 'dataBar', minLength: 0, maxLength: 100, cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: 'FF7FB3D5' } }]
  });

  r += 2;
  addNotes(ws, r, ['Doanh thu chia theo ngày tạo đơn (giờ Việt Nam). Kỳ là tháng hiện tại thì chỉ tính đến hôm nay.'], LAST);
  ws.views = [{ state: 'frozen', ySplit: headerRowNum, showGridLines: false }];
  // Tối đa 31 ngày → in vừa 1 trang A4
  setupPrint(ws, { repeatRow: headerRowNum, onePage: true });
  return ws;
};

// ---------------------------------------------------------------------------
// Sheet 3 — Sự cố theo loại
// ---------------------------------------------------------------------------
const buildIncidentSheet = (wb, ctx) => {
  const list = Array.isArray(ctx.dashboardData.incidentsByTypeChart) ? ctx.dashboardData.incidentsByTypeChart : [];
  const ws = wb.addWorksheet('Sự cố theo loại', { properties: { tabColor: { argb: 'FFB91C1C' } }, views: [{ showGridLines: false }] });
  ws.columns = [{ width: 46 }, { width: 16 }, { width: 16 }];
  const LAST = 3;
  let r = addBanner(ws, { title: 'SỰ CỐ LỚN THEO LOẠI', subtitle: `Kỳ báo cáo: ${ctx.periodLabel}`, meta: ctx.metaText, lastCol: LAST });

  ws.getRow(r).values = ['Loại sự cố', 'Số vụ', 'Tỷ trọng'];
  styleHeaderRow(ws.getRow(r));
  r += 1;

  const total = list.reduce((s, it) => s + toNumber(it.count), 0);
  const firstData = r;
  list.forEach((item, i) => {
    const row = ws.getRow(r);
    row.getCell(1).value = item.label || item.type;
    row.getCell(2).value = toNumber(item.count);
    row.getCell(2).numFmt = NUM_FMT.int;
    row.getCell(2).alignment = { horizontal: 'center' };
    row.getCell(3).value = { formula: `IF(SUM($B$${firstData}:$B$${firstData + list.length - 1})>0,B${r}/SUM($B$${firstData}:$B$${firstData + list.length - 1}),0)`, result: total > 0 ? toNumber(item.count) / total : 0 };
    row.getCell(3).numFmt = NUM_FMT.percent;
    row.getCell(3).alignment = { horizontal: 'center' };
    styleBodyRow(row, i, LAST);
    // Ô màu nhỏ đúng màu lát cắt trên biểu đồ
    if (item.color && /^#?[0-9a-f]{6}$/i.test(item.color)) {
      row.getCell(1).border = { ...thinBorder, left: { style: 'thick', color: { argb: `FF${item.color.replace('#', '').toUpperCase()}` } } };
    }
    if (toNumber(item.count) > 0) {
      row.getCell(2).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.badText } };
    }
    r += 1;
  });

  if (list.length > 0) {
    const totalRow = ws.getRow(r);
    totalRow.getCell(1).value = 'Tổng cộng';
    totalRow.getCell(2).value = { formula: `SUM(B${firstData}:B${r - 1})`, result: total };
    totalRow.getCell(2).numFmt = NUM_FMT.int;
    totalRow.getCell(2).alignment = { horizontal: 'center' };
    totalRow.getCell(3).value = total > 0 ? 1 : 0;
    totalRow.getCell(3).numFmt = NUM_FMT.percent;
    totalRow.getCell(3).alignment = { horizontal: 'center' };
    styleTotalRow(totalRow, LAST);
    r += 1;
  }

  r += 1;
  addNotes(ws, r, [
    total === 0 ? 'Không có sự cố lớn nào trong kỳ.' : 'Chỉ tính sự cố lớn đã chuyển lên Quản lý (hàng hư hỏng / mất, tai nạn, bị cơ quan chức năng giữ…).',
    'Lọc theo ngày tạo sự cố trong kỳ.'
  ], LAST);
  setupPrint(ws);
  return ws;
};

// ---------------------------------------------------------------------------
// Sheet 4 — Bảng công chuyến (đầu vào lương cho kế toán — LI-03: không tính tiền lương)
// ---------------------------------------------------------------------------
const DRIVER_SHEET = 'Bảng công chuyến';
const buildDriverSheet = (wb, ctx) => {
  // Chỉ tài xế có chuyến trong kỳ (dữ liệu cũ chưa có has_activity thì vẫn giữ)
  const drivers = (Array.isArray(ctx.drivers) ? ctx.drivers : []).filter((d) => d.has_activity !== false);
  const summary = ctx.driverSummary || {};
  const waitLimit = summary.wait_limit_minutes || 60;
  const ws = wb.addWorksheet(DRIVER_SHEET, { properties: { tabColor: { argb: 'FF047857' } }, views: [{ showGridLines: false }] });
  // [tiêu đề, độ rộng, khoá dữ liệu, định dạng, cộng tổng?]
  const COLS = [
    ['STT', 6],
    ['Tài xế', 26],
    ['SĐT', 13],
    ['Số GPLX', 15],
    ['Hạng', 7],
    ['Chuyến HT', 10, 'completed_trips', NUM_FMT.int, true],
    ['Lái chính', 10, 'completed_as_primary', NUM_FMT.int, true],
    ['Lái phụ', 9, 'completed_as_secondary', NUM_FMT.int, true],
    ['Chạy 1 phần', 11, 'partial_trips', NUM_FMT.int, true],
    ['Km kế hoạch', 13, 'total_distance_km', NUM_FMT.km, true],
    ['Ngày có chạy', 11, 'working_days', NUM_FMT.int, true],
    ['Đêm qua đêm', 11, 'overnight_count', NUM_FMT.int, true],
    ['Giờ chạy chuyến', 13, 'trip_run_hours', NUM_FMT.hours, true],
    [`Chờ > ${waitLimit} phút`, 11, 'wait_over_limit', NUM_FMT.int, true],
    ['Chạm 4h', 12, 'continuous_driving_alerts', NUM_FMT.int, true],
    ['Sự cố lỗi công ty', 12, 'incidents_company_fault', NUM_FMT.int, true],
    ['Khiếu nại đã duyệt', 12, 'claims_approved', NUM_FMT.int, true]
  ];
  const LAST = COLS.length;
  ws.columns = COLS.map(([, width]) => ({ width }));
  let r = addBanner(ws, { title: 'BẢNG CÔNG CHUYẾN TÀI XẾ', subtitle: `Kỳ báo cáo: ${ctx.periodLabel} · ${drivers.length} tài xế có chạy`, meta: ctx.metaText, lastCol: LAST });

  const headerRowNum = r;
  ws.getRow(r).values = COLS.map(([title]) => title);
  styleHeaderRow(ws.getRow(r));
  ws.getRow(r).alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
  r += 1;

  if (drivers.length === 0) {
    ws.mergeCells(r, 1, r, LAST);
    ws.getCell(r, 1).value = 'Chưa có dữ liệu tài xế trong kỳ.';
    ws.getCell(r, 1).font = { name: FONT, size: 10, italic: true, color: { argb: COLORS.muted } };
    setupPrint(ws, { landscape: true, repeatRow: headerRowNum });
    return ws;
  }

  const firstData = r;
  drivers.forEach((d, i) => {
    const row = ws.getRow(r);
    row.getCell(1).value = i + 1;
    row.getCell(1).alignment = { horizontal: 'center' };
    row.getCell(2).value = d.name || '';
    row.getCell(2).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.text } };
    row.getCell(3).value = d.phone || '';
    row.getCell(4).value = d.license_number || '';
    row.getCell(5).value = d.license_class || '';
    row.getCell(5).alignment = { horizontal: 'center' };
    COLS.forEach(([, , key, fmt], idx) => {
      if (!key) return;
      const cell = row.getCell(idx + 1);
      cell.value = toNumber(d[key]);
      cell.numFmt = fmt;
      if (fmt === NUM_FMT.int) cell.alignment = { horizontal: 'center' };
    });
    styleBodyRow(row, i, LAST);

    // Tô màu các ô cần chú ý (sau styleBodyRow để không bị ghi đè)
    [['wait_over_limit', 'warn'], ['continuous_driving_alerts', 'bad'], ['incidents_company_fault', 'bad'], ['claims_approved', 'bad']]
      .forEach(([key, level]) => {
        if (toNumber(d[key]) > 0) applyStatus(row.getCell(COLS.findIndex((c) => c[2] === key) + 1), level);
      });
    r += 1;
  });
  const lastData = r - 1;

  const total = ws.getRow(r);
  ws.mergeCells(r, 1, r, 5);
  total.getCell(1).value = `Tổng cộng (${drivers.length} tài xế)`;
  total.getCell(1).alignment = { horizontal: 'right' };
  COLS.forEach(([, , key, fmt, summable], idx) => {
    if (!summable) return;
    const col = idx + 1;
    const letter = ws.getColumn(col).letter;
    total.getCell(col).value = {
      formula: `SUM(${letter}${firstData}:${letter}${lastData})`,
      result: drivers.reduce((s, d) => s + toNumber(d[key]), 0)
    };
    total.getCell(col).numFmt = fmt;
    if (fmt === NUM_FMT.int) total.getCell(col).alignment = { horizontal: 'center' };
  });
  styleTotalRow(total, LAST);

  ws.autoFilter = { from: { row: headerRowNum, column: 1 }, to: { row: lastData, column: LAST } };
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: headerRowNum, showGridLines: false }];

  r += 2;
  addNotes(ws, r, [
    'Bảng công là số liệu đầu vào để tính lương tài xế.',
    'Chuyến HT tính theo ngày hoàn thành trong kỳ. Km theo kế hoạch tuyến: lái chính và lái phụ cùng xe đều nhận đủ km; thay tài xế giữa chuyến thì chia theo chặng ("Chạy 1 phần").',
    'Ngày có chạy: số ngày (giờ VN) tài xế có thao tác chạy chuyến. Đêm qua đêm: số lần chuyến kéo sang ngày hôm sau.',
    'Giờ chạy chuyến: từ lúc rời điểm lấy hàng đến lúc tới điểm giao cuối (theo thao tác tài xế, chưa phải giờ lái GPS). Chuyến có thao tác trải dài bất thường (> 72 giờ) không tính giờ chạy / số đêm — xem trên màn Hiệu suất tài xế.',
    `Chờ > ${waitLimit} phút: số lần chờ tại điểm (Đến → Rời) quá ngưỡng cảnh báo. Chạm 4h: số chuyến tài xế lái liên tục quá 4 giờ. Sự cố: chỉ tính sự cố kết luận lỗi công ty. Khiếu nại: chỉ tính khiếu nại đã duyệt bồi thường.`
  ], LAST);
  setupPrint(ws, { landscape: true, repeatRow: headerRowNum });
  return ws;
};

// Khối dựng dùng lại cho các báo cáo Excel khác của Quản lý (cùng một bộ nhận diện)
export const excelStyle = {
  COLORS,
  FONT,
  NUM_FMT,
  fill,
  thinBorder,
  fitRowHeight,
  addBanner,
  addSectionTitle,
  styleHeaderRow,
  styleBodyRow,
  styleTotalRow,
  applyStatus,
  addNotes
};

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
/**
 * Dựng workbook báo cáo. `ExcelJS` là module exceljs (truyền vào để tải động).
 * @param {object} params
 * @param {object} params.dashboardData - dữ liệu tab Tổng quan (kpiCards, fleetGauges, previous*, charts)
 * @param {Array}  params.drivers       - danh sách hiệu suất tài xế
 * @param {object} [params.driverSummary] - summary của API hiệu suất tài xế (ngưỡng chờ tại điểm)
 * @param {string} params.period        - "YYYY-MM"
 * @param {Date}   [params.exportedAt]
 */
export const buildManagerReportWorkbook = (ExcelJS, { dashboardData, drivers = [], driverSummary = null, period, exportedAt = new Date() }) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'NEXLOG';
  wb.company = 'NEXLOG';
  wb.title = `Báo cáo hiệu suất ${formatPeriodLabel(period)}`;
  wb.created = exportedAt;

  const pad = (n) => String(n).padStart(2, '0');
  const fmtDateTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  const generated = dashboardData?.generatedAt ? new Date(dashboardData.generatedAt) : null;
  const metaText = [
    `Xuất lúc ${fmtDateTime(exportedAt)}`,
    generated && !Number.isNaN(generated.getTime()) ? `Số liệu cập nhật lúc ${fmtDateTime(generated)}` : null,
    'Nguồn: Hệ thống NEXLOG'
  ].filter(Boolean).join('   ·   ');

  const ctx = { dashboardData: dashboardData || {}, drivers, driverSummary, periodLabel: formatPeriodLabel(period), metaText };
  buildOverviewSheet(wb, ctx);
  buildRevenueSheet(wb, ctx);
  buildIncidentSheet(wb, ctx);
  buildDriverSheet(wb, ctx);
  return wb;
};

/**
 * Tải thư viện, dựng file và kích hoạt tải xuống trên trình duyệt. Trả về tên file.
 */
export const downloadManagerReport = async (params) => {
  const mod = await import('exceljs');
  const ExcelJS = mod.default || mod;
  const wb = buildManagerReportWorkbook(ExcelJS, params);
  const buffer = await wb.xlsx.writeBuffer();
  const filename = buildReportFilename(params.period);
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
};

// ---------------------------------------------------------------------------
// Bảng lương tài xế NHÁP (thử nghiệm — SRS_PLAN G49): file riêng, xuất từ tab "Lương tài xế (nháp)"
// ---------------------------------------------------------------------------
export const buildPayrollFilename = (period) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(period || ''));
  return m ? `NEXLOG_LuongTaiXe_Nhap_Thang-${m[2]}-${m[1]}.xlsx` : 'NEXLOG_LuongTaiXe_Nhap.xlsx';
};

const ROLE_LABEL = { PRIMARY: 'Lái chính', SECONDARY: 'Lái phụ' };

/**
 * @param {object} params
 * @param {object} params.payroll      - kết quả GET /manager/payroll (policy, drivers, summary)
 * @param {object} [params.adjustments] - { [driver_id]: số tiền điều chỉnh ± } do Manager nhập trên màn hình
 */
export const buildPayrollWorkbook = (ExcelJS, { payroll, adjustments = {}, exportedAt = new Date() }) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'NEXLOG';
  wb.company = 'NEXLOG';
  const period = payroll?.period;
  const periodLabel = formatPeriodLabel(period);
  wb.title = `Bảng lương tài xế (nháp) ${periodLabel}`;
  wb.created = exportedAt;
  const policy = payroll?.policy || {};
  const lines = Array.isArray(payroll?.drivers) ? payroll.drivers : [];
  const adj = (id) => toNumber(adjustments?.[id]);
  const pad = (n) => String(n).padStart(2, '0');
  const meta = `Xuất lúc ${pad(exportedAt.getHours())}:${pad(exportedAt.getMinutes())} ${pad(exportedAt.getDate())}/${pad(exportedAt.getMonth() + 1)}/${exportedAt.getFullYear()}   ·   BẢN NHÁP — chưa duyệt, chưa chi trả`;

  // Sheet 1 — Tổng hợp
  const ws = wb.addWorksheet('Lương tài xế (nháp)', { properties: { tabColor: { argb: 'FFB45309' } }, views: [{ showGridLines: false }] });
  // [tiêu đề, độ rộng, khoá dữ liệu, định dạng, cộng tổng?]
  const COLS = [
    ['STT', 6],
    ['Tài xế', 26],
    ['SĐT', 13],
    ['Chuyến hoàn thành', 11, 'completed_trips', NUM_FMT.int, true],
    ['Km tính lương', 13, 'total_distance_km', NUM_FMT.km, true],
    ['Tiền km', 14, 'km_pay', NUM_FMT.vnd, true],
    ['Chuyến huỷ sau khi chạy', 12, 'cancelled_trips', NUM_FMT.int, true],
    ['Tiền chuyến huỷ', 14, 'cancelled_pay', NUM_FMT.vnd, true],
    ['Đêm', 7, 'overnight_count', NUM_FMT.int, true],
    ['Phụ cấp đêm', 13, 'overnight_pay', NUM_FMT.vnd, true],
    ['Điều chỉnh (±)', 14, null, NUM_FMT.vnd, true],
    ['Tổng (nháp)', 15, null, NUM_FMT.vnd, true],
    ['Cần xem', 34]
  ];
  const ADJ_COL = 11;
  const TOTAL_COL = 12;
  const REVIEW_COL = 13;
  const LAST = COLS.length;
  ws.columns = COLS.map(([, width]) => ({ width }));
  let r = addBanner(ws, { title: 'BẢNG LƯƠNG TÀI XẾ (NHÁP)', subtitle: `Kỳ: ${periodLabel} · ${lines.length} tài xế`, meta, lastCol: LAST });
  const headerRowNum = r;
  ws.getRow(r).values = COLS.map(([t]) => t);
  styleHeaderRow(ws.getRow(r));
  ws.getRow(r).alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
  r += 1;

  if (lines.length === 0) {
    ws.mergeCells(r, 1, r, LAST);
    ws.getCell(r, 1).value = 'Không có tài xế nào có chuyến được trả tiền trong kỳ.';
    ws.getCell(r, 1).font = { name: FONT, size: 10, italic: true, color: { argb: COLORS.muted } };
  } else {
    const firstData = r;
    lines.forEach((l, i) => {
      const row = ws.getRow(r);
      const a = adj(l.driver_id);
      const review = [
        l.incidents_company_fault ? `${l.incidents_company_fault} sự cố lỗi công ty` : null,
        l.claims_approved ? `${l.claims_approved} khiếu nại đã duyệt` : null,
        l.missing_km_trips ? `${l.missing_km_trips} chuyến thiếu km kế hoạch` : null,
        l.span_anomaly_trips ? `${l.span_anomaly_trips} chuyến bất thường` : null,
        l.trips_without_actions ? `${l.trips_without_actions} chuyến không có thao tác của tài xế` : null
      ].filter(Boolean).join('; ');
      row.getCell(1).value = i + 1;
      row.getCell(1).alignment = { horizontal: 'center' };
      row.getCell(2).value = l.name || '';
      row.getCell(2).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.text } };
      row.getCell(3).value = l.phone || '';
      COLS.forEach(([, , key, fmt], idx) => {
        if (!key) return;
        const cell = row.getCell(idx + 1);
        cell.value = toNumber(l[key]);
        cell.numFmt = fmt;
        if (fmt === NUM_FMT.int) cell.alignment = { horizontal: 'center' };
      });
      row.getCell(ADJ_COL).value = a;
      row.getCell(ADJ_COL).numFmt = NUM_FMT.vnd;
      // Tổng = công thức để kế toán sửa điều chỉnh thì tự cộng lại
      row.getCell(TOTAL_COL).value = { formula: `F${r}+H${r}+J${r}+K${r}`, result: toNumber(l.gross_pay) + a };
      row.getCell(TOTAL_COL).numFmt = NUM_FMT.vnd;
      row.getCell(TOTAL_COL).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.text } };
      row.getCell(REVIEW_COL).value = review;
      styleBodyRow(row, i, LAST);
      if (review) applyStatus(row.getCell(REVIEW_COL), 'warn');
      r += 1;
    });
    const lastData = r - 1;
    const total = ws.getRow(r);
    ws.mergeCells(r, 1, r, 3);
    total.getCell(1).value = `Tổng cộng (${lines.length} tài xế)`;
    total.getCell(1).alignment = { horizontal: 'right' };
    COLS.forEach(([, , key, fmt, summable], idx) => {
      if (!summable) return;
      const col = idx + 1;
      const letter = ws.getColumn(col).letter;
      let result = 0;
      if (key) result = lines.reduce((s, l) => s + toNumber(l[key]), 0);
      else if (col === ADJ_COL) result = lines.reduce((s, l) => s + adj(l.driver_id), 0);
      else result = lines.reduce((s, l) => s + toNumber(l.gross_pay) + adj(l.driver_id), 0);
      total.getCell(col).value = { formula: `SUM(${letter}${firstData}:${letter}${lastData})`, result };
      total.getCell(col).numFmt = fmt;
      if (fmt === NUM_FMT.int) total.getCell(col).alignment = { horizontal: 'center' };
    });
    styleTotalRow(total, LAST);
    ws.autoFilter = { from: { row: headerRowNum, column: 1 }, to: { row: lastData, column: LAST } };
    ws.views = [{ state: 'frozen', xSplit: 2, ySplit: headerRowNum, showGridLines: false }];
  }

  r += 2;
  const money = (v) => `${toNumber(v).toLocaleString('vi-VN')} đ`;
  addNotes(ws, r, [
    'BẢN NHÁP thử nghiệm: hệ thống chưa lưu, chưa duyệt, không chi trả; chưa gồm thuế TNCN / BHXH / hoàn ứng phí đường.',
    `Tiền km = km kế hoạch (VietMap) của chuyến hoàn thành × ${money(policy.rate_per_km)}/km. Thay tài xế giữa chuyến thì mỗi người tính phần km đã chạy.`,
    `Chuyến bị huỷ sau khi tài xế đã bắt đầu chạy: ${money(policy.cancelled_trip_flat)}/chuyến. Lái phụ nhận ${toNumber(policy.secondary_share_percent)}% (cả tiền km và tiền chuyến huỷ).`,
    `Phụ cấp đêm = số đêm chuyến kéo qua ngày × ${money(policy.overnight_allowance)}.`,
    'Điều chỉnh (±): Manager nhập tay (VD trừ lỗi tài xế sau khi xem cột "Cần xem"); tổng khoản trừ bồi thường không quá 30% lương tháng (Bộ luật Lao động 2019, Điều 102).'
  ], LAST);
  setupPrint(ws, { landscape: true, repeatRow: headerRowNum });

  // Sheet 2 — Chi tiết từng chuyến
  const ds = wb.addWorksheet('Chi tiết chuyến', { views: [{ showGridLines: false }] });
  const DCOLS = [['Tài xế', 24], ['Mã chuyến', 16], ['Lộ trình', 40], ['Loại', 12], ['Vai trò', 10], ['Km kế hoạch', 12], ['Km tính', 11], ['Tỷ lệ nhận', 10], ['Thành tiền', 14]];
  ds.columns = DCOLS.map(([, width]) => ({ width }));
  let dr = addBanner(ds, { title: 'CHI TIẾT TIỀN TỪNG CHUYẾN (NHÁP)', subtitle: `Kỳ: ${periodLabel}`, meta, lastCol: DCOLS.length });
  ds.getRow(dr).values = DCOLS.map(([t]) => t);
  styleHeaderRow(ds.getRow(dr));
  dr += 1;
  let idx = 0;
  lines.forEach((l) => {
    (l.trips || []).forEach((t) => {
      const row = ds.getRow(dr);
      const cancelled = t.kind === 'CANCELLED';
      row.getCell(1).value = l.name || '';
      row.getCell(2).value = t.code || '';
      row.getCell(3).value = t.route || '';
      row.getCell(4).value = cancelled ? 'Huỷ sau khi chạy' : 'Hoàn thành';
      row.getCell(5).value = ROLE_LABEL[t.role] || t.role || '';
      row.getCell(6).value = toNumber(t.planned_distance_km);
      row.getCell(6).numFmt = NUM_FMT.km;
      row.getCell(7).value = cancelled ? '—' : toNumber(t.km);
      if (!cancelled) row.getCell(7).numFmt = NUM_FMT.km;
      row.getCell(8).value = toNumber(t.share) * toNumber(t.role_factor);
      row.getCell(8).numFmt = '0%';
      row.getCell(9).value = toNumber(t.pay);
      row.getCell(9).numFmt = NUM_FMT.vnd;
      styleBodyRow(row, idx, DCOLS.length);
      if (cancelled) applyStatus(row.getCell(4), 'warn');
      idx += 1;
      dr += 1;
    });
  });
  setupPrint(ds, { landscape: true });
  return wb;
};

export const downloadPayrollReport = async (params) => {
  const mod = await import('exceljs');
  const ExcelJS = mod.default || mod;
  const wb = buildPayrollWorkbook(ExcelJS, params);
  const buffer = await wb.xlsx.writeBuffer();
  const filename = buildPayrollFilename(params?.payroll?.period);
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
};
