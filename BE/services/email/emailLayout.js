// Khung email dùng chung cho email gửi khách (bảng + style inline để hiển thị đúng trên Gmail / Outlook).
// Cùng phong cách với email link theo dõi (sendTrackingLinkEmail).
const { escapeHtml } = require('./emailTransporter');

const TONES = {
  green: { badgeBg: '#d1fae5', badgeText: '#047857', accent: '#059669', soft: '#ecfdf5', border: '#a7f3d0', text: '#065f46' },
  red: { badgeBg: '#fee2e2', badgeText: '#b91c1c', accent: '#dc2626', soft: '#fef2f2', border: '#fecaca', text: '#7f1d1d' },
  blue: { badgeBg: '#dbeafe', badgeText: '#1d4ed8', accent: '#1d4ed8', soft: '#eff6ff', border: '#bfdbfe', text: '#1e3a8a' },
  amber: { badgeBg: '#fef3c7', badgeText: '#92400e', accent: '#d97706', soft: '#fffbeb', border: '#fde68a', text: '#78350f' },
  slate: { badgeBg: '#e2e8f0', badgeText: '#334155', accent: '#0f172a', soft: '#f8fafc', border: '#e2e8f0', text: '#334155' }
};

const pad = (n) => String(n).padStart(2, '0');

// dd/MM/yyyy theo giờ Việt Nam (SRS V.3)
const formatVnDate = (value) => {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const vn = new Date(d.getTime() + 7 * 3600000);
  return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()}`;
};

const formatVnd = (value) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;

// "Kính gửi Công ty ABC (Anh A)" — bỏ phần trong ngoặc khi trùng tên
const greetingName = (customerName, contactPerson) => {
  const name = String(customerName || 'Quý khách hàng').trim();
  const contact = String(contactPerson || '').trim();
  return contact && contact.toLowerCase() !== name.toLowerCase() ? `${name} (${contact})` : name;
};

// Bảng "nhãn — giá trị"; bỏ dòng không có giá trị. value là HTML đã escape.
const summaryTable = (rows) => {
  const visible = rows.filter((r) => r && r.value !== null && r.value !== undefined && r.value !== '');
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">
      <tr><td style="padding:4px 18px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${visible
            .map((r, i) => {
              const border = i === visible.length - 1 ? '' : 'border-bottom:1px solid #e2e8f0;';
              return `
          <tr>
            <td valign="top" style="padding:10px 12px 10px 0;${border}font-size:13px;color:#64748b;white-space:nowrap;">${r.label}</td>
            <td valign="top" style="padding:10px 0;${border}font-size:13px;color:#0f172a;font-weight:600;text-align:right;line-height:1.5;${r.style || ''}">${r.value}</td>
          </tr>`;
            })
            .join('')}
        </table>
      </td></tr>
    </table>`;
};

// Khung nhấn mạnh có tiêu đề (lý do từ chối, phương án xử lý...)
const calloutBox = (tone, title, html) => {
  const t = TONES[tone] || TONES.slate;
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${t.soft};border:1px solid ${t.border};border-left:4px solid ${t.accent};border-radius:12px;">
      <tr><td style="padding:16px 18px;font-size:14px;line-height:1.6;color:${t.text};">
        ${title ? `<div style="font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;margin-bottom:6px;">${title}</div>` : ''}
        ${html}
      </td></tr>
    </table>`;
};

// Thẻ số tiền lớn ở giữa
const amountCard = (tone, label, amountText, subHtml) => {
  const t = TONES[tone] || TONES.green;
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${t.soft};border:1px solid ${t.border};border-radius:14px;">
      <tr><td align="center" style="padding:22px 18px;">
        <div style="font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:${t.text};">${label}</div>
        <div style="font-size:32px;line-height:1.2;font-weight:900;color:${t.accent};font-family:Consolas,'Courier New',monospace;margin:6px 0 4px;">${amountText}</div>
        ${subHtml ? `<div style="font-size:13px;color:${t.text};line-height:1.5;">${subHtml}</div>` : ''}
      </td></tr>
    </table>`;
};

