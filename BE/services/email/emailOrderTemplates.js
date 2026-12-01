const { nodemailer, escapeHtml, getTransporter } = require('./emailTransporter');

const sendOrderPriceConfirmationEmail = async ({
  customerEmail,
  customerName,
  orderCode,
  orderType,
  agreedPrice,
  pickupAddress,
  deliveryAddress,
  cargoDescription,
  pickupDate,
  flightSchedule,
  confirmUrl,
  dispatcherPhone,
  dispatcherZalo
}) => {
  const mailTransporter = await getTransporter();
  const formattedPrice = (agreedPrice || 0).toLocaleString('vi-VN');
  const isExport = (orderType || '').toUpperCase().includes('EXPORT') || (orderType || '').toUpperCase().includes('XUẤT');
  const typeText = isExport ? 'ĐƠN HÀNG XUẤT KHẨU' : 'ĐƠN HÀNG NHẬP KHẨU';
  const typeBadgeColor = '#1e293b';

  const cleanPhone = (dispatcherPhone || '0988 123 456').toString().trim();
  const rawDigitsPhone = cleanPhone.replace(/[^0-9]/g, '');
  const zaloUrl = dispatcherZalo || (rawDigitsPhone ? `https://zalo.me/${rawDigitsPhone}` : 'https://zalo.me/0988123456');

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 0; color: #1e293b; }
        .container { max-width: 620px; margin: 20px auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
        .header { background: #1e293b; padding: 28px 24px; text-align: center; color: #ffffff; }
        .header h1 { margin: 0; font-size: 24px; font-weight: 700; letter-spacing: 0.5px; }
        .header p { margin: 8px 0 0; font-size: 14px; opacity: 0.9; }
        .content { padding: 32px 28px; }
        .greeting { font-size: 16px; font-weight: 600; color: #0f172a; margin-bottom: 16px; }
        .type-badge { display: inline-block; padding: 6px 14px; background: #e0e7ff; color: #3730a3; border-radius: 20px; font-size: 12px; font-weight: bold; margin-bottom: 12px; }
        .info-card { background-color: #f1f5f9; border-radius: 12px; padding: 20px; margin: 20px 0; border: 1px solid #cbd5e1; }
        .info-row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px dashed #e2e8f0; font-size: 14px; }
        .info-row:last-child { border-bottom: none; }
        .info-label { color: #64748b; font-weight: 500; }
        .info-value { color: #0f172a; font-weight: 600; text-align: right; }
        .warning-box { background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 14px; margin: 16px 0; font-size: 13px; color: #92400e; line-height: 1.5; }
        .price-box { background: #eef2ff; border: 2px dashed #6366f1; border-radius: 12px; padding: 18px; text-align: center; margin: 24px 0; }
        .price-label { font-size: 13px; color: #4338ca; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; }
        .price-val { font-size: 28px; color: #4f46e5; font-weight: 800; margin-top: 4px; font-family: monospace; }
        .btn-container { text-align: center; margin: 32px 0 16px; }
        .btn { display: inline-block; background: #4f46e5; color: #ffffff !important; padding: 14px 36px; border-radius: 10px; font-weight: 700; font-size: 15px; text-decoration: none; box-shadow: 0 4px 12px rgba(79, 70, 229, 0.35); }
        .footer { background: #f8fafc; padding: 20px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>NEXLOG LOGISTICS</h1>
          <p>Xác nhận Yêu cầu Đơn hàng &amp; Báo giá Cước vận chuyển</p>
        </div>
        <div class="content">
          <div class="greeting">Kính gửi Quý khách: ${customerName || 'Quý khách hàng'},</div>
          <div style="text-align: center;">
            <span class="type-badge">${typeText}</span>
          </div>
          <p style="font-size: 14px; line-height: 1.6; color: #475569;">
            Bộ phận Điều phối NEXLOG xin chân thành cảm ơn Quý khách đã tin tưởng và gửi yêu cầu vận chuyển từ Hệ thống. 
            Dưới đây là thông tin chi tiết đơn hàng, lịch trình đề xuất và mức giá cước thỏa thuận đã được thẩm định:
          </p>

          <div class="info-card">
            <div class="info-row">
              <span class="info-label">Mã vận đơn:</span>
              <span class="info-value" style="color: #4f46e5; font-family: monospace;">${orderCode}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Phân loại đơn:</span>
              <span class="info-value" style="color: #0f172a;">${isExport ? 'Hàng Xuất khẩu' : 'Hàng Nhập khẩu'}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Hàng hóa &amp; Quy cách:</span>
              <span class="info-value">${cargoDescription || 'Hàng bách hóa / Linh kiện'}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Điểm lấy hàng:</span>
              <span class="info-value">${pickupAddress}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Điểm giao hàng:</span>
              <span class="info-value">${deliveryAddress}</span>
            </div>
            ${pickupDate ? `
            <div class="info-row">
              <span class="info-label">${isExport ? 'Lịch xe đến lấy hàng đề xuất:' : 'Ngày giờ dự kiến dỡ hàng khỏi máy bay:'}</span>
              <span class="info-value" style="color: #b45309; font-weight: 700;">${pickupDate}</span>
            </div>
            ` : ''}
            ${flightSchedule ? `
            <div class="info-row">
              <span class="info-label">${isExport ? 'Lịch bay xuất khẩu (ETD):' : 'Lịch hạ cánh:'}</span>
              <span class="info-value" style="color: #0369a1; font-weight: 600;">${flightSchedule}</span>
            </div>
            ` : ''}
          </div>

          ${isExport ? `
          <div class="warning-box">
            <b>QUY ĐỊNH VẬN CHUYỂN HÀNG XUẤT KHẨU:</b><br/>
            - Thời gian đến lấy hàng trên đã được Bộ phận Điều phối tính toán dựa trên khoảng cách di chuyển và thời hạn tiếp nhận hàng tại kho ALS / kiểm tra an ninh sân bay.<br/>
            - Quý khách vui lòng kiểm tra và thống nhất ngày lấy hàng. <b>Trường hợp Quý khách quyết định chọn ngày lấy hàng trễ hơn khuyến nghị dẫn đến chậm lịch bay, chi phí đổi chuyến bay khác hoặc chi phí lưu kho phát sinh sẽ do Quý khách tự chịu trách nhiệm.</b>
          </div>
          ` : ''}

          <div class="price-box">
            <div class="price-label">Giá cước trọn gói thỏa thuận</div>
            <div class="price-val">${formattedPrice} VNĐ</div>
          </div>

          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin: 16px 0; text-align: center;">
            <div style="font-size: 13px; font-weight: bold; color: #0f172a; margin-bottom: 6px;">
              Trao đổi điều chỉnh báo giá hoặc lịch trình
            </div>
            <p style="font-size: 12px; color: #475569; margin: 0 0 10px;">
              Quý khách có thể liên hệ trực tiếp với Điều phối viên phụ trách đơn hàng qua Đường dây nóng hoặc Zalo:
            </p>
            <div style="display: flex; justify-content: center; gap: 10px; flex-wrap: wrap;">
              <a href="tel:${rawDigitsPhone || '0988123456'}" style="display: inline-block; background: #1e293b; color: #ffffff !important; padding: 8px 18px; border-radius: 6px; font-weight: bold; font-size: 12px; text-decoration: none;">
                Đường dây nóng Điều phối: ${cleanPhone}
              </a>
              <a href="${zaloUrl}" target="_blank" style="display: inline-block; background: #0369a1; color: #ffffff !important; padding: 8px 18px; border-radius: 6px; font-weight: bold; font-size: 12px; text-decoration: none;">
                Liên hệ Zalo Điều phối
              </a>
            </div>
          </div>

          <p style="font-size: 14px; line-height: 1.6; color: #475569; text-align: center;">
            Quý khách đồng ý với thông tin trên vui lòng nhấn vào nút bên dưới để chốt đơn và chuyển sang nộp chứng từ:
          </p>

          <div class="btn-container">
            <a href="${confirmUrl}" class="btn" target="_blank">Xem Chi Tiết &amp; Chốt Đơn Hàng</a>
          </div>
          
          <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-top: 20px;">
            Đường dẫn xác nhận trực tiếp: <br/>
            <a href="${confirmUrl}" style="color: #6366f1; word-break: break-all;">${confirmUrl}</a>
          </p>
        </div>
        <div class="footer">
          <p>Đường dây nóng Điều phối: 1900 6868 | Thư điện tử: dispatch@nexlog.vn</p>
          <p>Bản quyền thuộc về Công ty TNHH Vận tải &amp; Logistics Hàng không ALS — Hệ thống Điều vận NEXLOG.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const fromAddress = process.env.SMTP_FROM || `NEXLOG Logistics <${process.env.SMTP_USER || 'no-reply@nexlog.vn'}>`;
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail || 'khachhang@example.com',
      subject: `[NEXLOG] Xác nhận ${isExport ? 'Đơn hàng Xuất Khẩu' : 'Đơn hàng Nhập Khẩu'} & Báo giá cước #${orderCode}`,
      html: htmlContent
    });
    console.log('[EmailService] Order confirmation email sent:', info.messageId);
    const previewUrl = nodemailer.getTestMessageUrl ? nodemailer.getTestMessageUrl(info) : null;
    if (previewUrl) {
      console.log('[EmailService] Ethereal Preview URL:', previewUrl);
    }
    return { success: true, messageId: info.messageId, previewUrl: previewUrl || null };
  } catch (error) {
    console.error('[EmailService] Error sending confirmation email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Gửi email thông báo từ chối chứng từ & yêu cầu khách hàng tải lại chứng từ
 */
const sendDocumentRejectionEmail = async ({
  customerEmail,
  customerName,
  orderCode,
  rejectedDocName,
  rejectReason,
  reuploadUrl
}) => {
  const mailTransporter = await getTransporter();

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 0; color: #1e293b; }
        .container { max-width: 620px; margin: 20px auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #dc2626 0%, #ea580c 100%); padding: 28px 24px; text-align: center; color: #ffffff; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 700; }
        .content { padding: 28px; }
        .reject-box { background: #fef2f2; border: 1px solid #fecaca; border-radius: 12px; padding: 16px; margin: 18px 0; color: #991b1b; }
        .btn-container { text-align: center; margin: 28px 0 12px; }
        .btn { display: inline-block; background: #dc2626; color: #ffffff !important; padding: 14px 32px; border-radius: 10px; font-weight: 700; font-size: 14px; text-decoration: none; }
        .footer { background: #f8fafc; padding: 18px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>YÊU CẦU CẬP NHẬT LẠI CHỨNG TỪ</h1>
          <p>Đơn hàng vận chuyển #${orderCode}</p>
        </div>
        <div class="content">
          <p style="font-size: 14px; line-height: 1.6;">
            Kính gửi Quý khách <b>${customerName || 'Quý khách'}</b>,<br/>
            Trong quá trình kiểm duyệt hồ sơ pháp lý cho đơn hàng <b>#${orderCode}</b>, Bộ phận Điều phối NEXLOG phát hiện chứng từ sau cần được cung cấp lại:
          </p>

          <div class="reject-box">
            <div style="font-size: 14px; font-weight: 700; margin-bottom: 6px;">
              Chứng từ bị từ chối: ${rejectedDocName}
            </div>
            <div style="font-size: 13px;">
              <b>Lý do yêu cầu tải lại:</b> ${rejectReason || 'Tệp đính kèm chưa hợp lệ hoặc bị mờ, vui lòng tải lại tệp đúng quy định.'}
            </div>
          </div>

          <p style="font-size: 14px; line-height: 1.6; color: #475569;">
            Quý khách vui lòng nhấn vào đường liên kết bên dưới để tải lại tệp mới cho mục <b>${rejectedDocName}</b>. Sau khi nhận được tệp bổ sung hợp lệ, Điều phối viên sẽ phê duyệt hồ sơ và tiến hành sắp xếp phương tiện vận chuyển:
          </p>

          <div class="btn-container">
            <a href="${reuploadUrl}" class="btn" target="_blank">Tải Lại Chứng Từ Ngay</a>
          </div>

          <p style="font-size: 12px; color: #94a3b8; text-align: center; margin-top: 16px;">
            Đường dẫn cập nhật chứng từ trực tiếp:<br/>
            <a href="${reuploadUrl}" style="color: #dc2626; word-break: break-all;">${reuploadUrl}</a>
          </p>
        </div>
        <div class="footer">
          <p>NEXLOG Logistics - Hotline Điều phối: 1900 6868</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const fromAddress = process.env.SMTP_FROM || `NEXLOG Logistics <${process.env.SMTP_USER || 'no-reply@nexlog.vn'}>`;
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail || 'khachhang@example.com',
      subject: `[NEXLOG] Yêu cầu tải lại chứng từ "${rejectedDocName}" - Đơn hàng #${orderCode}`,
      html: htmlContent
    });
    console.log('[EmailService] Document rejection email sent:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('[EmailService] Error sending document rejection email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Gửi email kèm hợp đồng điện tử & Link ký chữ ký số sau khi Điều phối viên duyệt chứng từ
 */
const sendContractSigningEmail = async ({
  customerEmail,
  customerName,
  orderCode,
  agreedPrice,
  contractSignUrl
}) => {
  const mailTransporter = await getTransporter();
  const formattedPrice = (agreedPrice || 0).toLocaleString('vi-VN');

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 0; color: #1e293b; }
        .container { max-width: 620px; margin: 20px auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #059669 0%, #10b981 100%); padding: 32px 24px; text-align: center; color: #ffffff; }
        .header h1 { margin: 0; font-size: 24px; font-weight: 700; }
        .content { padding: 32px 28px; }
        .badge-success { display: inline-block; background: #ecfdf5; color: #059669; border: 1px solid #a7f3d0; border-radius: 999px; padding: 6px 16px; font-size: 13px; font-weight: 700; margin-bottom: 16px; }
        .btn-container { text-align: center; margin: 32px 0 16px; }
        .btn { display: inline-block; background: #059669; color: #ffffff !important; padding: 14px 36px; border-radius: 10px; font-weight: 700; font-size: 15px; text-decoration: none; box-shadow: 0 4px 12px rgba(5, 150, 105, 0.35); }
        .footer { background: #f8fafc; padding: 20px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>HỢP ĐỒNG VẬN TẢI ĐIỆN TỬ</h1>
          <p>Hồ sơ chứng từ đã được phê duyệt hợp lệ</p>
        </div>
        <div class="content">
          <div style="text-align: center;">
            <span class="badge-success">HỒ SƠ CHỨNG TỪ ĐÃ ĐƯỢC PHÊ DUYỆT</span>
          </div>
          <p style="font-size: 14px; line-height: 1.6; color: #475569;">
            Kính gửi Quý khách <b>${customerName || 'Quý khách'}</b>,<br/>
            Hồ sơ chứng từ xuất nhập khẩu cho đơn hàng <b>${orderCode}</b> (Giá trị: <b>${formattedPrice} VNĐ</b>) đã được Bộ phận Điều phối NEXLOG thẩm định đạt chuẩn pháp lý.
          </p>
          <p style="font-size: 14px; line-height: 1.6; color: #475569;">
            Chúng tôi đã khởi tạo bản Hợp đồng vận chuyển điện tử. Quý khách vui lòng kiểm tra và ký số trực tuyến trên giao diện ký điện tử chính thức:
          </p>

          <div class="btn-container">
            <a href="${contractSignUrl}" class="btn" target="_blank">Ký Chữ Ký Số Hợp Đồng</a>
          </div>

          <p style="font-size: 12px; color: #64748b; line-height: 1.6; background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px dashed #cbd5e1;">
            Lưu ý: Sau khi Quý khách hoàn tất ký số, hệ thống sẽ tự động lưu hợp đồng vào hồ sơ đơn hàng và tiến hành sắp xếp phương tiện vận chuyển theo lịch trình đã thống nhất.
          </p>
        </div>
        <div class="footer">
          <p>NEXLOG Logistics - Dịch vụ Vận tải Hàng không &amp; Đường bộ tiêu chuẩn Quốc tế</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const fromAddress = process.env.SMTP_FROM || `NEXLOG Logistics <${process.env.SMTP_USER || 'contracts@nexlog.vn'}>`;
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail || 'khachhang@example.com',
      subject: `[NEXLOG] Hợp đồng vận chuyển điện tử & Chữ ký số #${orderCode}`,
      html: htmlContent
    });
    console.log('[EmailService] Contract signing email sent:', info.messageId);
    const previewUrl = nodemailer.getTestMessageUrl ? nodemailer.getTestMessageUrl(info) : null;
    if (previewUrl) {
      console.log('[EmailService] Ethereal Preview URL:', previewUrl);
    }
    return {
      success: true,
      messageId: info.messageId,
      previewUrl: previewUrl || null
    };
  } catch (error) {
    console.error('[EmailService] Error sending contract signing email:', error);
    return { success: false, error: error.message };
  }
};

const sendPasswordResetEmail = async ({
  email,
  customerName,
  resetUrl,
  ttlMinutes = 30
}) => {
  const mailTransporter = await getTransporter();
  const fromAddress = process.env.SMTP_FROM || `NEXLOG Logistics <${process.env.SMTP_USER || 'no-reply@nexlog.vn'}>`;

  const info = await mailTransporter.sendMail({
    from: fromAddress,
    to: email,
    subject: '[NEXLOG] Yêu cầu đặt lại mật khẩu',
    text: `Xin chào ${customerName || 'bạn'},\n\nĐể đặt lại mật khẩu NEXLOG, hãy mở liên kết sau (có hiệu lực trong ${ttlMinutes} phút):\n${resetUrl}\n\nNếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 24px auto; color: #1e293b;">
        <h2>Đặt lại mật khẩu NEXLOG</h2>
        <p>Xin chào,</p>
        <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Liên kết có hiệu lực trong ${ttlMinutes} phút.</p>
        <p><a href="${resetUrl}" style="display: inline-block; padding: 12px 20px; background: #4f46e5; color: #fff; text-decoration: none; border-radius: 8px;">Đặt lại mật khẩu</a></p>
        <p>Nếu nút không hoạt động, hãy sao chép liên kết sau vào trình duyệt:<br><a href="${resetUrl}">${resetUrl}</a></p>
        <p>Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.</p>
      </div>
    `
  });

  if (info.messageId && info.messageId.startsWith('mock-')) {
    throw new Error('Password reset email was not delivered because SMTP is not configured');
  }

  return { success: true, messageId: info.messageId };
};

/**
 * Gửi email kèm Hợp đồng vận chuyển mẫu (bản PDF in & ký) cho Khách hàng
 */
const sendContractToCustomerEmail = async ({
  customerEmail,
  customerName,
  orderCode,
  agreedPrice,
  truckModel,
  pickupAddress,
  deliveryAddress,
  customTerms = [],
  contractData = {},
  trackingUrl,
  pdfAttachment = null
}) => {
  const mailTransporter = await getTransporter();
  const formattedPrice = (contractData?.price_amount || agreedPrice || 0).toLocaleString('vi-VN');

  const termsHtml = Array.isArray(customTerms) && customTerms.length > 0
    ? customTerms.map((t, idx) => `<li><b>Điều khoản ${idx + 1}:</b> ${t}</li>`).join('')
    : '<li>Tuân thủ các điều khoản chuẩn trong Hợp đồng khung vận tải hàng không ALS và Nghị định 158/2024/NĐ-CP.</li>';

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 0; color: #1e293b; }
        .container { max-width: 650px; margin: 20px auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #059669 0%, #047857 100%); padding: 32px 24px; text-align: center; color: #ffffff; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: 0.5px; }
        .content { padding: 30px 28px; }
        .order-box { background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 18px; margin: 20px 0; }
        .instructions { background: #fffbeb; border: 1px solid #fef3c7; border-radius: 12px; padding: 18px; margin: 20px 0; }
        .step-num { display: inline-block; width: 22px; height: 22px; line-height: 22px; border-radius: 50%; background: #d97706; color: white; text-align: center; font-size: 12px; font-weight: bold; margin-right: 6px; }
        .step-num-green { display: inline-block; width: 22px; height: 22px; line-height: 22px; border-radius: 50%; background: #059669; color: white; text-align: center; font-size: 12px; font-weight: bold; margin-right: 6px; }
        .footer { background: #f8fafc; padding: 20px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
        .btn { display: inline-block; background: #059669; color: #ffffff !important; padding: 12px 28px; border-radius: 8px; font-weight: bold; text-decoration: none; margin: 10px 0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>HỢP ĐỒNG VẬN TẢI HÀNG HÓA ĐƯỜNG BỘ</h1>
          <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.9;">Công ty TNHH Vận tải &amp; Logistics Hàng không ALS (NEXLOG)</p>
        </div>
        <div class="content">
          <p style="font-size: 14px; line-height: 1.6;">
            Kính gửi Quý khách hàng <b>${contractData?.customer_name || customerName || 'Quý khách'}</b>,<br/>
            Bộ phận Điều phối ALS gửi tới Quý khách dự thảo Hợp đồng vận chuyển hàng hóa đường bộ cho Đơn hàng <b>#${orderCode}</b> với đầy đủ các điều khoản kỹ thuật, hành trình và cước phí thỏa thuận:
          </p>

          <div class="order-box">
            <div style="font-size: 14px; font-weight: bold; color: #065f46; margin-bottom: 8px;">THÔNG TIN HỢP ĐỒNG ĐÃ XÁC LẬP:</div>
            <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
              <tr><td style="padding: 4px 0; color: #64748b; width: 140px;">Mã đơn / Hợp đồng:</td><td style="font-weight: bold; font-family: monospace;">#${orderCode}</td></tr>
              <tr><td style="padding: 4px 0; color: #64748b;">Hàng hóa:</td><td>${contractData?.cargo_name || 'Hàng hóa thông thường'} (${contractData?.weight || 0} kg)</td></tr>
              <tr><td style="padding: 4px 0; color: #64748b;">Phương tiện vận chuyển:</td><td style="font-weight: bold; color: #047857;">${contractData?.truck_model || truckModel || 'Xe tải chuyên dụng ALS'}</td></tr>
              <tr><td style="padding: 4px 0; color: #64748b;">Tổng giá trị hợp đồng:</td><td style="font-weight: bold; color: #b91c1c;">${formattedPrice} VNĐ</td></tr>
              <tr><td style="padding: 4px 0; color: #64748b;">Điểm đầu (Lấy hàng):</td><td>${contractData?.pickup_address || pickupAddress || 'Kho khách hàng'}</td></tr>
              <tr><td style="padding: 4px 0; color: #64748b;">Điểm cuối (Trả hàng):</td><td>${contractData?.delivery_address || deliveryAddress || 'Nhà ga Hàng hóa ALS Nội Bài'}</td></tr>
              <tr><td style="padding: 4px 0; color: #64748b;">Thời hạn thanh toán:</td><td>${contractData?.payment_term || 'Trong vòng 07 ngày làm việc kể từ ngày giao hàng'}</td></tr>
            </table>

            <div style="margin-top: 10px; padding-top: 10px; border-top: 1px dashed #bbf7d0; font-size: 12px; color: #047857;">
              <b>Điều khoản bổ sung thỏa thuận riêng:</b>
              <ul style="margin: 4px 0 0; padding-left: 18px;">
                ${termsHtml}
              </ul>
            </div>
          </div>

          <div class="instructions">
            <div style="font-weight: bold; color: #92400e; font-size: 13px; margin-bottom: 8px;">
              HƯỚNG DẪN HOÀN THIỆN &amp; XÁC NHẬN HỢP ĐỒNG:
            </div>
            <div style="font-size: 13px; line-height: 1.6; color: #78350f;">
              <p style="margin: 6px 0;">
                <span class="step-num-green">1</span> <b>Kiểm tra và ký xác nhận trực tuyến:</b> Quý khách vui lòng kiểm tra nội dung dự thảo. Nếu đồng ý, Quý khách in ra giấy, ký tên và đóng dấu tròn pháp nhân, sau đó tải bản sao PDF có dấu lên hệ thống qua đường dẫn bên dưới. <i>(Nếu Quý khách có yêu cầu chỉnh sửa điều khoản hoặc thông tin, vui lòng phản hồi qua đường dẫn hoặc liên hệ Bộ phận Điều phối để điều chỉnh trước khi ký).</i>
              </p>
              <div style="text-align: center; margin: 12px 0;">
                <a href="${trackingUrl}" class="btn" target="_blank">Xem Chi Tiết &amp; Tải Lên Hợp Đồng Đã Ký</a>
              </div>
              <p style="margin: 10px 0 0;">
                <span class="step-num">2</span> <b>Gửi bản cứng (Bắt buộc):</b> Quý khách vui lòng gửi bản cứng gốc có dấu đỏ qua bưu điện / chuyển phát nhanh về Văn phòng Điều phối ALS (Cảng HKQT Nội Bài) trong vòng 03 ngày làm việc để hoàn tất lưu trữ hồ sơ pháp lý.
              </p>
            </div>
          </div>

          <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin-top: 20px;">
            Đường dây nóng phản ánh, khiếu nại và hỗ trợ Điều phối ALS: <b>1900 3133 / 0988 123 456</b> hoặc phản hồi trực tiếp qua thư điện tử này.
          </p>
        </div>
        <div class="footer">
          <p>CÔNG TY CỔ PHẦN LOGISTICS HÀNG KHÔNG (ALS) — HỆ THỐNG ĐIỀU VẬN NEXLOG</p>
          <p>Cảng Hàng không Quốc tế Nội Bài, Sóc Sơn, Hà Nội</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const fromAddress = process.env.SMTP_FROM || `ALS NEXLOG Logistics <${process.env.SMTP_USER || 'dispatch@nexlog.vn'}>`;
    
    const mailOptions = {
      from: fromAddress,
      to: customerEmail || 'khachhang@example.com',
      subject: `[ALS - NEXLOG] Hợp đồng vận chuyển hàng hóa & Hướng dẫn ký gửi #${orderCode}`,
      html: htmlContent
    };

    if (pdfAttachment && pdfAttachment.content) {
      mailOptions.attachments = [
        {
          filename: pdfAttachment.filename || `HopDongVanTai_${orderCode}.pdf`,
          content: pdfAttachment.content,
          contentType: 'application/pdf'
        }
      ];
    }

    const info = await mailTransporter.sendMail(mailOptions);
    console.log('[EmailService] Contract email sent to customer:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('[EmailService] Error sending contract email to customer:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Gửi email thông báo PHÊ DUYỆT BỒI THƯỜNG sự cố tới Khách hàng
 */

/**
 * Gửi email xác nhận HỦY ĐƠN HÀNG tới Khách hàng (BUG-SYS-38)
 */
const sendOrderCancellationEmail = async ({
  customerEmail,
  customerName,
  orderCode,
  cancellationReason,
  cancellationFee = 0
}) => {
  if (!customerEmail) return { success: false, skipped: true };
  try {
    const mailTransporter = await getTransporter();
    const fromAddress = process.env.SMTP_FROM || `NEXLOG Logistics <${process.env.SMTP_USER || 'support@nexlog.vn'}>`;
    const feeFormatted = Number(cancellationFee || 0).toLocaleString('vi-VN');
    const htmlContent = `
      <!DOCTYPE html>
      <html lang="vi">
      <head><meta charset="utf-8"></head>
      <body style="font-family: 'Segoe UI', Arial, sans-serif; background:#f8fafc; padding:20px; color:#1e293b;">
        <div style="max-width:600px; margin:0 auto; background:#fff; border-radius:12px; padding:24px; border:1px solid #e2e8f0;">
          <h2 style="margin-top:0; color:#dc2626;">Xác nhận hủy đơn hàng #${orderCode}</h2>
          <p>Kính gửi Quý khách <b>${customerName || 'Quý khách'}</b>,</p>
          <p>Đơn hàng <b>${orderCode}</b> của Quý khách đã được hủy trên hệ thống NEXLOG.</p>
          <ul>
            <li><b>Lý do hủy:</b> ${cancellationReason || 'Theo yêu cầu'}</li>
            <li><b>Phí hủy áp dụng:</b> ${feeFormatted} VNĐ</li>
          </ul>
          <p style="font-size:12px; color:#64748b;">Trân trọng,<br/>NEXLOG Logistics</p>
        </div>
      </body>
      </html>
    `;
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail,
      subject: `[NEXLOG] Xác nhận hủy đơn hàng #${orderCode}`,
      html: htmlContent
    });
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('[EmailService] Error sending order cancellation email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Gửi email xác nhận ĐÃ NHẬN yêu cầu vận chuyển ngay sau khi khách gửi form tư vấn trên Trang chủ
 */
const sendConsultationReceivedEmail = async ({
  customerEmail,
  customerName,
  orderCode,
  shippingDirection,
  pickupAddress,
  deliveryAddress,
  cargoSummary,
  totalWeightKg,
  customerPhone
}) => {
  const mailTransporter = await getTransporter();
  const safe = (v) => escapeHtml(String(v ?? ''));
  const directionLabel =
    shippingDirection === 'EXPORT' ? 'Hàng xuất khẩu' : 'Hàng nhập khẩu';

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 0; color: #1e293b; }
        .container { max-width: 620px; margin: 20px auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #4f46e5 0%, #7367f0 100%); padding: 28px 24px; text-align: center; color: #ffffff; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 700; }
        .content { padding: 28px; }
        .info-table { width: 100%; border-collapse: collapse; margin: 18px 0; font-size: 13px; }
        .info-table td { padding: 10px 12px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
        .info-table td.label { color: #64748b; width: 38%; }
        .info-table td.value { font-weight: 600; color: #0f172a; }
        .note-box { background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 12px; padding: 14px 16px; color: #3730a3; font-size: 13px; line-height: 1.6; }
        .footer { background: #f8fafc; padding: 18px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>ĐÃ NHẬN YÊU CẦU VẬN CHUYỂN</h1>
          <p>Mã đơn hàng #${safe(orderCode)}</p>
        </div>
        <div class="content">
          <p style="font-size: 14px; line-height: 1.6;">
            Kính gửi Quý khách <b>${safe(customerName || 'Quý khách')}</b>,<br/>
            NEXLOG đã nhận được yêu cầu vận chuyển của Quý khách. Thông tin tóm tắt:
          </p>

          <table class="info-table">
            <tr><td class="label">Mã đơn hàng</td><td class="value">#${safe(orderCode)}</td></tr>
            <tr><td class="label">Chiều vận chuyển</td><td class="value">${safe(directionLabel)}</td></tr>
            <tr><td class="label">Điểm lấy hàng</td><td class="value">${safe(pickupAddress)}</td></tr>
            <tr><td class="label">Điểm giao hàng</td><td class="value">${safe(deliveryAddress)}</td></tr>
            <tr><td class="label">Hàng hóa</td><td class="value">${safe(cargoSummary || 'Chưa xác định')}</td></tr>
            ${totalWeightKg ? `<tr><td class="label">Tổng trọng lượng</td><td class="value">${safe(totalWeightKg)} kg</td></tr>` : ''}
          </table>

          <div class="note-box">
            Điều phối viên NEXLOG sẽ liên hệ Quý khách qua số điện thoại <b>${safe(customerPhone)}</b> để tư vấn lộ trình và báo giá cước.
            Sau khi chốt giá, Quý khách sẽ nhận được email xác nhận kèm đường dẫn bảo mật để theo dõi đơn hàng.
          </div>

          <p style="font-size: 12px; color: #94a3b8; margin-top: 18px;">
            Vui lòng giữ lại mã đơn hàng để tra cứu nhanh trên Trang chủ NEXLOG (Mã đơn + SĐT/Email).
          </p>
        </div>
        <div class="footer">
          <p>NEXLOG Logistics - Hotline Điều phối: 1900 6868</p>
          <p>Email này được gửi tự động, vui lòng không trả lời.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const fromAddress = process.env.SMTP_FROM || `NEXLOG Logistics <${process.env.SMTP_USER || 'no-reply@nexlog.vn'}>`;
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail,
      subject: `[NEXLOG] Đã nhận yêu cầu vận chuyển - Đơn hàng #${orderCode}`,
      html: htmlContent
    });
    console.log('[EmailService] Consultation received email sent:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('[EmailService] Error sending consultation received email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Gửi email thông báo phụ phí phát sinh đã được Điều phối xác nhận với Khách hàng
 */
const sendExtraFeeNotificationEmail = async ({
  customerEmail,
  customerName,
  orderCode,
  fees = [],
  baseAgreedPrice = 0,
  totalExtraFees = 0,
  note = ''
}) => {
  if (!customerEmail || !String(customerEmail).trim()) {
    return { success: false, skipped: true, reason: 'Không có email khách hàng' };
  }
  const mailTransporter = await getTransporter();
  const safe = (v) => escapeHtml(v ?? '');
  const feeRowsHtml = (Array.isArray(fees) ? fees : []).map((f) => `
    <tr>
      <td style="padding: 8px 6px; border-bottom: 1px solid #e2e8f0; color: #334155;">${safe(f.label || f.fee_type || 'Phụ phí phát sinh')}</td>
      <td style="padding: 8px 6px; border-bottom: 1px solid #e2e8f0; color: #475569;">${safe(f.reason || 'Theo thực tế vận hành')}</td>
      <td style="padding: 8px 6px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: 700; font-family: monospace; color: #0f172a;">${Number(f.amount || 0).toLocaleString('vi-VN')} VNĐ</td>
    </tr>
  `).join('');

  const sumNewFees = (Array.isArray(fees) ? fees : []).reduce((s, f) => s + Number(f.amount || 0), 0);
  const grandTotal = Number(baseAgreedPrice || 0) + Number(totalExtraFees || sumNewFees);

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 20px 10px; color: #1e293b; }
        .container { max-width: 640px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; }
        .header { background: #1e293b; color: #ffffff; padding: 24px 28px; text-align: center; }
        .header h1 { margin: 0; font-size: 19px; font-weight: 700; letter-spacing: 0.4px; }
        .header p { margin: 6px 0 0; font-size: 13px; color: #cbd5e1; }
        .content { padding: 26px 28px; font-size: 14px; line-height: 1.6; }
        .fee-table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
        .fee-table th { background: #f1f5f9; color: #0f172a; text-align: left; padding: 9px 6px; border-bottom: 2px solid #cbd5e1; }
        .summary-box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin-top: 16px; font-size: 13px; }
        .footer { background: #f1f5f9; padding: 16px 24px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>THÔNG BÁO XÁC NHẬN PHỤ PHÍ PHÁT SINH</h1>
          <p>Đơn hàng vận chuyển #${safe(orderCode)} — Công ty TNHH Vận tải &amp; Logistics Hàng không ALS</p>
        </div>
        <div class="content">
          <p>Kính gửi Quý khách hàng <b>${safe(customerName || 'Quý đối tác')}</b>,</p>
          <p>Bộ phận Điều phối vận tải ALS trân trọng thông báo các khoản phụ phí phát sinh đã được trao đổi và xác nhận áp dụng cho đơn hàng <b>#${safe(orderCode)}</b> như sau:</p>
          <table class="fee-table">
            <thead>
              <tr>
                <th>Loại phụ phí</th>
                <th>Lý do / Ghi chú</th>
                <th style="text-align: right;">Số tiền</th>
              </tr>
            </thead>
            <tbody>
              ${feeRowsHtml}
            </tbody>
          </table>
          ${note ? `<p style="font-size: 13px; color: #475569;"><b>Ghi chú điều phối:</b> ${safe(note)}</p>` : ''}
          <div class="summary-box">
            <div>Cước phí thỏa thuận ban đầu: <b style="font-family: monospace;">${Number(baseAgreedPrice || 0).toLocaleString('vi-VN')} VNĐ</b></div>
            <div>Tổng phụ phí phát sinh đã xác nhận: <b style="font-family: monospace; color: #b91c1c;">${Number(totalExtraFees || sumNewFees).toLocaleString('vi-VN')} VNĐ</b></div>
            <div style="margin-top: 6px; padding-top: 6px; border-top: 1px dashed #cbd5e1; font-size: 14px;">
              Tổng giá trị thanh toán cập nhật: <b style="font-family: monospace; color: #0f172a;">${grandTotal.toLocaleString('vi-VN')} VNĐ</b>
            </div>
          </div>
          <p style="font-size: 13px; color: #475569; margin-top: 18px;">
            Mọi thắc mắc hoặc yêu cầu đối soát chi tiết, Quý khách vui lòng liên hệ Bộ phận Điều phối ALS qua đường dây nóng <b>1900 3133</b> hoặc phản hồi trực tiếp thư điện tử này.
          </p>
        </div>
        <div class="footer">
          <div>CÔNG TY TNHH VẬN TẢI &amp; LOGISTICS HÀNG KHÔNG ALS — HỆ THỐNG ĐIỀU VẬN NEXLOG</div>
          <div>Cảng Hàng không Quốc tế Nội Bài, Sóc Sơn, Hà Nội</div>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const fromAddress = process.env.SMTP_FROM || `ALS NEXLOG Logistics <${process.env.SMTP_USER || 'dispatch@nexlog.vn'}>`;
    const info = await mailTransporter.sendMail({
      from: fromAddress,
      to: customerEmail,
      subject: `[ALS - NEXLOG] Thông báo xác nhận phụ phí phát sinh — Đơn hàng #${orderCode}`,
      html: htmlContent
    });
    console.log('[EmailService] Extra fee notification email sent:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('[EmailService] Error sending extra fee notification email:', error);
    return { success: false, error: error.message };
  }
};

module.exports = {
  sendConsultationReceivedEmail,
  sendOrderPriceConfirmationEmail,
  sendDocumentRejectionEmail,
  sendContractSigningEmail,
  sendPasswordResetEmail,
  sendContractToCustomerEmail,
  sendOrderCancellationEmail,
  sendExtraFeeNotificationEmail
};
