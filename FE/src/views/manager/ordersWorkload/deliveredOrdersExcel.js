// Báo cáo Excel "Đơn hàng đã giao thành công" — Quản lý xuất từ màn Khối lượng đơn để gửi kế toán kiểm duyệt.
// File gồm 4 sheet: Tổng hợp · Chi tiết đơn hàng · Phụ phí · Hàng hóa.
// Số tiền / khối lượng ghi dạng SỐ, tổng dùng công thức để kế toán đối chiếu và lọc được ngay trong Excel.
// buildDeliveredOrdersWorkbook nhận ExcelJS làm tham số để trang chỉ tải thư viện khi bấm "Xuất Excel".
import { excelStyle } from '../dashboard/managerReportExcel.js';

const {
  COLORS,
  FONT,
  NUM_FMT,
  fill,
  thinBorder,
  addBanner,
  addSectionTitle,
  styleHeaderRow,
  styleBodyRow,
  styleTotalRow,
  applyStatus,
  addNotes
} = excelStyle;

const VN_OFFSET_MS = 7 * 3600 * 1000;
const DATE_FMT = 'dd/mm/yyyy';
const DATETIME_FMT = 'dd/mm/yyyy hh:mm';
const KG_FMT = '#,##0.0" kg"';
// Kiểu kế toán: số 0 hiển thị "-"
const MONEY_FMT = '#,##0;-#,##0;"-"';
export const REVIEW_OPTIONS = ['Đã khớp', 'Sai lệch', 'Cần bổ sung'];
export const PAYMENT_OPTIONS = ['Đã thu đủ', 'Thu một phần', 'Chưa thu'];
const REVIEW_FILL = 'FFFFFBEB'; // ô kế toán nhập — vàng nhạt
const REVIEW_HEAD = 'FFB45309';
const REVIEW_GROUP = 'Kế toán xác nhận';
// Tiêu đề cột hệ thống đọc lại khi Quản lý tải file kế toán gửi về — đổi tên ở đây thì file cũ không đọc được
export const IMPORT_HEADERS = {
  orderCode: 'Mã đơn',
  revenue: 'Tổng doanh thu',
  review: 'Kết quả kiểm tra',
  payment: 'Tình trạng thu tiền',
  paidAmount: 'Số tiền đã thu',
  paidDate: 'Ngày thu',
  paymentRef: 'Mã giao dịch ngân hàng',
  note: 'Ghi chú kế toán'
};
// Tên cột cũ vẫn đọc được khi tải lên file xuất trước khi đổi tên
export const IMPORT_HEADER_ALIASES = {
  paymentRef: ['Số chứng từ']
};
const INPUT_TYPES =['review', 'payment', 'paidAmount', 'paidDate', 'paymentRef', 'reviewNote'];

const STATUS_LABELS = {
  DELIVERED: 'Đã giao hàng',
  COMPLETED: 'Hoàn tất',
  CLOSED: 'Đã đóng'
};
const ORDER_TYPE_LABELS = { IMPORT: 'Nhập khẩu', EXPORT: 'Xuất khẩu' };
const DOC_LABELS = {
  APPROVED: 'Đã duyệt',
  PENDING_DOCUMENTS: 'Chờ chứng từ',
  PENDING: 'Chờ chứng từ',
  SUBMITTED: 'Đã nộp, chờ duyệt',
  UNDER_REVIEW: 'Đang duyệt',
  REJECTED: 'Bị từ chối'
};
const normKey = (v) => String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
const docLabel = (v) => DOC_LABELS[normKey(v)] || String(v || '');
const isDocApproved = (v) => normKey(v) === 'APPROVED';

const toNumber = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const pad = (n) => String(n).padStart(2, '0');

/** Mốc thời gian → Date mang "giờ Việt Nam" để Excel hiển thị đúng (Excel không có múi giờ). */
const toExcelVnDate = (value) => {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + VN_OFFSET_MS);
};

/** "2026-11-01" → "01/11/2026" */
export const formatVnDay = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

export const formatRangeLabel = (range) =>
  range?.from && range?.to ? `Từ ${formatVnDay(range.from)} đến ${formatVnDay(range.to)}` : 'Toàn bộ thời gian';

export const buildDeliveredReportFilename = (range) => {
  const part = (ymd) => formatVnDay(ymd).replace(/\//g, '-');
  return range?.from && range?.to
    ? `NEXLOG_DonDaGiao_${part(range.from)}_den_${part(range.to)}.xlsx`
    : 'NEXLOG_DonDaGiao_ToanBo.xlsx';
};

// Kết quả kế toán đã xác nhận lần trước — điền sẵn để kế toán chỉ cần bổ sung
const REVIEW_LABEL_BY_CODE = { MATCHED: 'Đã khớp', MISMATCH: 'Sai lệch', NEED_INFO: 'Cần bổ sung' };
const PAYMENT_LABEL_BY_CODE = { PAID: 'Đã thu đủ', PARTIAL: 'Thu một phần', UNPAID: 'Chưa thu' };
const dayToExcelDate = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
};
const prevAccounting = (o) => o.accounting || {};

const fmtNow = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

/** Lưu ý cho kế toán ở từng đơn (điểm cần xem kỹ khi đối chiếu). */
export const orderReviewNotes = (o) =>
  [
    o.delivered_at_source === 'UPDATED_AT' ? 'Ngày giao lấy theo lần cập nhật cuối của đơn' : null,
    !isDocApproved(o.document_status) ? `Chứng từ: ${docLabel(o.document_status) || 'chưa duyệt'}` : null,
    toNumber(o.agreed_price) <= 0 ? 'Chưa có giá thỏa thuận' : null,
    toNumber(o.approved_compensation) > 0 ? 'Có bồi thường đã duyệt' : null,
    toNumber(o.on_behalf_total) > 0 ? 'Có khoản thu / chi hộ' : null,
    o.vendor_name ? 'Thuê nhà xe ngoài' : null,
    o.accounting?.status === 'ACCEPTED'
      ? `Kế toán đã nghiệm thu${o.accounting.accepted_at ? ` ngày ${formatVnDay(String(o.accounting.accepted_at).slice(0, 10))}` : ''}, chờ thu tiền`
      : null,
    o.accounting?.status === 'ISSUE' ? 'Lần trước kế toán báo sai lệch / cần bổ sung' : null
  ].filter(Boolean);

