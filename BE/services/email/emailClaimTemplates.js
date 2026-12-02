const { nodemailer, escapeHtml, getTransporter, getSystemEmail, getFromAddress } = require('./emailTransporter');
const {
  renderEmailLayout,
  summaryTable,
  calloutBox,
  amountCard,
  stepList,
  greetingName,
  formatVnd
} = require('./emailLayout');

const HANDLING_TEXT = {
  COMPANY_RECOVERY: 'NEXLOG thu hồi hàng hư hỏng và bồi thường 100% giá trị khai báo (trong hạn mức)',
  CUSTOMER_RETAIN: 'Quý khách giữ lại hàng, NEXLOG bồi thường phần giá trị bị thiệt hại'
};

const surveyValueHtml = (surveyOrgReport, surveyReportFileUrl, linkColor) => {
  if (!surveyOrgReport && !surveyReportFileUrl) return null;
  const text = surveyOrgReport ? escapeHtml(surveyOrgReport) : 'Đã đính kèm';
  const link = surveyReportFileUrl
    ? `<br><a href="${escapeHtml(surveyReportFileUrl)}" target="_blank" style="color:${linkColor};font-size:12px;font-weight:600;">Xem biên bản giám định</a>`
    : '';
  return `${text}${link}`;
};

const helpBlock = (contactHotline) => {
  const hotline = String(contactHotline || '1900 3133');
  return `Cần hỗ trợ? Gọi Hotline <a href="tel:${hotline.replace(/[^0-9]/g, '')}" style="color:#78350f;font-weight:800;">${escapeHtml(hotline)}</a> hoặc trả lời email này (<b>${escapeHtml(getSystemEmail())}</b>). Vui lòng ghi mã hồ sơ khi liên hệ.`;
};

/**
 * Gửi email thông báo PHÊ DUYỆT BỒI THƯỜNG tới Khách hàng (BF-04)
 */
