const nodemailer = require('nodemailer');

const escapeHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Danh sách email cá nhân cũ không được phép dùng làm SMTP gửi thư hệ thống
const BLOCKED_SENDER_EMAILS = new Set(['hchi50258@gmail.com']);

const isTestOrSeedRuntime = () => {
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'test') return true;
  if (String(process.env.EMAIL_DISABLE_REAL_SEND || '').toLowerCase() === 'true') return true;
  if (Array.isArray(process.execArgv) && process.execArgv.includes('--test')) return true;
  if (
    Array.isArray(process.argv) &&
    process.argv.some((arg) =>
      /(?:^|[\\/])(tests?|scripts[\\/](seed|audit|verify))/i.test(String(arg || ''))
    )
  ) {
    return true;
  }
  return false;
};

const isMockOrTestEmail = (mailOptions = {}) => {
  const rawTo = Array.isArray(mailOptions.to)
    ? mailOptions.to.join(',')
    : String(mailOptions.to || '');
  const toAddr = rawTo.trim().toLowerCase();
  if (!toAddr) return true;

  // Chặn toàn bộ tiền tố & tên miền giả lập / seed / kiểm thử tự động (tránh Gmail bounce retry nhiều ngày)
  if (
    /(?:^|[<\s,;])(it-test-|it-more-|it-flow-|unit-test|audit-test|systest|seed-|mock-|fake-)/i.test(
      toAddr
    )
  ) {
    return true;
  }
  if (
    /@(test\.vn|test\.com|example\.com|example\.vn|example\.org|none\.com|invalid|localhost|minhphat\.vn|hoanglong\.vn|nexlog\.local)(?:$|[>\s,;])/i.test(
      toAddr
    )
  ) {
    return true;
  }

  const subject = String(mailOptions.subject || '');
  const html = String(mailOptions.html || '');
  if (/\[UNIT_TEST\]|IT-TEST\s/i.test(subject) || /\[UNIT_TEST\]/i.test(html)) {
    return true;
  }

  return false;
};

const createMockTransporter = (reason = 'mock') => ({
  sendMail: async (mailOptions = {}) => {
    console.log(
      `[EmailService] (${reason}) Bỏ qua gửi SMTP thật -> To: ${mailOptions.to || '(none)'} | Subject: ${mailOptions.subject || ''}`
    );
    return { messageId: `mock-${reason}-${Date.now()}` };
  },
});

// Cấu hình SMTP transport hoặc mock/test account
let transporter = null;

const getTransporter = async () => {
  if (transporter) return transporter;

  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').replace(/\s+/g, '');
  const smtpUserLower = smtpUser.toLowerCase();

  // Giữ tương thích cho spy test nội bộ (wf4FullSystemTest gán SMTP_USER = 'systest@nexlog.vn')
  const isInternalSpyTest = smtpUserLower === 'systest@nexlog.vn';

  // 1. Không bao giờ gửi SMTP thật khi chạy unit/integration test hoặc seed script
  if (!isInternalSpyTest && isTestOrSeedRuntime()) {
    transporter = createMockTransporter('test-runtime');
    return transporter;
  }

  // 2. Chặn cứng nếu .env cũ trên máy thành viên còn lưu Gmail cá nhân
  if (BLOCKED_SENDER_EMAILS.has(smtpUserLower)) {
    console.warn(
      `[EmailService] Từ chối dùng email cá nhân (${smtpUser}) làm SMTP hệ thống. Vui lòng đổi SMTP_USER sang nexlogcustomerservice@gmail.com.`
    );
    transporter = createMockTransporter('blocked-personal-sender');
    return transporter;
  }

  // 3. Sử dụng cấu hình SMTP thật từ .env
  if (smtpUser && smtpPass) {
    try {
      const realTransporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'smtp.gmail.com',
        port: Number(process.env.SMTP_PORT || 587),
        secure: String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      await realTransporter.verify();
      const origSendMail = realTransporter.sendMail.bind(realTransporter);
      realTransporter.sendMail = async (mailOptions = {}) => {
        if (!isInternalSpyTest && isMockOrTestEmail(mailOptions)) {
          console.log(
            `[EmailService] Bỏ qua gửi SMTP thật tới địa chỉ/nội dung test hoặc seed: ${mailOptions.to}`
          );
          return { messageId: `skipped-test-${Date.now()}` };
        }
        return origSendMail(mailOptions);
      };
      transporter = realTransporter;
      console.log('[EmailService] SMTP transport connected and verified.');
      return transporter;
    } catch (smtpErr) {
      console.warn(
        `[EmailService] SMTP verification failed (${smtpErr.code || smtpErr.name}). Falling back to mock preview...`
      );
    }
  }

  // 4. Fallback an toàn ra console mock (không đẩy ra mạng ngoài)
  transporter = createMockTransporter('no-smtp');
  return transporter;
};

const DEFAULT_SYSTEM_EMAIL = 'nexlogcustomerservice@gmail.com';

const PLAIN_EMAIL_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

// Lấy địa chỉ email thuần từ "Tên <a@b.c>" hoặc "a@b.c"; không hợp lệ / bị chặn → ''
const extractAllowedEmail = (raw) => {
  const value = String(raw || '').trim();
  const angleMatch = /<([^<>\s]+@[^<>\s]+)>/.exec(value);
  const candidate = angleMatch ? angleMatch[1].trim() : PLAIN_EMAIL_REGEX.test(value) ? value : '';
  if (!candidate || BLOCKED_SENDER_EMAILS.has(candidate.toLowerCase())) return '';
  return candidate;
};

// Thứ tự ưu tiên: SMTP_FROM → SMTP_USER (tài khoản SMTP đang đăng nhập) → email hệ thống mặc định
const getSystemEmail = () =>
  extractAllowedEmail(process.env.SMTP_FROM) ||
  extractAllowedEmail(process.env.SMTP_USER) ||
  DEFAULT_SYSTEM_EMAIL;

const getFromAddress = (displayName = 'NEXLOG Logistics') => {
  const rawFrom = String(process.env.SMTP_FROM || '').trim();
  if (rawFrom && extractAllowedEmail(rawFrom)) {
    return rawFrom;
  }
  return `${displayName} <${getSystemEmail()}>`;
};

module.exports = {
  escapeHtml,
  getTransporter,
  isMockOrTestEmail,
  DEFAULT_SYSTEM_EMAIL,
  getSystemEmail,
  getFromAddress,
};