const cargoSummary = (o) =>
  (o.cargos || [])
    .map((c) => `${c.cargo_name || c.cargo_type || 'Hàng hóa'} (${toNumber(c.quantity).toLocaleString('vi-VN')} ${c.unit || ''})`.replace(/\s+\)/, ')'))
    .join('; ');

const place = (p) => [p?.name, p?.address].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' — ');

// Chiều cao dòng theo ô chữ dài nhất (Excel không tự giãn khi mở file do thư viện tạo)
const fitRow = (ws, row, cols) => {
  let lines = 1;
  cols.forEach((c) => {
    const text = String(row.getCell(c).value ?? '');
    if (!text) return;
    const width = ws.getColumn(c).width || 10;
    const perLine = Math.max(6, Math.floor(width * 1.1));
    const est = text.split('\n').reduce((s, part) => s + Math.max(1, Math.ceil(part.length / perLine)), 0);
    lines = Math.max(lines, est);
  });
  row.height = Math.min(120, Math.max(22, lines * 13 + 8));
};

const setupPrint = (ws, { landscape = true, repeatRows, a3 = false } = {}) => {
  ws.pageSetup = {
    paperSize: a3 ? 8 : 9, // 8 = A3, 9 = A4
    orientation: landscape ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 }
  };
  if (repeatRows) ws.pageSetup.printTitlesRow = repeatRows;
  ws.headerFooter = { oddFooter: '&L&8NEXLOG · Báo cáo đơn đã giao thành công&R&8Trang &P/&N' };
};

const emptyRow = (ws, r, lastCol, text) => {
  ws.mergeCells(r, 1, r, lastCol);
  const cell = ws.getCell(r, 1);
  cell.value = text;
  cell.font = { name: FONT, size: 10, italic: true, color: { argb: COLORS.muted } };
  cell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(r).height = 26;
};

// Kiểu dòng dữ liệu chung + luôn căn giữa theo chiều dọc (ô chỉ đặt căn ngang sẽ mất căn dọc)
const styleBody = (row, index, colCount) => {
  styleBodyRow(row, index, colCount);
  for (let c = 1; c <= colCount; c += 1) {
    const cell = row.getCell(c);
    cell.alignment = { ...(cell.alignment || {}), vertical: 'middle' };
  }
};

// ---------------------------------------------------------------------------
// Sheet "Chi tiết đơn hàng" — dựng trước để sheet Tổng hợp tham chiếu công thức
// ---------------------------------------------------------------------------
export const DETAIL_SHEET = 'Chi tiết đơn hàng';

// [nhóm, tiêu đề, độ rộng, hàm lấy giá trị, kiểu]
// kiểu: text | wrap | center | date | datetime | money | kg | int | km
const DETAIL_COLUMNS = [
  ['Đơn hàng', 'STT', 6, (o, i) => i + 1, 'center'],
  ['Đơn hàng', 'Mã đơn', 16, (o) => o.order_code, 'code'],
  ['Đơn hàng', 'Số vận đơn (HAWB)', 15, (o) => o.hawb_number, 'text'],
  ['Đơn hàng', 'Loại đơn', 11, (o) => ORDER_TYPE_LABELS[normKey(o.order_type)] || o.order_type, 'center'],
  ['Đơn hàng', 'Ngày tạo đơn', 12, (o) => toExcelVnDate(o.created_at), 'date'],
  ['Đơn hàng', 'Ngày giao thành công', 16, (o) => toExcelVnDate(o.delivered_at), 'datetime'],
  ['Đơn hàng', 'Trạng thái', 13, (o) => STATUS_LABELS[normKey(o.status)] || o.status, 'center'],
  ['Đơn hàng', 'Chứng từ', 13, (o) => docLabel(o.document_status), 'center'],

  ['Khách hàng', 'Tên khách hàng', 30, (o) => o.customer?.company_name, 'wrap'],
  ['Khách hàng', 'Mã số thuế', 14, (o) => o.customer?.tax_code, 'text'],
  ['Khách hàng', 'Địa chỉ đăng ký', 34, (o) => o.customer?.address, 'wrap'],
  ['Khách hàng', 'Số hợp đồng', 22, (o) => o.contract_number, 'wrap'],
  ['Khách hàng', 'Người liên hệ', 18, (o) => o.customer?.contact_person, 'wrap'],
  ['Khách hàng', 'SĐT khách hàng', 13, (o) => o.customer?.phone, 'text'],

  ['Người nhận', 'Người nhận', 20, (o) => o.receiver_name, 'wrap'],
  ['Người nhận', 'SĐT người nhận', 13, (o) => o.receiver_phone, 'text'],
  ['Người nhận', 'Người ký nhận (biên bản giao)', 20, (o) => (o.pod_receiver_names || []).join(', '), 'wrap'],

  ['Tuyến vận chuyển', 'Điểm lấy hàng', 36, (o) => place(o.pickup), 'wrap'],
  ['Tuyến vận chuyển', 'Điểm giao hàng', 36, (o) => place(o.delivery), 'wrap'],

  ['Hàng hóa', 'Mô tả hàng hóa', 30, (o) => cargoSummary(o), 'wrap'],
  ['Hàng hóa', 'Tổng số lượng', 10, (o) => toNumber(o.total_quantity), 'int', true],
  ['Hàng hóa', 'KL thực tế', 12, (o) => toNumber(o.total_actual_weight_kg), 'kg', true],
  ['Hàng hóa', 'KL tính cước', 12, (o) => toNumber(o.total_chargeable_weight_kg), 'kg', true],
  ['Hàng hóa', 'Giá trị khai báo', 15, (o) => toNumber(o.total_declared_value), 'money', true],

  ['Vận chuyển', 'Mã chuyến', 16, (o) => (o.trip_codes || []).join(', '), 'wrap'],
  ['Vận chuyển', 'Biển số xe', 13, (o) => (o.truck_plates || []).join(', '), 'wrap'],
  ['Vận chuyển', 'Tài xế', 20, (o) => (o.driver_names || []).join(', '), 'wrap'],
  ['Vận chuyển', 'Km kế hoạch', 11, (o) => toNumber(o.planned_distance_km), 'km', true],
  ['Vận chuyển', 'Nhà xe ngoài', 20, (o) => [o.vendor_name, o.vendor_tracking_code ? `Mã: ${o.vendor_tracking_code}` : ''].filter(Boolean).join('\n'), 'wrap'],

  ['Phụ trách', 'Điều phối viên phụ trách', 20, (o) => o.dispatcher?.name, 'wrap'],
  ['Phụ trách', 'SĐT điều phối viên', 13, (o) => o.dispatcher?.phone, 'text'],
  ['Phụ trách', 'Người tạo đơn', 18, (o) => o.created_by_name, 'wrap'],

  ['Giá trị đơn hàng (VNĐ)', 'Giá thỏa thuận', 15, (o) => toNumber(o.agreed_price), 'money', true, 'AGREED'],
  ['Giá trị đơn hàng (VNĐ)', 'Phụ phí đã xác nhận', 14, (o) => toNumber(o.surcharge_total), 'money', true, 'SURCHARGE'],
  ['Giá trị đơn hàng (VNĐ)', 'Tổng doanh thu', 16, null, 'money', true, 'REVENUE'],
  ['Giá trị đơn hàng (VNĐ)', 'Thu / chi hộ', 13, (o) => toNumber(o.on_behalf_total), 'money', true, 'ON_BEHALF'],
  ['Giá trị đơn hàng (VNĐ)', 'Bồi thường đã duyệt', 14, (o) => toNumber(o.approved_compensation), 'money', true, 'COMPENSATION'],

  ['Lưu ý', 'Lưu ý của hệ thống', 30, (o) => orderReviewNotes(o).join('\n'), 'note'],

  [REVIEW_GROUP, IMPORT_HEADERS.review, 14, (o) => REVIEW_LABEL_BY_CODE[prevAccounting(o).review_result] || null, 'review'],
  [REVIEW_GROUP, IMPORT_HEADERS.payment, 15, (o) => PAYMENT_LABEL_BY_CODE[prevAccounting(o).payment_status] || null, 'payment'],
  [REVIEW_GROUP, IMPORT_HEADERS.paidAmount, 15, (o) => prevAccounting(o).paid_amount ?? null, 'paidAmount'],
  [REVIEW_GROUP, IMPORT_HEADERS.paidDate, 12, (o) => dayToExcelDate(prevAccounting(o).paid_date), 'paidDate'],
  [REVIEW_GROUP, IMPORT_HEADERS.paymentRef, 16, (o) => prevAccounting(o).payment_ref || null, 'paymentRef'],
  [REVIEW_GROUP, IMPORT_HEADERS.note, 30, (o) => prevAccounting(o).accountant_note || null, 'reviewNote']
];

