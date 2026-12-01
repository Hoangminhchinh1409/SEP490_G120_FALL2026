const express = require('express');
const { rateLimit } = require('express-rate-limit');
const router = express.Router();
const routingController = require('../controllers/routing/routingController');

// Proxy bản đồ, tìm kiếm địa chỉ & tính tuyến đường VietMap v4 qua Back-end để bảo mật API keys.
// Công khai vì form đặt hàng của khách (không đăng nhập) cần gợi ý địa chỉ, nên giới hạn theo IP
// để tránh bị lạm dụng quota API key của hệ thống.
const createLimiter = (limit) => rateLimit({
  windowMs: 60 * 1000,
  limit,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.', code: 'MSG28' }
});
const searchLimiter = createLimiter(60);
const routeLimiter = createLimiter(300); // bản đồ giám sát vẽ tuyến cho nhiều chuyến cùng lúc
const tileLimiter = createLimiter(1200);

router.get('/road-route', routeLimiter, routingController.calculateRoadRoute);
router.get('/autocomplete', searchLimiter, routingController.autocompletePlaces);
router.get('/search', searchLimiter, routingController.searchPlaces);
router.get('/place', searchLimiter, routingController.getPlaceDetails);
router.get('/tile/:z/:x/:y', tileLimiter, routingController.proxyVietmapTile);

module.exports = router;
