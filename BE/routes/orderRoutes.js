const express = require('express');
const { rateLimit } = require('express-rate-limit');
const {
  getAllOrders,
  createConsultationOrder,
  createDirectOrder,
  updateAgreedPrice,
  confirmOrder,
  assignTrip,
  cancelOrder,
  getCancellationFeeSuggestion,
  closeOrder,
  splitOrder,
  redirectOrderToAlsWarehouse,
  updateVendorOrderStatus,
  handleVendorStatusWebhook,
  recordDispatcherExtraFee,
  getWaitingFeeEstimate,
  putOrderOnCustomsHold,
  resumeOrderFromHoldOrWarehouse,
  getOrderByToken,
  publicQuickLookupOrder,
  sendTrackingLinkFromLookup,
  submitGuestClaimByToken,
  confirmGuestClaimPayment,
  supplementGuestClaim,
  getPublicCaptcha,
  customerAgreeOrderPrice,
  customerUploadDocuments,
  rejectOrderDocument,
  approveWebOrderDocuments,
  uploadContractFile,
  customerUploadContractFile,
  uploadOrderDocuments,
  issueInvoiceToAccounting,
  sendContractToCustomer,
  confirmHardcopyContractReceived
} = require('../controllers/order');

const router = express.Router();
const locationController = require('../controllers/location/locationController');
const { requireAuth, requireRole } = require('../middlewares/authMiddleware');
const requireDispatcherOrAdmin = [requireAuth, requireRole(['DISPATCHER', 3, 'ADMINISTRATOR', 1])];

// 1. Lấy danh sách đơn hàng (Điều phối viên, và Quản lý có quyền xem chéo; Admin không có quyền xem đơn theo Permission Matrix)
router.get(
  '/',
  requireAuth,
  requireRole(['DISPATCHER', 3, 'MANAGER', 2], ['ORDER_MANAGE', 'TRIP_PLAN', 'TRIP_MONITOR']),
  getAllOrders
);

// 1b. Webhook Vendor cập nhật trạng thái đơn thuê ngoài tự động (API-07)
const vendorWebhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Quá nhiều yêu cầu webhook. Vui lòng thử lại sau.' }
});
router.post('/vendor-webhook', vendorWebhookLimiter, handleVendorStatusWebhook);

// 1b. Khách hàng: Lấy danh sách hệ thống kho ALS công khai (Public)
router.get('/public-locations', locationController.getPublicAlsWarehouses);

// 1c. Khách hàng: Captcha cho tra cứu nhanh đơn hàng trên Trang chủ (Public)
// (Đã gỡ tra cứu / tải hóa đơn điện tử công khai: ngoài phạm vi, Report 1 LI-03)
router.get('/public-captcha', getPublicCaptcha);

const consultationLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.', code: 'MSG28' }
});

const trackingViewLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.', code: 'MSG28' }
});

// 2. Khách hàng gửi tư vấn từ Homepage (Public, rate limit BR-02 / MSG28)
router.post('/consultation', consultationLimiter, createConsultationOrder);

// 3. Khách hàng: Lấy chi tiết đơn hàng qua Token bí mật gửi qua Gmail (Public, rate limit BR-24)
router.get('/customer-view/:token', trackingViewLimiter, getOrderByToken);

// 3b. Khách hàng: Tra cứu nhanh đơn hàng tại Trang chủ với 2FA (Mã đơn + SĐT/Email - UC-01, BR-24)
const quickLookupLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.', code: 'MSG28' }
});
router.post('/public-quick-lookup', quickLookupLimiter, publicQuickLookupOrder);

// 3c. Khách hàng: Gửi link trang theo dõi /t/{token} (có ô khiếu nại) về email đã lưu, dùng vé do tra cứu nhanh cấp
const trackingLinkLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Bạn đã yêu cầu gửi link quá nhiều lần. Vui lòng thử lại sau.', code: 'MSG28' }
});
router.post('/public-lookup/tracking-link', trackingLinkLimiter, sendTrackingLinkFromLookup);

// 4. Khách hàng: Đồng ý chốt giá cước đơn hàng (Public)
router.post('/customer-agree/:token', customerAgreeOrderPrice);

const claimSubmitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Quý khách gửi yêu cầu quá nhiều lần. Vui lòng thử lại sau 15 phút.' }
});

// 5. Khách hàng: Upload hồ sơ chứng từ liên quan (Public)
router.post('/customer-upload-docs/:token', customerUploadDocuments);

// 5.1 Khách hàng: Upload bản scan hợp đồng PDF đã ký qua token công khai (Public)
router.post('/public/:token/contract-file', customerUploadContractFile);

// 5a. Khách hàng: Gửi yêu cầu bồi thường thiệt hại hàng hóa từ Tracking Page (Public, <= 14 ngày - BR-59)
router.post('/customer-claim/:token', claimSubmitLimiter, submitGuestClaimByToken);