const colLetter = (ws, idx) => ws.getColumn(idx).letter;
const colIndexByTag = (tag) => DETAIL_COLUMNS.findIndex((c) => c[6] === tag) + 1;

const buildDetailSheet = (wb, ctx) => {
  const { orders, rangeLabel, meta } = ctx;
  const ws = wb.addWorksheet(DETAIL_SHEET, { properties: { tabColor: { argb: COLORS.brand } }, views: [{ showGridLines: false }] });
  ws.columns = DETAIL_COLUMNS.map(([, , width]) => ({ width }));
  const LAST = DETAIL_COLUMNS.length;
  let r = addBanner(ws, {
    title: 'CHI TIẾT ĐƠN HÀNG ĐÃ GIAO THÀNH CÔNG',
    subtitle: `Kỳ giao hàng: ${rangeLabel} · ${orders.length} đơn`,
    meta,
    lastCol: LAST
  });

  // Hàng tiêu đề nhóm (gộp ô theo nhóm cột)
  const groupRow = r;
  let start = 1;
  for (let c = 1; c <= LAST; c += 1) {
    const group = DETAIL_COLUMNS[c - 1][0];
    const nextGroup = DETAIL_COLUMNS[c] ? DETAIL_COLUMNS[c][0] : null;
    if (group !== nextGroup) {
      if (c > start) ws.mergeCells(groupRow, start, groupRow, c);
      const cell = ws.getCell(groupRow, start);
      cell.value = group.toUpperCase();
      const isReview = group === REVIEW_GROUP;
      const isMoney = group.startsWith('Giá trị');
      for (let k = start; k <= c; k += 1) {
        const gc = ws.getCell(groupRow, k);
        gc.font = { name: FONT, size: 9, bold: true, color: { argb: COLORS.white } };
        gc.fill = fill(isReview ? REVIEW_HEAD : isMoney ? 'FF047857' : 'FF2D4F7C');
        gc.alignment = { vertical: 'middle', horizontal: 'center' };
        gc.border = thinBorder;
      }
      start = c + 1;
    }
  }
  ws.getRow(groupRow).height = 20;
  r += 1;

  const headerRowNum = r;
  ws.getRow(r).values = DETAIL_COLUMNS.map(([, title]) => title);
  styleHeaderRow(ws.getRow(r));
  ws.getRow(r).height = 34;
  // Cột kế toán nhập: tiêu đề màu cam để nổi bật
  DETAIL_COLUMNS.forEach(([group], idx) => {
    if (group === REVIEW_GROUP) ws.getCell(r, idx + 1).fill = fill(REVIEW_HEAD);
    if (group.startsWith('Giá trị')) ws.getCell(r, idx + 1).fill = fill('FF047857');
  });
  r += 1;

  if (orders.length === 0) {
    emptyRow(ws, r, LAST, 'Không có đơn hàng nào giao thành công trong kỳ đã chọn.');
    setupPrint(ws, { repeatRows: `${groupRow}:${headerRowNum}`, a3: true });
    return { ws, firstData: null, lastData: null, totalRow: null };
  }

  const agreedCol = colIndexByTag('AGREED');
  const surchargeCol = colIndexByTag('SURCHARGE');
  const revenueCol = colIndexByTag('REVENUE');
  const wrapCols = [];
  DETAIL_COLUMNS.forEach(([, , , , type], idx) => {
    if (['wrap', 'note'].includes(type)) wrapCols.push(idx + 1);
  });

  const firstData = r;
  orders.forEach((o, i) => {
    const row = ws.getRow(r);
    DETAIL_COLUMNS.forEach(([, , , getter, type], idx) => {
      const col = idx + 1;
      const cell = row.getCell(col);
      if (col === revenueCol) {
        cell.value = {
          formula: `${colLetter(ws, agreedCol)}${r}+${colLetter(ws, surchargeCol)}${r}`,
          result: toNumber(o.agreed_price) + toNumber(o.surcharge_total)
        };
      } else {
        const v = getter ? getter(o, i) : null;
        cell.value = v === '' || v === undefined ? null : v;
      }
      switch (type) {
        case 'center': cell.alignment = { horizontal: 'center' }; break;
        case 'code': cell.font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } }; break;
        case 'date': cell.numFmt = DATE_FMT; cell.alignment = { horizontal: 'center' }; break;
        case 'datetime': cell.numFmt = DATETIME_FMT; cell.alignment = { horizontal: 'center' }; break;
        case 'money': cell.numFmt = MONEY_FMT; break;
        case 'kg': cell.numFmt = KG_FMT; break;
        case 'km': cell.numFmt = NUM_FMT.km; break;
        case 'int': cell.numFmt = NUM_FMT.int; cell.alignment = { horizontal: 'center' }; break;
        case 'wrap': cell.alignment = { wrapText: true, vertical: 'middle' }; break;
        case 'note': cell.alignment = { wrapText: true, vertical: 'middle' }; break;
        default: break;
      }
    });
    styleBody(row, i, LAST);
    // Tô sau styleBodyRow để không bị nền xen kẽ ghi đè
    row.getCell(revenueCol).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } };
    const noteCol = DETAIL_COLUMNS.findIndex((c) => c[4] === 'note') + 1;
    if (row.getCell(noteCol).value) {
      row.getCell(noteCol).font = { name: FONT, size: 9, color: { argb: COLORS.warnText } };
      row.getCell(noteCol).fill = fill(COLORS.warnFill);
    }
    DETAIL_COLUMNS.forEach(([, , , , type], idx) => {
      if (!INPUT_TYPES.includes(type)) return;
      const cell = row.getCell(idx + 1);
      cell.fill = fill(REVIEW_FILL);
      const centered = ['review', 'payment', 'paidDate'].includes(type);
      cell.alignment = { vertical: 'middle', horizontal: type === 'paidAmount' ? 'right' : centered ? 'center' : 'left', wrapText: true };
      if (type === 'paidAmount') cell.numFmt = MONEY_FMT;
      if (type === 'paidDate') cell.numFmt = DATE_FMT;
      cell.protection = { locked: false };
    });
    fitRow(ws, row, wrapCols);
    r += 1;
  });
  const lastData = r - 1;

  // Danh sách chọn / ràng buộc cho các ô kế toán điền
  const colOf = (type) => DETAIL_COLUMNS.findIndex((c) => c[4] === type) + 1;
  const reviewCol = colOf('review');
  const paymentCol = colOf('payment');
  const paidAmountCol = colOf('paidAmount');
  const paidDateCol = colOf('paidDate');
  const paymentRefCol = colOf('paymentRef');
  const listRule = (options) => ({
    type: 'list',
    allowBlank: true,
    formulae: [`"${options.join(',')}"`],
    showErrorMessage: true,
    errorTitle: 'Giá trị không hợp lệ',
    error: `Chọn một trong: ${options.join(', ')}`
  });
  for (let rr = firstData; rr <= lastData; rr += 1) {
    ws.getCell(rr, reviewCol).dataValidation = listRule(REVIEW_OPTIONS);
    ws.getCell(rr, paymentCol).dataValidation = listRule(PAYMENT_OPTIONS);
    ws.getCell(rr, paidAmountCol).dataValidation = {
      type: 'decimal',
      operator: 'greaterThanOrEqual',
      allowBlank: true,
      formulae: [0],
      showErrorMessage: true,
      errorTitle: 'Số tiền không hợp lệ',
      error: 'Nhập số tiền đã thu (số, không âm).'
    };
    ws.getCell(rr, paidDateCol).dataValidation = {
      type: 'date',
      operator: 'greaterThan',
      allowBlank: true,
      formulae: [new Date(Date.UTC(2020, 0, 1))],
      showErrorMessage: true,
      errorTitle: 'Ngày không hợp lệ',
      error: 'Nhập ngày thu tiền dạng ngày/tháng/năm.'
    };
    // Gợi ý hiện ra khi kế toán chọn ô (không giới hạn giá trị, chỉ tối đa 100 ký tự)
    ws.getCell(rr, paymentRefCol).dataValidation = {
      type: 'textLength',
      operator: 'lessThanOrEqual',
      allowBlank: true,
      formulae: [100],
      showInputMessage: true,
      promptTitle: 'Mã giao dịch ngân hàng',
      prompt: 'Số tham chiếu trên sao kê hoặc giấy báo có của khoản tiền khách chuyển.',
      showErrorMessage: true,
      errorTitle: 'Quá dài',
      error: 'Tối đa 100 ký tự.'
    };
  }
  const paymentRef = `${colLetter(ws, paymentCol)}${firstData}:${colLetter(ws, paymentCol)}${lastData}`;
  ws.addConditionalFormatting({
    ref: paymentRef,
    rules: [
      { type: 'containsText', operator: 'containsText', text: 'Đã thu đủ', style: { font: { color: { argb: COLORS.goodText }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.goodFill } } } },
      { type: 'containsText', operator: 'containsText', text: 'Thu một phần', style: { font: { color: { argb: COLORS.warnText }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.warnFill } } } },
      { type: 'containsText', operator: 'containsText', text: 'Chưa thu', style: { font: { color: { argb: COLORS.badText }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.badFill } } } }
    ]
  });
  const reviewRef = `${colLetter(ws, reviewCol)}${firstData}:${colLetter(ws, reviewCol)}${lastData}`;
  ws.addConditionalFormatting({
    ref: reviewRef,
    rules: [
      { type: 'containsText', operator: 'containsText', text: 'Đã khớp', style: { font: { color: { argb: COLORS.goodText }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.goodFill } } } },
      { type: 'containsText', operator: 'containsText', text: 'Sai lệch', style: { font: { color: { argb: COLORS.badText }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.badFill } } } },
      { type: 'containsText', operator: 'containsText', text: 'Cần bổ sung', style: { font: { color: { argb: COLORS.warnText }, bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: COLORS.warnFill } } } }
    ]
  });

  // Dòng tổng cộng
  const totalRow = r;
  const total = ws.getRow(r);
  ws.mergeCells(r, 1, r, 8);
  total.getCell(1).value = `TỔNG CỘNG (${orders.length} đơn)`;
  total.getCell(1).alignment = { horizontal: 'right' };
  DETAIL_COLUMNS.forEach(([, , , getter, type, summable], idx) => {
    if (!summable) return;
    const col = idx + 1;
    const letter = colLetter(ws, col);
    const result = col === revenueCol
      ? orders.reduce((s, o) => s + toNumber(o.agreed_price) + toNumber(o.surcharge_total), 0)
      : orders.reduce((s, o, i) => s + toNumber(getter(o, i)), 0);
    const cell = total.getCell(col);
    cell.value = { formula: `SUBTOTAL(9,${letter}${firstData}:${letter}${lastData})`, result };
    cell.numFmt = type === 'money' ? MONEY_FMT : type === 'kg' ? KG_FMT : type === 'km' ? NUM_FMT.km : NUM_FMT.int;
    if (type === 'int') cell.alignment = { horizontal: 'center' };
  });
  styleTotalRow(total, LAST);
  total.height = 24;

  ws.autoFilter = { from: { row: headerRowNum, column: 1 }, to: { row: lastData, column: LAST } };
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: headerRowNum, showGridLines: false }];

  r += 2;
  addNotes(ws, r, [
    'Dòng tổng dùng hàm SUBTOTAL: khi lọc bằng nút ▼ ở tiêu đề, tổng chỉ cộng các dòng đang hiển thị.',
    'Tổng doanh thu = Giá thỏa thuận + Phụ phí đã xác nhận (công thức). Khoản thu / chi hộ không tính vào doanh thu; bồi thường đã duyệt chỉ để tham khảo, chưa trừ vào doanh thu.',
    'Các cột nền vàng dành cho kế toán: "Kết quả kiểm tra" (Đã khớp / Sai lệch / Cần bổ sung), "Tình trạng thu tiền" (Đã thu đủ / Thu một phần / Chưa thu), số tiền, ngày thu, mã giao dịch ngân hàng (số tham chiếu trên sao kê / giấy báo có) và ghi chú.',
    'Kế toán gửi lại đúng file này cho quản lý: không đổi tên sheet, không xóa / sửa cột "Mã đơn" và các cột số tiền. Quản lý tải file lên hệ thống để ghi nhận đơn đã nghiệm thu / đã thu tiền.',
    'Ô đã có sẵn giá trị là kết quả kế toán xác nhận lần trước. Ô để trống được hiểu là chưa có thông tin, hệ thống giữ nguyên dữ liệu đang có.'
  ], 12);
  setupPrint(ws, { repeatRows: `${groupRow}:${headerRowNum}`, a3: true });
  return { ws, firstData, lastData, totalRow };
};

