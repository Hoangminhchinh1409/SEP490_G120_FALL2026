const express = require('express');
const { requireAuth, requireRole } = require('../middlewares/authMiddleware');

const fleetController = require('../controllers/fleet');
const oversightController = require('../controllers/oversight/oversightController');
const payrollController = require('../controllers/oversight/payrollController');
const accountingConfirmationController = require('../controllers/oversight/accountingConfirmationController');
const incidentController = require('../controllers/incident');
const tripController = require('../controllers/trip/tripController');
const contractController = require('../controllers/contract/contractController');
const locationController = require('../controllers/location/locationController');
const blogController = require('../controllers/blog/blogController');

const router = express.Router();

const MANAGER_ROLES = ['MANAGER', 'ADMINISTRATOR', 'ADMIN', 1, 2];

// Tất cả route đều yêu cầu đăng nhập. Manager/Admin có toàn quyền; vai trò khác (VD: Dispatcher)
// chỉ được XEM (GET/HEAD) đúng nhóm route ứng với quyền xem chéo được cấp trong ma trận phân quyền.
// Không dùng chung một danh sách quyền cho cả file: quyền gốc của Dispatcher (ORDER_ASSIGN, TRIP_MONITOR)
// không được mở khóa dữ liệu chỉ dành cho Manager như tài khoản nhân viên, workload, KPI.
router.use(requireAuth);

const requireManagerOrAdmin = requireRole(MANAGER_ROLES);
const allowCrossRoleRead = (...permissionKeys) => requireRole(MANAGER_ROLES, permissionKeys);

const fleetRead = allowCrossRoleRead('FLEET_MANAGE', 'DRIVER_SHIFT_MANAGE'); // DriverShiftsPage lấy tài xế từ /vehicles
const truckRead = allowCrossRoleRead('FLEET_MANAGE');
const shiftRead = allowCrossRoleRead('DRIVER_SHIFT_MANAGE');
const incidentRead = allowCrossRoleRead('INCIDENT_MANAGE');
const tripReplayRead = allowCrossRoleRead('INCIDENT_MANAGE', 'FLEET_MANAGE');
const vendorRead = allowCrossRoleRead('VENDOR_MANAGE');
const newsRead = allowCrossRoleRead('NEWS_MANAGE');

// NHÓM 1: FLEET, DRIVERS, SHIFTS & STAFF ACCOUNTS
router.get('/accounts', requireManagerOrAdmin, fleetController.getStaffAccounts);
router.get('/accounts/:id', requireManagerOrAdmin, fleetController.getStaffAccountDetail);
router.get('/accounts/:id/lock-check', requireManagerOrAdmin, fleetController.getStaffAccountLockCheck);
router.post('/accounts', requireManagerOrAdmin, fleetController.createStaffAccount);
router.put('/accounts/:id', requireManagerOrAdmin, fleetController.updateStaffAccount);
router.patch('/accounts/:id/status', requireManagerOrAdmin, fleetController.updateAccountStatus);
router.post('/accounts/:id/reassign-orders', requireManagerOrAdmin, fleetController.reassignDispatcherOrders);
router.post('/accounts/:id/reassign-trip-driver', requireManagerOrAdmin, fleetController.reassignDriverTrip);

router.get('/vehicles', fleetRead, fleetController.getVehicles);
router.get('/trucks', truckRead, fleetController.getVehicles);
router.post('/trucks', requireManagerOrAdmin, fleetController.createTruck);
router.put('/trucks/:id', requireManagerOrAdmin, fleetController.updateTruck);
router.patch('/trucks/:id/status', requireManagerOrAdmin, fleetController.updateTruckStatus);
router.delete('/trucks/:id', requireManagerOrAdmin, fleetController.deleteTruck);
router.patch('/trucks/:id/odometer', requireManagerOrAdmin, fleetController.updateTruckOdometer);
router.post('/trucks/:id/maintenance', requireManagerOrAdmin, fleetController.recordTruckMaintenance);

router.post('/drivers', requireManagerOrAdmin, fleetController.createDriver);
router.put('/drivers/:id', requireManagerOrAdmin, fleetController.updateDriverProfile);

router.get('/shifts', shiftRead, fleetController.getShifts);
router.post('/shifts/auto-assign', requireManagerOrAdmin, fleetController.autoAssignNextWeekShifts);
router.post('/shifts/send-reminders', requireManagerOrAdmin, fleetController.sendShiftReminders);
router.patch('/shifts/week-approve', requireManagerOrAdmin, fleetController.approveDriverWeekShifts);
router.patch('/shifts/week-switch', requireManagerOrAdmin, fleetController.switchDriverWeekShiftType);
router.post('/shifts', requireManagerOrAdmin, fleetController.createShift);
router.put('/shifts/:id', requireManagerOrAdmin, fleetController.updateShift);
router.patch('/shifts/:id/approve', requireManagerOrAdmin, fleetController.approveShift);
router.patch('/shifts/:id/reject', requireManagerOrAdmin, fleetController.rejectShift);
router.delete('/shifts/:id', requireManagerOrAdmin, fleetController.deleteShift);
router.get('/leave-requests', shiftRead, fleetController.getLeaveRequests);
router.patch('/leave-requests/:id/decide', requireManagerOrAdmin, fleetController.decideLeaveRequest);

