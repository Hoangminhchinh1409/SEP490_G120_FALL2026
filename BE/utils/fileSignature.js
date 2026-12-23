/**
 * Kiểm tra nội dung tệp base64 có đúng loại đã khai (đọc vài byte đầu - "chữ ký" của định dạng).
 * Chặn tệp EXE (bắt đầu bằng "MZ") hay tệp khác đổi tên / đổi loại thành PDF, ảnh, Word, Excel.
 */
const startsWith = (buf, bytes, offset = 0) =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

const ascii = (text) => [...text].map((c) => c.charCodeAt(0));

const KIND_CHECKS = {
  pdf: (buf) => startsWith(buf, ascii('%PDF-')),
  png: (buf) => startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  jpeg: (buf) => startsWith(buf, [0xff, 0xd8, 0xff]),
  webp: (buf) => startsWith(buf, ascii('RIFF')) && startsWith(buf, ascii('WEBP'), 8),
  // docx / xlsx là tệp nén ZIP
  zip: (buf) => startsWith(buf, [0x50, 0x4b, 0x03, 0x04]),
  // doc / xls đời cũ (OLE)
  ole: (buf) => startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
};

const MIME_KIND = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/webp': 'webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'zip',
  'application/vnd.ms-excel': 'ole',
  'application/msword': 'ole'
};

/** true nếu phần đầu nội dung base64 khớp loại tệp (MIME) đã khai; MIME lạ trả false. */
const contentMatchesMime = (mime, base64) => {
  const kind = MIME_KIND[String(mime || '').toLowerCase().trim()];
  if (!kind) return false;
  const head = Buffer.from(String(base64 || '').slice(0, 64), 'base64');
  return KIND_CHECKS[kind](head);
};

/** Tách data URI "data:<mime>;base64,<dữ liệu>"; null nếu không đúng dạng. */
const parseBase64DataUri = (value) => {
  const match = /^data:([^;,]+);base64,(.*)$/is.exec(String(value || '').trim());
  return match ? { mime: match[1].toLowerCase().trim(), base64: match[2] } : null;
};

module.exports = { contentMatchesMime, parseBase64DataUri };