// ---------------------------------------------------------------------------
// Sheet "Tổng hợp"
// ---------------------------------------------------------------------------
const groupBy = (orders, keyFn, labelFn) => {
  const map = new Map();
  orders.forEach((o) => {
    const key = keyFn(o);
    if (!map.has(key)) map.set(key, { ...labelFn(o), count: 0, agreed: 0, surcharge: 0, onBehalf: 0 });
    const g = map.get(key);
    g.count += 1;
    g.agreed += toNumber(o.agreed_price);
    g.surcharge += toNumber(o.surcharge_total);
    g.onBehalf += toNumber(o.on_behalf_total);
  });
  return [...map.values()].sort((a, b) => b.agreed + b.surcharge - (a.agreed + a.surcharge));
};

const buildSummarySheet = (wb, ctx, detail) => {
  const { orders, rangeLabel, meta, exporterName } = ctx;
  const ws = wb.addWorksheet('Tổng hợp', { properties: { tabColor: { argb: 'FF047857' } }, views: [{ showGridLines: false }] });
  ws.columns = [{ width: 6 }, { width: 38 }, { width: 16 }, { width: 10 }, { width: 18 }, { width: 16 }, { width: 18 }, { width: 11 }];
  const LAST = 8;
  let r = addBanner(ws, {
    title: 'NEXLOG · BÁO CÁO ĐƠN HÀNG ĐÃ GIAO THÀNH CÔNG',
    subtitle: `Kỳ giao hàng: ${rangeLabel}`,
    meta,
    lastCol: LAST
  });

  // --- Chỉ số tổng ---
  r = addSectionTitle(ws, r, 'Tổng quan', LAST);
  const ref = (tag) => {
    if (!detail.firstData) return null;
    const letter = colLetter(detail.ws, colIndexByTag(tag));
    return `'${DETAIL_SHEET}'!${letter}${detail.totalRow}`;
  };
  const sum = (key) => orders.reduce((s, o) => s + toNumber(o[key]), 0);
  const agreed = sum('agreed_price');
  const surcharge = sum('surcharge_total');
  const stats = [
    ['Số đơn giao thành công', orders.length, NUM_FMT.orders, null],
    ['Tổng giá thỏa thuận', agreed, NUM_FMT.vnd, ref('AGREED')],
    ['Tổng phụ phí đã xác nhận', surcharge, NUM_FMT.vnd, ref('SURCHARGE')],
    ['TỔNG DOANH THU (giá thỏa thuận + phụ phí)', agreed + surcharge, NUM_FMT.vnd, ref('REVENUE'), true],
    ['Thu / chi hộ (không tính doanh thu)', sum('on_behalf_total'), NUM_FMT.vnd, ref('ON_BEHALF')],
    ['Bồi thường đã duyệt (tham khảo)', sum('approved_compensation'), NUM_FMT.vnd, ref('COMPENSATION')]
  ];
  stats.forEach(([label, value, fmt, formula, highlight], i) => {
    const row = ws.getRow(r);
    ws.mergeCells(r, 1, r, 2);
    ws.mergeCells(r, 3, r, 5);
    row.getCell(1).value = label;
    row.getCell(3).value = formula ? { formula, result: value } : value;
    row.getCell(3).numFmt = fmt;
    row.getCell(3).alignment = { horizontal: 'right' };
    styleBodyRow(row, i, 5);
    row.getCell(1).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.text } };
    row.getCell(3).font = { name: FONT, size: highlight ? 12 : 10, bold: true, color: { argb: highlight ? COLORS.goodText : COLORS.brand } };
    if (highlight) {
      [1, 2, 3, 4, 5].forEach((c) => { row.getCell(c).fill = fill(COLORS.goodFill); });
    }
    row.height = highlight ? 26 : 22;
    r += 1;
  });

  // --- Theo khách hàng ---
  const tableBlock = (title, headers, groups, labelCells) => {
    r += 1;
    r = addSectionTitle(ws, r, title, LAST);
    ws.getRow(r).values = headers;
    styleHeaderRow(ws.getRow(r));
    r += 1;
    if (groups.length === 0) {
      emptyRow(ws, r, LAST, 'Không có dữ liệu.');
      r += 1;
      return;
    }
    const first = r;
    const totalRevenue = groups.reduce((s, g) => s + g.agreed + g.surcharge, 0);
    groups.forEach((g, i) => {
      const row = ws.getRow(r);
      row.getCell(1).value = i + 1;
      row.getCell(1).alignment = { horizontal: 'center' };
      labelCells(row, g);
      row.getCell(4).value = g.count;
      row.getCell(4).alignment = { horizontal: 'center' };
      row.getCell(5).value = g.agreed;
      row.getCell(5).numFmt = MONEY_FMT;
      row.getCell(6).value = g.surcharge;
      row.getCell(6).numFmt = MONEY_FMT;
      row.getCell(7).value = { formula: `E${r}+F${r}`, result: g.agreed + g.surcharge };
      row.getCell(7).numFmt = MONEY_FMT;
      row.getCell(8).value = totalRevenue > 0 ? (g.agreed + g.surcharge) / totalRevenue : 0;
      row.getCell(8).numFmt = NUM_FMT.percent;
      row.getCell(8).alignment = { horizontal: 'center' };
      styleBody(row, i, LAST);
      row.getCell(7).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } };
      row.getCell(2).alignment = { wrapText: true, vertical: 'middle' };
      r += 1;
    });
    const last = r - 1;
    const total = ws.getRow(r);
    ws.mergeCells(r, 1, r, 3);
    total.getCell(1).value = 'Tổng cộng';
    total.getCell(1).alignment = { horizontal: 'right' };
    [[4, NUM_FMT.int, (g) => g.count], [5, MONEY_FMT, (g) => g.agreed], [6, MONEY_FMT, (g) => g.surcharge], [7, MONEY_FMT, (g) => g.agreed + g.surcharge]]
      .forEach(([c, fmt, fn]) => {
        const letter = ws.getColumn(c).letter;
        total.getCell(c).value = { formula: `SUM(${letter}${first}:${letter}${last})`, result: groups.reduce((s, g) => s + fn(g), 0) };
        total.getCell(c).numFmt = fmt;
      });
    total.getCell(4).alignment = { horizontal: 'center' };
    total.getCell(8).value = totalRevenue > 0 ? 1 : 0;
    total.getCell(8).numFmt = NUM_FMT.percent;
    total.getCell(8).alignment = { horizontal: 'center' };
    styleTotalRow(total, LAST);
    r += 1;
  };

  tableBlock(
    'Doanh thu theo khách hàng',
    ['STT', 'Khách hàng', 'Mã số thuế', 'Số đơn', 'Giá thỏa thuận', 'Phụ phí', 'Tổng doanh thu', 'Tỷ trọng'],
    groupBy(orders, (o) => o.customer?.id ?? o.customer?.company_name, (o) => ({ name: o.customer?.company_name || '(Chưa rõ khách hàng)', tax: o.customer?.tax_code || '' })),
    (row, g) => {
      row.getCell(2).value = g.name;
      row.getCell(3).value = g.tax || '—';
      row.getCell(3).alignment = { horizontal: 'center' };
    }
  );

  tableBlock(
    'Doanh thu theo điều phối viên phụ trách',
    ['STT', 'Điều phối viên', 'Số điện thoại', 'Số đơn', 'Giá thỏa thuận', 'Phụ phí', 'Tổng doanh thu', 'Tỷ trọng'],
    groupBy(orders, (o) => o.dispatcher?.id ?? o.dispatcher?.name, (o) => ({ name: o.dispatcher?.name || 'Chưa phân công', phone: o.dispatcher?.phone || '' })),
    (row, g) => {
      row.getCell(2).value = g.name;
      row.getCell(3).value = g.phone || '—';
      row.getCell(3).alignment = { horizontal: 'center' };
    }
  );

  // --- Ghi chú ---
  r += 1;
  const flagged = orders.filter((o) => orderReviewNotes(o).length > 0).length;
  r = addNotes(ws, r, [
    'Đơn giao thành công: đơn ở trạng thái Đã giao hàng / Hoàn tất / Đã đóng sau khi giao. Không gồm đơn bị khách từ chối nhận hoặc đã hủy.',
    'Kỳ báo cáo lọc theo ngày giao thành công (giờ Việt Nam), không theo ngày tạo đơn.',
    'Phụ phí chỉ tính khoản đã được điều phối viên xác nhận; chi tiết từng khoản ở sheet "Phụ phí". Số tiền chưa gồm thuế GTGT.',
    flagged > 0
      ? `Có ${flagged} đơn cần lưu ý khi đối chiếu (xem cột "Lưu ý của hệ thống" ở sheet "${DETAIL_SHEET}").`
      : 'Không có đơn nào cần lưu ý đặc biệt.',
    `Kế toán điền kết quả đối chiếu và tình trạng thu tiền của từng đơn ở các cột nền vàng trong sheet "${DETAIL_SHEET}", rồi gửi lại đúng file này cho quản lý.`
  ], LAST);

  // --- Ký duyệt ---
  r += 1;
  const signRow = r;
  const signBlocks = [
    [1, 3, 'NGƯỜI LẬP BÁO CÁO', exporterName || ''],
    [4, 6, 'KẾ TOÁN KIỂM DUYỆT', ''],
    [7, 8, 'XÁC NHẬN', '']
  ];
  signBlocks.forEach(([c1, c2, title, name]) => {
    ws.mergeCells(signRow, c1, signRow, c2);
    const t = ws.getCell(signRow, c1);
    t.value = title;
    t.font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } };
    t.alignment = { horizontal: 'center' };
    ws.mergeCells(signRow + 1, c1, signRow + 1, c2);
    const hint = ws.getCell(signRow + 1, c1);
    hint.value = '(Ký, ghi rõ họ tên)';
    hint.font = { name: FONT, size: 9, italic: true, color: { argb: COLORS.muted } };
    hint.alignment = { horizontal: 'center' };
    ws.mergeCells(signRow + 5, c1, signRow + 5, c2);
    const n = ws.getCell(signRow + 5, c1);
    n.value = name;
    n.font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.text } };
    n.alignment = { horizontal: 'center' };
  });
  ws.getRow(signRow).height = 20;

  setupPrint(ws, { landscape: false });
  return ws;
};