// 5b. Khách hàng: Xác nhận đã nhận tiền bồi thường trên Tracking Page (Public - BF-04)
router.post('/customer-confirm-claim/:token', claimSubmitLimiter, confirmGuestClaimPayment);

// 5c. Khách hàng: Bổ sung hồ sơ bồi thường đang chờ thẩm định (Public - BF-04)
router.post('/customer-claim/:token/:claimId/supplement', claimSubmitLimiter, supplementGuestClaim);

// 5b. Điều phối viên: Từ chối 1 chứng từ & tự động gửi email yêu cầu khách tải lại
router.post('/:id/reject-document', ...requireDispatcherOrAdmin, rejectOrderDocument);

// 6. Điều phối viên: Kiểm duyệt chứng từ cho đơn web
router.post('/:id/approve-web-docs', ...requireDispatcherOrAdmin, approveWebOrderDocuments);

// 8. Điều phối viên tạo đơn trực tiếp
router.post('/', ...requireDispatcherOrAdmin, createDirectOrder);

// 9. Chốt giá cước thỏa thuận (Điều phối viên)
router.patch('/:id/price', ...requireDispatcherOrAdmin, updateAgreedPrice);

// 9b. Điều phối viên tải lên tệp hợp đồng đã ký thật
router.post('/:id/contract-file', ...requireDispatcherOrAdmin, uploadContractFile);

// 9b.1 Điều phối viên gửi email hợp đồng (PDF kèm điều khoản) cho khách hàng
router.post('/:id/send-contract', ...requireDispatcherOrAdmin, sendContractToCustomer);

// 9b.2 Điều phối viên xác nhận đã nhận bản cứng hợp đồng gốc có dấu đỏ qua bưu điện
router.patch('/:id/hardcopy-contract', ...requireDispatcherOrAdmin, confirmHardcopyContractReceived);

// 9c. Điều phối viên cập nhật/lưu chứng từ vào hồ sơ đơn hàng
router.post('/:id/documents', ...requireDispatcherOrAdmin, uploadOrderDocuments);

// 9d. Xuất hóa đơn GTGT điện tử & bàn giao cho Kế toán thu nợ
router.patch('/:id/issue-invoice', ...requireDispatcherOrAdmin, issueInvoiceToAccounting);

// 10. Xác nhận đơn hàng trực tiếp (chuyển sang READY_FOR_PLANNING)
router.patch('/:id/confirm', ...requireDispatcherOrAdmin, confirmOrder);

// 11. Gán xe & lập chuyến (chuyển sang ASSIGNED)
router.post('/:id/assign', ...requireDispatcherOrAdmin, assignTrip);

// 12. Hủy đơn hàng (chuyển sang CANCELLED) & gợi ý phí hủy (BUG-SYS-51)
router.get('/:id/cancellation-fee-suggestion', ...requireDispatcherOrAdmin, getCancellationFeeSuggestion);
router.post('/:id/cancel', ...requireDispatcherOrAdmin, cancelOrder);

// 13b. Tách đơn hàng lớn thành nhiều đơn con cho các xe nhỏ
router.post('/:id/split', ...requireDispatcherOrAdmin, splitOrder);

// 13. Đóng đơn hàng (chuyển sang CLOSED)
router.post('/:id/close', ...requireDispatcherOrAdmin, closeOrder);

// 14. Điều tài xế chở hàng bị từ chối về Kho ALS & Đóng đơn ngoại lệ (Chỉ Điều phối viên / Quản trị)
router.post('/:id/redirect-warehouse', ...requireDispatcherOrAdmin, redirectOrderToAlsWarehouse);

// 15. Lấy gợi ý phí chờ xe sau 17:00 theo hợp đồng khách hàng
router.get('/:id/waiting-fee-estimate', ...requireDispatcherOrAdmin, getWaitingFeeEstimate);

// 15b. Chuyển đơn sang Chờ thông quan (xe & tài xế chờ tại điểm lấy hàng)
router.post('/:id/customs-hold', ...requireDispatcherOrAdmin, putOrderOnCustomsHold);

// 16. Xử lý tiếp tục đơn từ Chờ thông quan / Chờ giao tại kho khách hoặc ghi nhận phụ phí chờ & phụ cấp tài xế
router.post('/:id/resume-from-hold', ...requireDispatcherOrAdmin, resumeOrderFromHoldOrWarehouse);

// 15. Điều phối viên cập nhật trạng thái đơn giao Vendor thủ công (BF-02 / BF-03)
router.patch('/:id/vendor-status', ...requireDispatcherOrAdmin, updateVendorOrderStatus);

// 16. Điều phối viên ghi nhận phụ phí phát sinh cho đơn hàng (BR-11 / BR-23)
router.post('/:id/extra-fees', ...requireDispatcherOrAdmin, recordDispatcherExtraFee);

module.exports = router;
