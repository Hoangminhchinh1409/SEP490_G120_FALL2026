// Đọc file Excel kế toán gửi lại (đúng file "Đơn đã giao thành công" Quản lý đã xuất từ hệ thống).
// Chỉ đọc dữ liệu; việc đối chiếu với đơn trên hệ thống do máy chủ làm (xem trước rồi ghi nhận).
// Hàm nhận ExcelJS làm tham số để trang chỉ tải thư viện khi cần.
import { DETAIL_SHEET, IMPORT_HEADERS, IMPORT_HEADER_ALIASES } from './deliveredOrdersExcel.js';

const fold = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Giá trị thực của ô: rich text, công thức (lấy kết quả), siêu liên kết, ngày. */
export const cellValue = (cell) => {
  const v = cell?.value;
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return v.result ?? null;
    if ('text' in v) return v.text;
    if ('error' in v) return null;
  }
  return v;
};

const cellText = (cell) => {
  const v = cellValue(cell);
  return v === null || v === undefined ? '' : String(v).trim();
};

const pad = (n) => String(n).padStart(2, '0');

/** Ngày trong ô → "YYYY-MM-DD". Ngày Excel là "giờ địa phương không múi giờ" nên đọc theo UTC. */
export const toYmd = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return String(value);
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  if (typeof value === 'number' && value > 20000 && value < 80000) {
    return toYmd(new Date(Math.round((value - 25569) * 86400000)));
  }
  const s = String(value).trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return s; // để máy chủ báo lỗi ngày không hợp lệ
};

/**
 * Số tiền trong ô: số hoặc chuỗi "1.500.000 đ". null nếu trống.
 * Ô không đọc được thì giữ nguyên chữ để máy chủ báo lỗi dòng
 * (NaN gửi qua JSON thành null, máy chủ sẽ hiểu nhầm là ô trống).
 */
export const toMoney = (value) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  const text = String(value).trim();
  if (text === '' || text === '-') return null;
  const compact = text.replace(/vnđ|vnd|đ/gi, '').replace(/\s+/g, '');
  if (/^\d+$/.test(compact)) return Number(compact);
  if (/^\d{1,3}(\.\d{3})+$/.test(compact)) return Number(compact.replace(/\./g, ''));
  if (/^\d{1,3}(,\d{3})+$/.test(compact)) return Number(compact.replace(/,/g, ''));
  return text;
};

const findHeaderRow = (ws) => {
  const limit = Math.min(ws.rowCount || 0, 40);
  for (let r = 1; r <= limit; r += 1) {
    const row = ws.getRow(r);
    let found = false;
    row.eachCell((cell) => {
      if (fold(cellText(cell)) === fold(IMPORT_HEADERS.orderCode)) found = true;
    });
    if (found) return r;
  }
  return null;
};

/**
 * @param {object} ExcelJS
 * @param {ArrayBuffer} buffer
 * @returns {Promise<{ rows: object[], problems: string[] }>}
 *   rows: { row_number, order_code, review_result, payment_status, paid_amount, paid_date, payment_ref, accountant_note, file_revenue }
 */
export const parseReturnedWorkbook = async (ExcelJS, buffer) => {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    throw new Error('Không đọc được file. Vui lòng chọn file Excel (.xlsx) kế toán gửi lại.');
  }

  let ws = wb.getWorksheet(DETAIL_SHEET);
  let headerRow = ws ? findHeaderRow(ws) : null;
  if (!headerRow) {
    ws = wb.worksheets.find((sheet) => findHeaderRow(sheet));
    headerRow = ws ? findHeaderRow(ws) : null;
  }
  if (!ws || !headerRow) {
    throw new Error(`Không tìm thấy sheet "${DETAIL_SHEET}" có cột "${IMPORT_HEADERS.orderCode}". Vui lòng dùng đúng file đã xuất từ hệ thống.`);
  }

  const cols = {};
  ws.getRow(headerRow).eachCell((cell, colNumber) => {
    const title = fold(cellText(cell));
    const key = Object.keys(IMPORT_HEADERS).find(
      (k) => fold(IMPORT_HEADERS[k]) === title || (IMPORT_HEADER_ALIASES[k] || []).some((alias) => fold(alias) === title)
    );
    if (key && !cols[key]) cols[key] = colNumber;
  });
  const problems = [];
  const missing = ['review', 'payment'].filter((k) => !cols[k]).map((k) => `"${IMPORT_HEADERS[k]}"`);
  if (missing.length) {
    throw new Error(`File thiếu cột ${missing.join(', ')}. Vui lòng dùng file xuất từ hệ thống (bản có cột thu tiền).`);
  }

  const read = (row, key) => (cols[key] ? cellValue(row.getCell(cols[key])) : null);
  const rows = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const code = cellText(row.getCell(cols.orderCode));
    if (!code) continue;
    if (fold(code).startsWith('tong cong') || fold(cellText(row.getCell(1))).startsWith('tong cong')) break;
    const text = (key) => {
      const v = read(row, key);
      return v === null || v === undefined ? '' : String(v).trim();
    };
    rows.push({
      row_number: r,
      order_code: code,
      review_result: text('review') || null,
      payment_status: text('payment') || null,
      paid_amount: toMoney(read(row, 'paidAmount')),
      paid_date: toYmd(read(row, 'paidDate')),
      payment_ref: text('paymentRef') || null,
      accountant_note: text('note') || null,
      file_revenue: toMoney(read(row, 'revenue'))
    });
  }
  if (rows.length === 0) problems.push('File không có dòng đơn hàng nào.');
  return { rows, problems };
};