// ---------------------------------------------------------------------------
// Sheet "Phụ phí"
// ---------------------------------------------------------------------------
const buildFeesSheet = (wb, ctx) => {
  const { orders, rangeLabel, meta } = ctx;
  const rows = orders.flatMap((o) => (o.fees || []).map((f) => ({ ...f, order_code: o.order_code, customer: o.customer?.company_name || '' })));
  const ws = wb.addWorksheet('Phụ phí', { properties: { tabColor: { argb: 'FFB45309' } }, views: [{ showGridLines: false }] });
  const COLS = [['STT', 6], ['Mã đơn', 16], ['Khách hàng', 30], ['Loại phụ phí', 30], ['Lý do / diễn giải', 40], ['Tính doanh thu', 12], ['Số tiền (VNĐ)', 15], ['Người ghi nhận', 18], ['Người xác nhận', 18], ['Thời điểm xác nhận', 17]];
  const LAST = COLS.length;
  ws.columns = COLS.map(([, width]) => ({ width }));
  let r = addBanner(ws, { title: 'CHI TIẾT PHỤ PHÍ ĐÃ XÁC NHẬN', subtitle: `Kỳ giao hàng: ${rangeLabel} · ${rows.length} khoản`, meta, lastCol: LAST });
  const headerRowNum = r;
  ws.getRow(r).values = COLS.map(([t]) => t);
  styleHeaderRow(ws.getRow(r));
  r += 1;

  if (rows.length === 0) {
    emptyRow(ws, r, LAST, 'Không có phụ phí nào đã xác nhận cho các đơn trong kỳ.');
    setupPrint(ws, { repeatRows: `${headerRowNum}:${headerRowNum}` });
    return ws;
  }
  const first = r;
  rows.forEach((f, i) => {
    const row = ws.getRow(r);
    row.getCell(1).value = i + 1;
    row.getCell(1).alignment = { horizontal: 'center' };
    row.getCell(2).value = f.order_code;
    row.getCell(3).value = f.customer;
    row.getCell(3).alignment = { wrapText: true };
    row.getCell(4).value = f.label;
    row.getCell(4).alignment = { wrapText: true };
    row.getCell(5).value = f.reason || null;
    row.getCell(5).alignment = { wrapText: true };
    row.getCell(6).value = f.is_collection_on_behalf ? 'Không (thu hộ)' : 'Có';
    row.getCell(7).value = toNumber(f.amount);
    row.getCell(7).numFmt = MONEY_FMT;
    row.getCell(8).value = f.recorded_by || null;
    row.getCell(9).value = f.confirmed_by || null;
    row.getCell(10).value = toExcelVnDate(f.confirmed_at);
    row.getCell(10).numFmt = DATETIME_FMT;
    row.getCell(10).alignment = { horizontal: 'center' };
    styleBody(row, i, LAST);
    row.getCell(2).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } };
    applyStatus(row.getCell(6), f.is_collection_on_behalf ? 'warn' : 'good');
    fitRow(ws, row, [3, 4, 5]);
    r += 1;
  });
  const last = r - 1;
  const total = ws.getRow(r);
  ws.mergeCells(r, 1, r, 6);
  total.getCell(1).value = 'Tổng phụ phí tính doanh thu';
  total.getCell(1).alignment = { horizontal: 'right' };
  total.getCell(7).value = {
    formula: `SUMIFS(G${first}:G${last},F${first}:F${last},"Có")`,
    result: rows.filter((f) => !f.is_collection_on_behalf).reduce((s, f) => s + toNumber(f.amount), 0)
  };
  total.getCell(7).numFmt = MONEY_FMT;
  styleTotalRow(total, LAST);
  r += 1;
  const totalAll = ws.getRow(r);
  ws.mergeCells(r, 1, r, 6);
  totalAll.getCell(1).value = 'Tổng tất cả các khoản (gồm thu / chi hộ)';
  totalAll.getCell(1).alignment = { horizontal: 'right' };
  totalAll.getCell(7).value = { formula: `SUM(G${first}:G${last})`, result: rows.reduce((s, f) => s + toNumber(f.amount), 0) };
  totalAll.getCell(7).numFmt = MONEY_FMT;
  styleTotalRow(totalAll, LAST);

  ws.autoFilter = { from: { row: headerRowNum, column: 1 }, to: { row: last, column: LAST } };
  ws.views = [{ state: 'frozen', ySplit: headerRowNum, showGridLines: false }];
  r += 2;
  addNotes(ws, r, [`Tổng phụ phí tính doanh thu khớp cột "Phụ phí đã xác nhận" ở sheet "${DETAIL_SHEET}". Khoản thu / chi hộ khớp cột "Thu / chi hộ".`], LAST);
  setupPrint(ws, { repeatRows: `${headerRowNum}:${headerRowNum}` });
  return ws;
};

