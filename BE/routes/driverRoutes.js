const express = require("express");
const router = express.Router();

const { requireAuth, requireRole } = require("../middlewares/authMiddleware");
const driverController = require("../controllers/driver/driverController");

// Tất cả endpoints đều yêu cầu đăng nhập và có vai trò DRIVER (hoặc ADMINISTRATOR)
router.use(requireAuth);
router.use(requireRole(["DRIVER", 4, "ADMINISTRATOR", 1]));

// 1. Hồ sơ cá nhân & Chuyến xe
router.get("/profile", driverController.getMyProfile);
router.get("/trips/active", driverController.getActiveTrip);
router.get("/trips/history", driverController.getTripHistory);
router.get("/trips/:id", driverController.getTripDetail);

// 2. Thao tác tiến trình chuyến xe (Workflow)
router.patch("/trips/:id/accept", driverController.acceptTrip);
router.post("/trips/:id/stops/:stopId/arrive", driverController.arriveStop);
router.post("/trips/:id/stops/:stopId/event", driverController.recordStopEvent);
router.post("/trips/:id/stops/:stopId/pickup", driverController.recordPickup);
router.post("/trips/:id/stops/:stopId/delivery", driverController.recordDelivery);
router.post("/trips/:id/stops/:stopId/refuse", driverController.reportCustomerRefusal);
router.post("/trips/:id/stops/:stopId/customs-hold", driverController.reportCustomsHold);
router.post("/trips/:id/extra-fees", driverController.proposeExtraFee);

// 3. Quản lý Ca làm việc
router.get("/shifts", driverController.getMyShifts);
router.post("/shifts", driverController.registerShift);
router.delete("/shifts/:id", driverController.cancelShift);
router.get("/leave-requests", driverController.getMyLeaveRequests);
router.post("/leave-requests", driverController.submitLeaveRequest);

// 4. Thông báo Tài xế
router.get("/notifications", driverController.getDriverNotifications);
router.patch("/notifications/read-all", driverController.markAllNotificationsRead);
router.patch("/notifications/:id/read", driverController.markNotificationRead);

// 5. Báo cáo sự cố khẩn cấp
router.post("/incidents", driverController.reportIncident);

// 5b. Gửi tọa độ GPS thực tế từ thiết bị tài xế (Live Demo Tracking & Offline Batch Sync)
router.post("/gps", driverController.updateDeviceGps);
router.post("/gps/batch", driverController.updateDeviceGpsBatch);

// 6. Đồng bộ hành động ngoại tuyến
router.post("/sync", driverController.syncOffline);
router.get("/sync-log/:id", driverController.getSyncLogDetail);

module.exports = router;
