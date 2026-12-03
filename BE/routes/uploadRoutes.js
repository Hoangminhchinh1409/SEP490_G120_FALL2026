const express = require('express');
const jwt = require('jsonwebtoken');
const { rateLimit } = require('express-rate-limit');
const prisma = require('../config/prisma');
const userModel = require('../models/userModel');
const router = express.Router();
const uploadController = require('../controllers/upload/uploadController');

const uploadRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.', code: 'MSG28' }
});

/**
 * Cho phép nhân viên đã đăng nhập (JWT) HOẶC khách vãng lai sở hữu tracking_token hợp lệ
 */
const requireAuthOrTrackingToken = async (req, res, next) => {
  try {
    let token = req.cookies?.token;
    if (!token && req.headers?.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (token && process.env.JWT_SECRET) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        // Kiểm tra phiên giống requireAuth: tài khoản còn ACTIVE và token cấp sau lần đổi mật khẩu gần nhất
        const session = decoded?.id ? await userModel.getAuthSessionState(decoded.id) : null;
        const passwordChangedAt = session?.password_changed_at
          ? new Date(session.password_changed_at).getTime()
          : 0;
        if (
          session &&
          String(session.status).toUpperCase() === 'ACTIVE' &&
          Number(decoded.pwdv || 0) === passwordChangedAt
        ) {
          req.user = { ...decoded, role_id: Number(session.role_id) || decoded.role_id };
          return next();
        }
      } catch {
        // Fallback kiểm tra tracking_token nếu cookie/header không hợp lệ
      }
    }

    const trackingToken = String(
      req.body?.tracking_token || req.headers?.['x-tracking-token'] || ''
    ).trim();

    if (!trackingToken) {
      return res.status(401).json({
        success: false,
        message: 'Yêu cầu đăng nhập hoặc cung cấp tracking_token hợp lệ để tải tệp lên.'
      });
    }

    const order = await prisma.orders.findFirst({
      where: { tracking_token: trackingToken },
      select: { id: true, is_closed: true }
    });

    if (!order) {
      return res.status(401).json({
        success: false,
        message: 'Đường dẫn tải lên không hợp lệ hoặc đã hết hạn.',
        code: 'MSG20'
      });
    }

    req.guestOrderId = order.id;
    return next();
  } catch (err) {
    console.error('requireAuthOrTrackingToken Error:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Lỗi xác thực quyền tải tệp lên'
    });
  }
};

// POST /api/v1/uploads/sign - Cấp chữ ký để trình duyệt upload thẳng lên Cloudinary (không đi qua BE).
// Nhân viên (JWT) hoặc khách có tracking_token; khách bị ghim vào thư mục của chính đơn (resolveUploadFolder).
router.post('/sign', uploadRateLimiter, requireAuthOrTrackingToken, uploadController.getUploadSignature);

// POST /api/v1/uploads/direct - Upload trực tiếp tệp ảnh / tài liệu lên Cloudinary
router.post('/direct', uploadRateLimiter, requireAuthOrTrackingToken, uploadController.uploadDirect);

router.requireAuthOrTrackingToken = requireAuthOrTrackingToken;

module.exports = router;