// ---------------------------------------------------------------------------
// Sheet "Hàng hóa"
// ---------------------------------------------------------------------------
const buildCargoSheet = (wb, ctx) => {
  const { orders, rangeLabel, meta } = ctx;
  const rows = orders.flatMap((o) => (o.cargos || []).map((c) => ({ ...c, order_code: o.order_code, customer: o.customer?.company_name || '' })));
  const ws = wb.addWorksheet('Hàng hóa', { properties: { tabColor: { argb: 'FF0E7490' } }, views: [{ showGridLines: false }] });
  const COLS = [['STT', 6], ['Mã đơn', 16], ['Khách hàng', 28], ['Loại hàng', 14], ['Tên hàng', 30], ['Số lượng', 10], ['Đơn vị', 10], ['KL thực tế', 13], ['KL tính cước', 13], ['Kích thước (D×R×C)', 20], ['Giá trị khai báo (VNĐ)', 17], ['Quy cách', 24]];
  const LAST = COLS.length;
  ws.columns = COLS.map(([, width]) => ({ width }));
  let r = addBanner(ws, { title: 'CHI TIẾT HÀNG HÓA ĐÃ GIAO', subtitle: `Kỳ giao hàng: ${rangeLabel} · ${rows.length} dòng hàng`, meta, lastCol: LAST });
  const headerRowNum = r;
  ws.getRow(r).values = COLS.map(([t]) => t);
  styleHeaderRow(ws.getRow(r));
  r += 1;
  if (rows.length === 0) {
    emptyRow(ws, r, LAST, 'Không có dữ liệu hàng hóa.');
    setupPrint(ws, { repeatRows: `${headerRowNum}:${headerRowNum}` });
    return ws;
  }
  const first = r;
  rows.forEach((c, i) => {
    const row = ws.getRow(r);
    row.values = [i + 1, c.order_code, c.customer, c.cargo_type, c.cargo_name, toNumber(c.quantity), c.unit, toNumber(c.actual_weight_kg), toNumber(c.chargeable_weight_kg), c.dimensions || null, toNumber(c.declared_value), c.specification || null];
    row.getCell(1).alignment = { horizontal: 'center' };
    row.getCell(3).alignment = { wrapText: true };
    row.getCell(5).alignment = { wrapText: true };
    row.getCell(6).numFmt = NUM_FMT.int;
    row.getCell(6).alignment = { horizontal: 'center' };
    row.getCell(7).alignment = { horizontal: 'center' };
    row.getCell(8).numFmt = KG_FMT;
    row.getCell(9).numFmt = KG_FMT;
    row.getCell(10).alignment = { horizontal: 'center' };
    row.getCell(11).numFmt = MONEY_FMT;
    row.getCell(12).alignment = { wrapText: true };
    styleBody(row, i, LAST);
    row.getCell(2).font = { name: FONT, size: 10, bold: true, color: { argb: COLORS.brand } };
    fitRow(ws, row, [3, 5, 12]);
    r += 1;
  });
  const last = r - 1;
  const total = ws.getRow(r);
  ws.mergeCells(r, 1, r, 5);
  total.getCell(1).value = 'Tổng cộng';
  total.getCell(1).alignment = { horizontal: 'right' };
  [[6, NUM_FMT.int, 'quantity'], [8, KG_FMT, 'actual_weight_kg'], [9, KG_FMT, 'chargeable_weight_kg'], [11, MONEY_FMT, 'declared_value']].forEach(([c, fmt, key]) => {
    const letter = ws.getColumn(c).letter;
    total.getCell(c).value = { formula: `SUBTOTAL(9,${letter}${first}:${letter}${last})`, result: rows.reduce((s, x) => s + toNumber(x[key]), 0) };
    total.getCell(c).numFmt = fmt;
  });
  total.getCell(6).alignment = { horizontal: 'center' };
  styleTotalRow(total, LAST);
  ws.autoFilter = { from: { row: headerRowNum, column: 1 }, to: { row: last, column: LAST } };
  ws.views = [{ state: 'frozen', ySplit: headerRowNum, showGridLines: false }];
  setupPrint(ws, { repeatRows: `${headerRowNum}:${headerRowNum}` });
  return ws;
};

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
/**
 * @param {object} ExcelJS - module exceljs
 * @param {object} params
 * @param {object} params.report       - kết quả GET /manager/orders/delivered-report
 * @param {string} [params.exporterName] - tên người xuất (Quản lý)
 * @param {string} [params.scopeLabel]   - phạm vi lọc thêm (VD "Điều phối viên: A")
 * @param {Date}   [params.exportedAt]
 */