const sendIncidentCompensationApprovalEmail = async ({
  customerEmail,
  customerName,
  contactPerson,
  orderCode,
  tripCode,
  incidentCode,
  claimCode,
  incidentType,
  cargoDescription,
  declaredValue,
  damagePercentage,
  approvedAmount,
  goodsHandlingMethod,
  contractClauseRef,
  resolutionNote,
  surveyOrgReport,
  surveyReportFileUrl,
  contactHotline = '1900 3133',
  trackingUrl
}) => {
  const mailTransporter = await getTransporter();
  const amountText = formatVnd(approvedAmount);
  const recordCode = claimCode || incidentCode || '';
  const isRecovery = goodsHandlingMethod === 'COMPANY_RECOVERY';
  const declared = Number(declaredValue || 0);
  const pct = Number(damagePercentage || 0);

  const htmlContent = renderEmailLayout({
    title: `Phê duyệt bồi thường đơn #${orderCode || ''}`,
    preheader: `NEXLOG chấp thuận bồi thường ${amountText} cho đơn hàng #${escapeHtml(orderCode || '')}.`,
    badge: 'Đã duyệt bồi thường',
    badgeTone: 'green',
    heading: 'Yêu cầu bồi thường của Quý khách đã được chấp thuận',
    greetingHtml: escapeHtml(greetingName(customerName, contactPerson)),
    introHtml: `NEXLOG chân thành xin lỗi vì sự cố xảy ra với lô hàng thuộc đơn <b>#${escapeHtml(orderCode || '')}</b>. Sau khi thẩm định hồ sơ và đối chiếu hợp đồng vận chuyển, chúng tôi chấp thuận bồi thường cho Quý khách như sau:`,
    sections: [
      amountCard(
        'green',
        'Số tiền bồi thường',
        amountText,
        escapeHtml(isRecovery ? HANDLING_TEXT.COMPANY_RECOVERY : HANDLING_TEXT.CUSTOMER_RETAIN)
      ),
      summaryTable([
        { label: 'Mã hồ sơ', value: escapeHtml(recordCode), style: "font-family:Consolas,'Courier New',monospace;color:#047857;" },
        { label: 'Đơn hàng', value: `#${escapeHtml(orderCode || '')}${tripCode && tripCode !== 'N/A' ? ` · ${escapeHtml(tripCode)}` : ''}` },
        { label: 'Loại sự cố', value: escapeHtml(incidentType || 'Sự cố vận chuyển') },
        { label: 'Hàng hóa', value: escapeHtml(cargoDescription || 'Theo vận đơn') },
        { label: 'Giá trị khai báo', value: declared > 0 ? formatVnd(declared) : null },
        { label: 'Tỷ lệ thiệt hại', value: !isRecovery && pct > 0 ? `${pct}%` : null },
        { label: 'Căn cứ', value: escapeHtml(contractClauseRef || 'Điều 8.2 - Bồi thường thiệt hại hàng hóa') },
        { label: 'Biên bản giám định', value: surveyValueHtml(surveyOrgReport, surveyReportFileUrl, '#047857') }
      ]),
      resolutionNote ? calloutBox('green', 'Ghi chú của NEXLOG', escapeHtml(resolutionNote)) : null,
      stepList('Các bước tiếp theo', [
        {
          title: 'Xác nhận thông tin nhận tiền',
          desc: 'Điều phối viên NEXLOG sẽ gọi điện cho Quý khách để xác nhận tài khoản ngân hàng thụ hưởng.'
        },
        {
          title: 'Chuyển khoản bồi thường',
          desc: `NEXLOG chuyển khoản <b>${amountText}</b> và gửi email kèm biên lai (ủy nhiệm chi) cho Quý khách.`
        },
        {
          title: 'Xác nhận đã nhận tiền',
          desc: 'Quý khách bấm “Xác nhận đã nhận tiền” trên trang theo dõi đơn hàng. Hồ sơ tự đóng sau 7 ngày nếu không có phản hồi.'
        }
      ])
    ],
    cta: trackingUrl ? { url: trackingUrl, label: 'Theo dõi hồ sơ bồi thường', color: '#059669' } : null,
    helpHtml: helpBlock(contactHotline)
  });

  try {
    const fromAddress = getFromAddress('ALS NEXLOG - Bộ phận Bồi thường');
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail || 'khachhang@example.com',
      subject: `[NEXLOG] Đã duyệt bồi thường ${amountText} — Đơn #${orderCode || ''}${recordCode ? ` (${recordCode})` : ''}`,
      html: htmlContent
    });
    const previewUrl = nodemailer.getTestMessageUrl ? nodemailer.getTestMessageUrl(info) : null;
    console.log('[EmailService] Incident compensation approval email sent:', info.messageId, previewUrl || '');
    return { success: true, messageId: info.messageId, previewUrl: previewUrl || null };
  } catch (error) {
    console.error('[EmailService] Error sending incident approval email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Gửi email thông báo TỪ CHỐI BỒI THƯỜNG kèm lý do & điều khoản hợp đồng tới Khách hàng (BF-04)
 */
const sendIncidentCompensationRejectionEmail = async ({
  customerEmail,
  customerName,
  contactPerson,
  orderCode,
  tripCode,
  incidentCode,
  claimCode,
  incidentType,
  cargoDescription,
  rejectionReason,
  rejectionClause,
  resolutionNote,
  surveyOrgReport,
  surveyReportFileUrl,
  contactHotline = '1900 3133',
  trackingUrl
}) => {
  const mailTransporter = await getTransporter();
  const recordCode = claimCode || incidentCode || '';
  const reasonText = rejectionReason || resolutionNote || 'Tổn thất không thuộc trách nhiệm của đơn vị vận chuyển theo hồ sơ thẩm định.';
  const extraNote = resolutionNote && resolutionNote !== rejectionReason && !String(resolutionNote).includes(String(rejectionReason || '')) ? resolutionNote : null;

  const htmlContent = renderEmailLayout({
    title: `Kết quả thẩm định bồi thường đơn #${orderCode || ''}`,
    preheader: `Kết quả thẩm định yêu cầu bồi thường cho đơn hàng #${escapeHtml(orderCode || '')}.`,
    badge: 'Không đủ điều kiện bồi thường',
    badgeTone: 'red',
    heading: 'Kết quả thẩm định yêu cầu bồi thường',
    greetingHtml: escapeHtml(greetingName(customerName, contactPerson)),
    introHtml: `Cảm ơn Quý khách đã phản ánh sự cố với đơn hàng <b>#${escapeHtml(orderCode || '')}</b>. Sau khi thẩm định hồ sơ và đối chiếu hợp đồng vận chuyển, NEXLOG rất tiếc <b>chưa thể chấp thuận</b> yêu cầu bồi thường vì lý do dưới đây.`,
    sections: [
      calloutBox(
        'red',
        'Lý do',
        `${escapeHtml(reasonText)}<div style="margin-top:10px;font-size:13px;"><b>Căn cứ hợp đồng:</b> ${escapeHtml(rejectionClause || 'Điều 4.2 - Miễn trừ trách nhiệm theo Hợp đồng')}</div>`
      ),
      summaryTable([
        { label: 'Mã hồ sơ', value: escapeHtml(recordCode), style: "font-family:Consolas,'Courier New',monospace;color:#b91c1c;" },
        { label: 'Đơn hàng', value: `#${escapeHtml(orderCode || '')}${tripCode && tripCode !== 'N/A' ? ` · ${escapeHtml(tripCode)}` : ''}` },
        { label: 'Loại sự cố', value: escapeHtml(incidentType || 'Sự cố vận chuyển') },
        { label: 'Hàng hóa', value: escapeHtml(cargoDescription || 'Theo vận đơn') },
        { label: 'Biên bản giám định', value: surveyValueHtml(surveyOrgReport, surveyReportFileUrl, '#b91c1c') },
        { label: 'Ghi chú thẩm định', value: extraNote ? escapeHtml(extraNote) : null, style: 'font-weight:500;' }
      ]),
      stepList('Các bước tiếp theo', [
        {
          title: 'Điều phối viên liên hệ',
          desc: 'Điều phối viên NEXLOG sẽ gọi điện để giải thích chi tiết kết quả thẩm định cho Quý khách.'
        },
        {
          title: 'Bổ sung tài liệu (nếu có)',
          desc: 'Nếu Quý khách có thêm chứng từ hoặc biên bản giám định độc lập, vui lòng gửi qua Hotline hoặc trả lời email này để NEXLOG xem xét lại.'
        }
      ])
    ],
    cta: trackingUrl ? { url: trackingUrl, label: 'Xem chi tiết hồ sơ', color: '#0f172a' } : null,
    helpHtml: helpBlock(contactHotline)
  });

  try {
    const fromAddress = getFromAddress('ALS NEXLOG - Bộ phận Bồi thường');
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail || 'khachhang@example.com',
      subject: `[NEXLOG] Kết quả thẩm định bồi thường — Đơn #${orderCode || ''}${recordCode ? ` (${recordCode})` : ''}`,
      html: htmlContent
    });
    const previewUrl = nodemailer.getTestMessageUrl ? nodemailer.getTestMessageUrl(info) : null;
    console.log('[EmailService] Incident compensation rejection email sent:', info.messageId, previewUrl || '');
    return { success: true, messageId: info.messageId, previewUrl: previewUrl || null };
  } catch (error) {
    console.error('[EmailService] Error sending incident rejection email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Gửi email thông báo ĐÃ CHI TRẢ TIỀN BỒI THƯỜNG kèm chứng từ để Khách hàng xác nhận (BF-04)
 */
const sendClaimPaymentRecordedEmail = async ({
  customerEmail,
  customerName,
  contactPerson,
  orderCode,
  claimCode,
  approvedAmount,
  paymentDate,
  transactionCode,
  paymentProofUrl,
  paymentNote,
  contactHotline = '1900 1234',
  trackingUrl
}) => {
  const mailTransporter = await getTransporter();
  const formattedAmount = Number(approvedAmount || 0).toLocaleString('vi-VN');
  const formattedDate = paymentDate ? escapeHtml(paymentDate) : new Date().toISOString().split('T')[0];

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 20px 10px; color: #1e293b; }
        .container { max-width: 650px; margin: 0 auto; background: #ffffff; border-radius: 18px; overflow: hidden; box-shadow: 0 8px 30px rgba(15, 23, 42, 0.08); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #064e3b 0%, #059669 60%, #10b981 100%); padding: 32px 28px; text-align: center; color: #ffffff; }
        .header-brand { font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; opacity: 0.85; margin-bottom: 8px; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 800; line-height: 1.3; }
        .header p { margin: 8px 0 0; font-size: 13px; opacity: 0.92; }
        .content { padding: 28px; }
        .amount-card { background: #ecfdf5; border: 2px solid #10b981; border-radius: 14px; padding: 20px; text-align: center; margin: 18px 0; }
        .amount-label { font-size: 11px; font-weight: 800; color: #065f46; text-transform: uppercase; letter-spacing: 1px; }
        .amount-value { font-size: 30px; font-weight: 900; color: #047857; font-family: 'Consolas', monospace; margin: 6px 0; }
        .detail-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; margin: 18px 0; }
        .detail-table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .detail-table td { padding: 7px 4px; border-bottom: 1px dashed #e2e8f0; vertical-align: top; }
        .detail-table tr:last-child td { border-bottom: none; }
        .td-label { color: #64748b; width: 180px; font-weight: 500; }
        .td-val { color: #0f172a; font-weight: 600; text-align: right; }
        .notice-box { background: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #d97706; border-radius: 12px; padding: 16px 18px; margin: 18px 0; font-size: 13px; color: #78350f; line-height: 1.6; }
        .btn-wrap { text-align: center; margin: 24px 0 12px; }
        .btn { display: inline-block; background: #059669; color: #ffffff !important; padding: 13px 28px; border-radius: 10px; font-weight: 800; font-size: 14px; text-decoration: none; }
        .proof-link { display: inline-block; margin-top: 8px; color: #0284c7; font-weight: 700; font-size: 13px; }
        .footer { background: #0f172a; padding: 20px 24px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.6; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <div class="header-brand">CÔNG TY CỔ PHẦN LOGISTICS HÀNG KHÔNG (ALS) — HỆ THỐNG NEXLOG</div>
          <h1>THÔNG BÁO ĐÃ CHUYỂN KHOẢN BỒI THƯỜNG</h1>
          <p>Hồ sơ ${escapeHtml(claimCode || '')} · Đơn hàng #${escapeHtml(orderCode || '')}</p>
        </div>
        <div class="content">
          <p style="font-size:15px;font-weight:700;margin-bottom:8px;">Kính gửi ${escapeHtml(customerName || 'Quý khách hàng')}${contactPerson ? ` (${escapeHtml(contactPerson)})` : ''},</p>
          <p style="font-size:14px;line-height:1.65;color:#475569;">
            Công ty Cổ phần Logistics Hàng không (ALS) đã hoàn tất thanh toán khoản bồi thường cho yêu cầu <b>${escapeHtml(claimCode || '')}</b> của đơn hàng <b>#${escapeHtml(orderCode || '')}</b>.
          </p>

          <div class="amount-card">
            <div class="amount-label">Số tiền đã chi trả</div>
            <div class="amount-value">${formattedAmount} VNĐ</div>
            <div style="font-size:12px;color:#065f46;">Ngày chuyển khoản: <b>${formattedDate}</b></div>
          </div>

          <div class="detail-box">
            <table class="detail-table">
              <tr><td class="td-label">Mã yêu cầu bồi thường:</td><td class="td-val">${escapeHtml(claimCode || 'Chưa cập nhật')}</td></tr>
              <tr><td class="td-label">Đơn hàng:</td><td class="td-val">#${escapeHtml(orderCode || 'Chưa cập nhật')}</td></tr>
              <tr><td class="td-label">Mã giao dịch (UNC):</td><td class="td-val">${escapeHtml(transactionCode || 'Chưa cập nhật')}</td></tr>
              <tr><td class="td-label">Ngày thanh toán:</td><td class="td-val">${formattedDate}</td></tr>
              ${paymentNote ? `<tr><td class="td-label">Ghi chú thanh toán:</td><td class="td-val">${escapeHtml(paymentNote)}</td></tr>` : ''}
            </table>
            ${paymentProofUrl ? `<div style="text-align:right;"><a href="${escapeHtml(paymentProofUrl)}" target="_blank" class="proof-link">Xem chứng từ / biên lai chuyển khoản &rarr;</a></div>` : ''}
          </div>

          <div class="notice-box">
            <b>Xác nhận đã nhận tiền bồi thường:</b><br/>
            Quý khách vui lòng truy cập trang tra cứu đơn hàng bên dưới và bấm nút <b>"Xác nhận đã nhận tiền bồi thường"</b> sau khi kiểm tra tài khoản.<br/>
            Lưu ý: Nếu không có phản hồi sau <b>07 ngày</b> kể từ ngày thanh toán, hệ thống sẽ tự động đóng hồ sơ với trạng thái đã bồi thường. Mọi thắc mắc vui lòng liên hệ Hotline <b>${escapeHtml(contactHotline || '1900 1234')}</b>.
          </div>

          ${trackingUrl ? `
          <div class="btn-wrap">
            <a href="${escapeHtml(trackingUrl)}" class="btn" target="_blank">Xác Nhận Đã Nhận Tiền Bồi Thường</a>
          </div>
          ` : ''}
        </div>
        <div class="footer">
          <div><b>CÔNG TY CỔ PHẦN LOGISTICS HÀNG KHÔNG (ALS) — HỆ THỐNG ĐIỀU VẬN NEXLOG</b></div>
          <div>Cảng Hàng không Quốc tế Nội Bài, Sóc Sơn, Hà Nội</div>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const fromAddress = getFromAddress('ALS NEXLOG - Bộ phận Bồi thường');
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail || 'khachhang@example.com',
      subject: `[ALS - NEXLOG] Đã chuyển khoản bồi thường ${claimCode || ''} (Đơn #${orderCode || ''})`,
      html: htmlContent
    });
    const previewUrl = nodemailer.getTestMessageUrl ? nodemailer.getTestMessageUrl(info) : null;
    console.log('[EmailService] Claim payment recorded email sent:', info.messageId, previewUrl || '');
    return { success: true, messageId: info.messageId, previewUrl: previewUrl || null };
  } catch (error) {
    console.error('[EmailService] Error sending claim payment recorded email:', error);
    return { success: false, error: error.message };
  }
};


/**
 * Gửi email thông báo sự cố ảnh hưởng hàng hóa & yêu cầu bồi thường vừa tạo tới Khách hàng (TC_IC_04-03 / BUG-SYS-26)
 */
const sendIncidentCargoAffectedEmail = async ({
  customerEmail,
  customerName,
  contactPerson,
  orderCode,
  tripCode,
  incidentCode,
  claimCode,
  claimType,
  reason,
  contactHotline = '1900 1234',
  trackingUrl
}) => {
  const mailTransporter = await getTransporter();
  const claimTypeLabelMap = {
    Damage: 'Hư hỏng hàng hóa',
    Shortage: 'Thiếu hụt số lượng',
    Loss: 'Thất lạc / Mất hàng'
  };
  const claimTypeDisplay = claimTypeLabelMap[claimType] || claimType || 'Hư hỏng hàng hóa';
  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 20px 10px; color: #1e293b; }
        .container { max-width: 650px; margin: 0 auto; background: #ffffff; border-radius: 18px; overflow: hidden; box-shadow: 0 8px 30px rgba(15, 23, 42, 0.08); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #7c2d12 0%, #c2410c 55%, #ea580c 100%); padding: 32px 28px; text-align: center; color: #ffffff; }
        .header-brand { font-size: 11px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; opacity: 0.85; margin-bottom: 8px; }
        .header h1 { margin: 0; font-size: 21px; font-weight: 800; line-height: 1.3; }
        .header p { margin: 8px 0 0; font-size: 13px; opacity: 0.92; }
        .content { padding: 28px; }
        .detail-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; margin: 18px 0; }
        .detail-table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .detail-table td { padding: 7px 4px; border-bottom: 1px dashed #e2e8f0; vertical-align: top; }
        .detail-table tr:last-child td { border-bottom: none; }
        .td-label { color: #64748b; width: 170px; font-weight: 500; }
        .td-val { color: #0f172a; font-weight: 600; text-align: right; }
        .notice-box { background: #fff7ed; border: 1px solid #fed7aa; border-left: 4px solid #ea580c; border-radius: 12px; padding: 16px 18px; margin: 18px 0; font-size: 13px; color: #7c2d12; line-height: 1.6; }
        .btn-wrap { text-align: center; margin: 24px 0 12px; }
        .btn { display: inline-block; background: #ea580c; color: #ffffff !important; padding: 12px 26px; border-radius: 10px; font-weight: 800; font-size: 14px; text-decoration: none; }
        .footer { background: #0f172a; padding: 20px 24px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.6; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <div class="header-brand">CÔNG TY CỔ PHẦN LOGISTICS HÀNG KHÔNG (ALS) — HỆ THỐNG NEXLOG</div>
          <h1>Thông Báo Sự Cố Ảnh Hưởng Hàng Hóa</h1>
          <p>Hồ sơ ${escapeHtml(claimCode || '')}${incidentCode ? ` · Sự cố ${escapeHtml(incidentCode)}` : ''} · Đơn #${escapeHtml(orderCode || '')}</p>
        </div>
        <div class="content">
          <p style="font-size:15px;font-weight:700;margin-bottom:8px;">Kính gửi ${escapeHtml(customerName || 'Quý khách hàng')}${contactPerson ? ` (${escapeHtml(contactPerson)})` : ''},</p>
          <p style="font-size:14px;line-height:1.65;color:#475569;">
            Công ty Cổ phần Logistics Hàng không (ALS) xin thông báo về sự cố phát sinh trong quá trình vận chuyển đơn hàng <b>#${escapeHtml(orderCode || '')}</b> có ảnh hưởng tới hàng hóa của Quý khách. Bộ phận Điều phối đã lập hồ sơ yêu cầu bồi thường để Quản lý thẩm định và xử lý kịp thời.
          </p>
          <div class="detail-box">
            <table class="detail-table">
              <tr><td class="td-label">Mã hồ sơ bồi thường:</td><td class="td-val">${escapeHtml(claimCode || 'Chưa cập nhật')}</td></tr>
              ${incidentCode ? `<tr><td class="td-label">Mã sự cố:</td><td class="td-val">${escapeHtml(incidentCode)}</td></tr>` : ''}
              ${tripCode ? `<tr><td class="td-label">Chuyến xe:</td><td class="td-val">${escapeHtml(tripCode)}</td></tr>` : ''}
              <tr><td class="td-label">Đơn hàng:</td><td class="td-val">#${escapeHtml(orderCode || 'Chưa cập nhật')}</td></tr>
              <tr><td class="td-label">Loại thiệt hại:</td><td class="td-val">${escapeHtml(claimTypeDisplay)}</td></tr>
              <tr><td class="td-label">Mô tả sự cố / Thiệt hại:</td><td class="td-val">${escapeHtml(reason || '')}</td></tr>
            </table>
          </div>
          <div class="notice-box">
            Hồ sơ bồi thường của Quý khách đang được Bộ phận Quản lý của ALS xem xét và thẩm định theo hợp đồng. Quý khách có thể theo dõi tiến độ trực tiếp qua đường dẫn bên dưới hoặc liên hệ Hotline <b>${escapeHtml(contactHotline || '1900 1234')}</b>.
          </div>
          ${trackingUrl ? `
          <div class="btn-wrap">
            <a href="${escapeHtml(trackingUrl)}" class="btn" target="_blank">Theo Dõi Tiến Độ Hồ Sơ</a>
          </div>
          ` : ''}
        </div>
        <div class="footer">
          <div><b>CÔNG TY CỔ PHẦN LOGISTICS HÀNG KHÔNG (ALS) — HỆ THỐNG ĐIỀU VẬN NEXLOG</b></div>
          <div>Cảng Hàng không Quốc tế Nội Bài, Sóc Sơn, Hà Nội · © 2026 NEXLOG Logistics.</div>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const fromAddress = getFromAddress('ALS NEXLOG - Bộ phận Bồi thường');
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail,
      subject: `[ALS - NEXLOG] Thông báo sự cố ảnh hưởng hàng hóa ${claimCode || ''} (Đơn #${orderCode || ''})`,
      html: htmlContent
    });
    const previewUrl = nodemailer.getTestMessageUrl ? nodemailer.getTestMessageUrl(info) : null;
    console.log('[EmailService] Incident cargo-affected email sent:', info.messageId, previewUrl || '');
    return { success: true, messageId: info.messageId, previewUrl: previewUrl || null };
  } catch (error) {
    console.error('[EmailService] Error sending incident cargo-affected email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Gửi link trang theo dõi đơn /t/{token} (có ô khiếu nại) khi khách yêu cầu từ Tra cứu nhanh trên Trang chủ.
 * Chỉ gửi tới email đã lưu trong đơn.
 */
const sendTrackingLinkEmail = async ({
  customerEmail,
  customerName,
  contactPerson,
  orderCode,
  orderStatusLabel = 'Đã giao hàng',
  deliveredAt,
  trackingUrl,
  claimWindowDeadline,
  timeline = [],
  hotline = '1900 3133'
}) => {
  const mailTransporter = await getTransporter();
  const pad = (n) => String(n).padStart(2, '0');
  // dd/MM/yyyy HH:mm theo giờ Việt Nam
  const formatVnDateTime = (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const vn = new Date(d.getTime() + 7 * 3600000);
    return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()} ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
  };
  // dd/MM/yyyy theo giờ Việt Nam (SRS V.3)
  const formatVnDate = (value) => {
    if (!value) return null;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    const vn = new Date(d.getTime() + 7 * 3600000);
    return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()}`;
  };
  const deadlineText = formatVnDate(claimWindowDeadline);
  const deliveredText = formatVnDate(deliveredAt);
  const remainingDays = claimWindowDeadline
    ? Math.max(0, Math.ceil((new Date(claimWindowDeadline).getTime() - Date.now()) / 86400000))
    : null;

  const name = String(customerName || 'Quý khách hàng').trim();
  const contact = String(contactPerson || '').trim();
  const greetingName = contact && contact.toLowerCase() !== name.toLowerCase() ? `${name} (${contact})` : name;
  const safeUrl = trackingUrl ? escapeHtml(trackingUrl) : '';
  const safeHotline = escapeHtml(hotline);
  const hotlineDigits = String(hotline).replace(/[^0-9]/g, '');

  const summaryRow = (label, value, { valueStyle = '', isLast = false } = {}) => {
    const border = isLast ? '' : 'border-bottom:1px solid #e2e8f0;';
    return `
    <tr>
      <td style="padding:10px 0;${border}font-size:13px;color:#64748b;">${label}</td>
      <td style="padding:10px 0;${border}font-size:13px;color:#0f172a;font-weight:700;text-align:right;${valueStyle}">${value}</td>
    </tr>`;
  };

  const step = (num, title, desc) => `
    <tr>
      <td width="40" valign="top" style="padding:0 0 14px;">
        <div style="width:28px;height:28px;line-height:28px;border-radius:14px;background:#fef3c7;color:#92400e;font-weight:800;font-size:13px;text-align:center;">${num}</div>
      </td>
      <td valign="top" style="padding:3px 0 14px;">
        <div style="font-size:14px;font-weight:700;color:#0f172a;">${title}</div>
        <div style="font-size:13px;color:#64748b;line-height:1.5;">${desc}</div>
      </td>
    </tr>`;

  // Mốc hành trình: vòng tròn ✓ xanh cho mốc đã qua, mốc cuối cùng đã đạt tô đậm; mốc "Không nhận được" màu đỏ.
  // Dùng bảng + ký tự thường để hiển thị ổn trên Gmail/Outlook (không SVG, không font biểu tượng).
  const timelineSteps = Array.isArray(timeline) ? timeline.filter((s) => s && s.label) : [];
  const lastDoneIdx = timelineSteps.reduce((acc, s, i) => (s.done ? i : acc), -1);
  const timelineRow = (s, idx) => {
    const isLast = idx === timelineSteps.length - 1;
    const isCurrent = idx === lastDoneIdx;
    const danger = s.label === 'Không nhận được' && s.done;
    const circle = !s.done
      ? 'background:#ffffff;border:2px solid #cbd5e1;color:#cbd5e1;'
      : danger
        ? 'background:#dc2626;border:2px solid #dc2626;color:#ffffff;'
        : isCurrent
          ? 'background:#059669;border:2px solid #059669;color:#ffffff;'
          : 'background:#ecfdf5;border:2px solid #10b981;color:#059669;';
    const line = idx < lastDoneIdx ? '#10b981' : '#e2e8f0';
    const timeText = s.done ? formatVnDateTime(s.time) : 'Chưa tới';
    return `
    <tr>
      <td width="34" valign="top" align="center" style="padding:0;">
        <div style="width:24px;height:24px;line-height:24px;border-radius:12px;${circle}font-size:13px;font-weight:800;text-align:center;">${danger ? '!' : s.done ? '&#10003;' : idx + 1}</div>
        ${isLast ? '' : `<div style="width:2px;height:18px;background:${line};margin:2px auto;"></div>`}
      </td>
      <td valign="top" style="padding:3px 0 0 8px;font-size:14px;font-weight:${isCurrent ? '800' : '600'};color:${s.done ? (danger ? '#b91c1c' : '#0f172a') : '#94a3b8'};">${escapeHtml(s.label)}</td>
      <td valign="top" align="right" style="padding:4px 0 0;font-size:12px;color:${s.done ? '#64748b' : '#cbd5e1'};font-family:Consolas,'Courier New',monospace;white-space:nowrap;">${escapeHtml(timeText)}</td>
    </tr>`;
  };
  const timelineHtml = timelineSteps.length
    ? `
          <tr>
            <td style="padding:18px 28px 0;">
              <div style="font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#64748b;margin-bottom:12px;">Hành trình đơn hàng</div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                ${timelineSteps.map(timelineRow).join('')}
              </table>
            </td>
          </tr>`
    : '';

  const htmlContent = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Link theo dõi đơn hàng #${escapeHtml(orderCode || '')}</title>
</head>
<body style="margin:0;padding:0;background:#eef2f7;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;">Link theo dõi đơn hàng #${escapeHtml(orderCode || '')} và gửi yêu cầu bồi thường${deadlineText ? ` trước ${deadlineText}` : ''}.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">

          <!-- Brand -->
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

          <!-- Title -->
          <tr>
            <td style="padding:28px 28px 8px;">
              <div style="display:inline-block;background:#dbeafe;color:#1d4ed8;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;padding:5px 10px;border-radius:999px;">Theo dõi &amp; khiếu nại</div>
              <h1 style="margin:14px 0 6px;font-size:22px;line-height:1.35;color:#0f172a;">Link theo dõi đơn hàng của Quý khách</h1>
              <p style="margin:0;font-size:14px;line-height:1.65;color:#475569;">
                Kính gửi <b style="color:#0f172a;">${escapeHtml(greetingName)}</b>,<br>
                Theo yêu cầu từ trang Tra cứu đơn hàng, NEXLOG gửi Quý khách link theo dõi đơn hàng. Tại trang này Quý khách xem được hành trình đơn hàng và gửi yêu cầu bồi thường nếu hàng hóa bị <b>hư hỏng, thiếu hoặc mất</b>.
              </p>
            </td>
          </tr>

          <!-- Order summary -->
          <tr>
            <td style="padding:18px 28px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">
                <tr>
                  <td style="padding:6px 18px 4px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      ${summaryRow('Mã đơn hàng', `<span style="font-family:Consolas,'Courier New',monospace;font-size:15px;color:#1d4ed8;">#${escapeHtml(orderCode || '')}</span>`)}
                      ${summaryRow('Trạng thái', `<span style="display:inline-block;background:#d1fae5;color:#047857;padding:3px 10px;border-radius:999px;font-size:12px;">${escapeHtml(orderStatusLabel)}</span>`)}
                      ${deliveredText ? summaryRow('Ngày giao hàng', escapeHtml(deliveredText)) : ''}
                      ${deadlineText
                        ? summaryRow(
                            'Hạn gửi yêu cầu bồi thường',
                            `${escapeHtml(deadlineText)}${remainingDays !== null ? `<br><span style="font-size:12px;font-weight:600;color:#b45309;">còn ${remainingDays} ngày</span>` : ''}`,
                            { valueStyle: 'color:#b45309;', isLast: true }
                          )
                        : ''}
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Timeline -->
          ${timelineHtml}

          <!-- CTA -->
          ${safeUrl ? `
          <tr>
            <td align="center" style="padding:26px 28px 6px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="background:#1d4ed8;border-radius:10px;">
                    <a href="${safeUrl}" target="_blank" style="display:inline-block;padding:14px 30px;font-size:15px;font-weight:800;color:#ffffff;text-decoration:none;">Mở trang theo dõi &amp; gửi khiếu nại &rarr;</a>
                  </td>
                </tr>
              </table>
              <p style="margin:12px 0 0;font-size:12px;color:#94a3b8;line-height:1.5;">Nút không hoạt động? Sao chép link sau vào trình duyệt:<br>
                <a href="${safeUrl}" target="_blank" style="color:#1d4ed8;word-break:break-all;">${safeUrl}</a>
              </p>
            </td>
          </tr>` : ''}

          <!-- Steps -->
          <tr>
            <td style="padding:24px 28px 4px;">
              <div style="font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#64748b;margin-bottom:14px;">Cách gửi yêu cầu bồi thường</div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                ${step(1, 'Mở trang theo dõi đơn hàng', 'Bấm nút phía trên, kéo xuống mục <b>Khiếu nại &amp; Yêu cầu Bồi thường</b>, bấm <b>Gửi yêu cầu bồi thường</b>.')}
                ${step(2, 'Điền thông tin thiệt hại', 'Chọn loại khiếu nại, mô tả tình trạng hàng hóa và đính kèm tối đa <b>5 ảnh</b> minh chứng.')}
                ${step(3, 'Theo dõi kết quả', 'NEXLOG thẩm định và thông báo kết quả qua email; Quý khách xem trạng thái hồ sơ ngay trên trang theo dõi.')}
              </table>
            </td>
          </tr>

          <!-- Help -->
          <tr>
            <td style="padding:8px 28px 26px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;">
                <tr>
                  <td style="padding:14px 16px;font-size:13px;line-height:1.6;color:#78350f;">
                    <b>Lưu ý bảo mật:</b> link chỉ dành cho đơn hàng của Quý khách, vui lòng không chuyển tiếp cho người khác.
                    Nếu Quý khách không yêu cầu email này, có thể bỏ qua — không ai khác nhận được link.<br>
                    Cần hỗ trợ? Gọi Hotline <a href="tel:${hotlineDigits}" style="color:#78350f;font-weight:800;">${safeHotline}</a> (24/7).
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 28px;text-align:center;font-size:11px;line-height:1.6;color:#94a3b8;">
              <b style="color:#64748b;">Công ty Cổ phần Logistics Hàng không (ALS) — Hệ thống điều vận NEXLOG</b><br>
              Ga Hàng hóa Kéo dài ALS, Cảng HKQT Nội Bài, Sóc Sơn, Hà Nội<br>
              Email tự động, vui lòng không trả lời thư này.
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  try {
    const fromAddress = getFromAddress('ALS NEXLOG - Chăm sóc khách hàng');
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail,
      subject: `[NEXLOG] Link theo dõi đơn hàng #${orderCode || ''}${deadlineText ? ` — gửi khiếu nại trước ${deadlineText}` : ''}`,
      html: htmlContent
    });
    const previewUrl = nodemailer.getTestMessageUrl ? nodemailer.getTestMessageUrl(info) : null;
    console.log('[EmailService] Tracking link email sent:', info.messageId, previewUrl || '');
    return { success: true, messageId: info.messageId, previewUrl: previewUrl || null };
  } catch (error) {
    console.error('[EmailService] Error sending tracking link email:', error);
    return { success: false, error: error.message };
  }
};

module.exports = {
  sendIncidentCompensationApprovalEmail,
  sendIncidentCompensationRejectionEmail,
  sendClaimPaymentRecordedEmail,
  sendIncidentCargoAffectedEmail,
  sendTrackingLinkEmail
};