// NHÓM 2: MANAGER OVERSIGHT — WORKLOAD, REASSIGN, DASHBOARD & DRIVER PERFORMANCE
router.get('/orders', requireManagerOrAdmin, oversightController.getOrderWorkload);
router.get('/orders/workload', requireManagerOrAdmin, oversightController.getOrderWorkload);
// Báo cáo đơn đã giao (Excel cho kế toán) — phải đứng trước /orders/:id
router.get('/orders/delivered-report', requireManagerOrAdmin, oversightController.getDeliveredOrdersReport);
// File kế toán gửi lại: quét → xem trước → ghi nhận nghiệm thu / thu tiền vào từng đơn
router.post('/orders/accounting-file/preview', requireManagerOrAdmin, accountingConfirmationController.previewAccountingFile);
router.post('/orders/accounting-file/apply', requireManagerOrAdmin, accountingConfirmationController.applyAccountingFile);
router.get('/orders/:id', requireManagerOrAdmin, oversightController.getOrderDetailReadOnly);
router.patch('/orders/:id/reassign', requireManagerOrAdmin, oversightController.reassignOrder);

router.get('/dashboard/stats', requireManagerOrAdmin, oversightController.getDashboardStats);
router.get('/dashboard/overview', requireManagerOrAdmin, oversightController.getDashboardStats);
router.get('/drivers/performance', requireManagerOrAdmin, oversightController.getDriverPerformance);
// Bảng lương tài xế (nháp, thử nghiệm — SRS_PLAN G49)
router.get('/payroll', requireManagerOrAdmin, payrollController.getDriverPayroll);
router.get('/payroll/policy', requireManagerOrAdmin, payrollController.getPayrollPolicy);
router.put('/payroll/policy', requireManagerOrAdmin, payrollController.updatePayrollPolicy);

// NHÓM 3: MAJOR INCIDENTS & COMPENSATION CLAIMS
router.get('/incidents', incidentRead, incidentController.getIncidents);
router.get('/incidents/:id', incidentRead, incidentController.getIncidentById);
router.post('/incidents/:id/resolve', requireManagerOrAdmin, incidentController.resolveIncident);
router.post('/incidents/:id/decide', requireManagerOrAdmin, incidentController.decideIncidentCompensation);
router.post('/incidents/:id/send-email', requireManagerOrAdmin, incidentController.sendIncidentDecisionEmail);
router.post('/incidents/:id/close', requireManagerOrAdmin, incidentController.closeIncidentCase);
router.patch('/incidents/:id/close', requireManagerOrAdmin, incidentController.closeIncidentCase);

// NHÓM 4: TRIP REPLAY
router.get('/trips/:id/replay', tripReplayRead, tripController.getTripReplay);

// NHÓM 5: VENDORS & TRANSPORT CONTRACTS
router.get('/vendors', vendorRead, contractController.getVendors);
router.get('/vendors/:id', vendorRead, contractController.getVendorById);
router.post('/vendors', requireManagerOrAdmin, contractController.createVendor);
router.put('/vendors/:id', requireManagerOrAdmin, contractController.updateVendor);
router.patch('/vendors/:id/status', requireManagerOrAdmin, contractController.updateVendorStatus);
router.patch('/vendors/:id/approve', requireManagerOrAdmin, contractController.approveVendor);
router.get('/contracts', vendorRead, contractController.getContracts);

// NHÓM 6: LOCATIONS READ-ONLY
router.get('/locations', vendorRead, locationController.getLocations);

// NHÓM 7: WEBSITE NEWS MANAGEMENT
router.get('/blogs', newsRead, blogController.getBlogs);
router.get('/blogs/:id', newsRead, blogController.getBlogById);
router.post('/blogs', requireManagerOrAdmin, blogController.createBlog);
router.put('/blogs/:id', requireManagerOrAdmin, blogController.updateBlog);
router.patch('/blogs/:id/status', requireManagerOrAdmin, blogController.updateBlogStatus);
router.patch('/blogs/:id/approve', requireManagerOrAdmin, blogController.approveBlog);
router.delete('/blogs/:id', requireManagerOrAdmin, blogController.deleteBlog);

module.exports = router;