export const buildDeliveredOrdersWorkbook = (ExcelJS, { report, exporterName = '', scopeLabel = '', exportedAt = new Date() }) => {
  const orders = Array.isArray(report?.orders) ? report.orders : [];
  const rangeLabel = formatRangeLabel(report?.range);
  const wb = new ExcelJS.Workbook();
  wb.creator = exporterName || 'NEXLOG';
  wb.company = 'NEXLOG';
  wb.title = `Báo cáo đơn đã giao thành công — ${rangeLabel}`;
  wb.created = exportedAt;

  const meta = [
    `Xuất lúc ${fmtNow(exportedAt)}`,
    exporterName ? `Người xuất: ${exporterName}` : null,
    scopeLabel || null,
    'Nguồn: Hệ thống NEXLOG'
  ].filter(Boolean).join('   ·   ');

  const ctx = { orders, rangeLabel, meta, exporterName };
  // Sheet Tổng hợp đứng đầu nhưng tham chiếu dòng tổng của sheet chi tiết → dựng chi tiết trước rồi đổi thứ tự
  const detail = buildDetailSheet(wb, ctx);
  const summary = buildSummarySheet(wb, ctx, detail);
  const fees = buildFeesSheet(wb, ctx);
  const cargo = buildCargoSheet(wb, ctx);
  [summary, detail.ws, fees, cargo].forEach((ws, i) => { ws.orderNo = i; });
  wb.views = [{ activeTab: 0, firstSheet: 0, visibility: 'visible' }];
  return wb;
};

export const downloadDeliveredOrdersReport = async (params) => {
  const mod = await import('exceljs');
  const ExcelJS = mod.default || mod;
  const wb = buildDeliveredOrdersWorkbook(ExcelJS, params);
  const buffer = await wb.xlsx.writeBuffer();
  const filename = buildDeliveredReportFilename(params?.report?.range);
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