// Danh sách bước đánh số
const stepList = (title, steps) => `
  <div style="font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#64748b;margin-bottom:14px;">${title}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${steps
      .map(
        (s, i) => `
    <tr>
      <td width="40" valign="top" style="padding:0 0 14px;">
        <div style="width:28px;height:28px;line-height:28px;border-radius:14px;background:#dbeafe;color:#1d4ed8;font-weight:800;font-size:13px;text-align:center;">${i + 1}</div>
      </td>
      <td valign="top" style="padding:3px 0 14px;">
        <div style="font-size:14px;font-weight:700;color:#0f172a;">${s.title}</div>
        <div style="font-size:13px;color:#64748b;line-height:1.5;">${s.desc}</div>
      </td>
    </tr>`
      )
      .join('')}
  </table>`;

/**
 * Khung email đầy đủ.
 * Tất cả tham số dạng HTML (*Html) phải được escape trước khi truyền vào.
 */
const renderEmailLayout = ({
  title,
  preheader,
  badge,
  badgeTone = 'blue',
  heading,
  greetingHtml,
  introHtml,
  sections = [],
  cta,
  helpHtml
}) => {
  const t = TONES[badgeTone] || TONES.blue;
  const safeCtaUrl = cta?.url ? escapeHtml(cta.url) : '';
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title || heading || 'NEXLOG')}</title>
</head>
<body style="margin:0;padding:0;background:#eef2f7;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#0f172a;">
  ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;">${preheader}</div>` : ''}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:#0b1f3a;padding:20px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="font-size:20px;font-weight:900;letter-spacing:1px;color:#ffffff;">NEX<span style="color:#f97316;">LOG</span></td>
                  <td align="right" style="font-size:11px;color:#94a3b8;letter-spacing:1px;text-transform:uppercase;">ALS · Logistics Hàng không</td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:28px 28px 4px;">
              ${badge ? `<div style="display:inline-block;background:${t.badgeBg};color:${t.badgeText};font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;padding:5px 10px;border-radius:999px;">${badge}</div>` : ''}
              <h1 style="margin:14px 0 10px;font-size:22px;line-height:1.35;color:#0f172a;">${heading}</h1>
              ${greetingHtml ? `<p style="margin:0 0 8px;font-size:14px;color:#0f172a;">Kính gửi <b>${greetingHtml}</b>,</p>` : ''}
              ${introHtml ? `<p style="margin:0;font-size:14px;line-height:1.65;color:#475569;">${introHtml}</p>` : ''}
            </td>
          </tr>

          ${sections.filter(Boolean).map((html) => `
          <tr>
            <td style="padding:18px 28px 0;">${html}</td>
          </tr>`).join('')}

          ${safeCtaUrl ? `
          <tr>
            <td align="center" style="padding:26px 28px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="background:${cta.color || '#1d4ed8'};border-radius:10px;">
                    <a href="${safeCtaUrl}" target="_blank" style="display:inline-block;padding:14px 30px;font-size:15px;font-weight:800;color:#ffffff;text-decoration:none;">${cta.label} &rarr;</a>
                  </td>
                </tr>
              </table>
              <p style="margin:12px 0 0;font-size:12px;color:#94a3b8;line-height:1.5;">Nút không hoạt động? Sao chép link sau vào trình duyệt:<br>
                <a href="${safeCtaUrl}" target="_blank" style="color:#1d4ed8;word-break:break-all;">${safeCtaUrl}</a>
              </p>
            </td>
          </tr>` : ''}

          ${helpHtml ? `
          <tr>
            <td style="padding:22px 28px 26px;">${calloutBox('amber', '', helpHtml)}</td>
          </tr>` : '<tr><td style="padding:0 0 26px;"></td></tr>'}

          <tr>
            <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 28px;text-align:center;font-size:11px;line-height:1.6;color:#94a3b8;">
              <b style="color:#64748b;">Công ty Cổ phần Logistics Hàng không (ALS) — Hệ thống điều vận NEXLOG</b><br>
              Ga Hàng hóa Kéo dài ALS, Cảng HKQT Nội Bài, Sóc Sơn, Hà Nội
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

module.exports = {
  renderEmailLayout,
  summaryTable,
  calloutBox,
  amountCard,
  stepList,
  greetingName,
  formatVnDate,
  formatVnd
};
