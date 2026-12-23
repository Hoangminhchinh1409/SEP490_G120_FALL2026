const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middlewares/authMiddleware');

const fleetController = require('../controllers/fleet');

const DISPATCHER_ROLES = ['DISPATCHER', 3, 'ADMINISTRATOR', 1];

// BUG-ADM-11: Bảo vệ toàn bộ endpoint của Dispatcher với requireAuth & requireRole.
// - Ghi (POST/PUT/PATCH/DELETE): chỉ Dispatcher (3) và Admin (1), như trước.
// - Đọc (GET/HEAD): Dispatcher/Admin, hoặc vai trò khác (VD: Manager) được cấp ĐÚNG quyền xem chéo của màn hình
//   dùng route đó. Không dùng chung một danh sách quyền cho cả file: quyền gốc của Manager (FLEET_MANAGE,
//   DRIVER_SHIFT_MANAGE...) không được mở khóa dữ liệu điều phối như khách hàng, chuyến xe, đơn hàng.
router.use(requireAuth);

const requireDispatcherOrAdmin = requireRole(DISPATCHER_ROLES);
const requireManagerOrAdmin = requireRole(['MANAGER', 2, 'ADMINISTRATOR', 1]);
router.use((req, res, next) => (
  req.method === 'GET' || req.method === 'HEAD' ? next() : requireDispatcherOrAdmin(req, res, next)
));

const allowCrossRoleRead = (...permissionKeys) => requireRole(DISPATCHER_ROLES, permissionKeys);
const tripRead = allowCrossRoleRead('ORDER_ASSIGN', 'TRIP_MONITOR'); // Kế hoạch chuyến, Bản đồ GPS
const vendorPickRead = allowCrossRoleRead('ORDER_ASSIGN'); // Modal gán chuyến cho nhà xe
const incidentRead = allowCrossRoleRead('ORDER_ASSIGN', 'TRIP_MONITOR', 'INCIDENT_MANAGE');
const claimRead = allowCrossRoleRead('INCIDENT_MANAGE');
const orderRead = allowCrossRoleRead('ORDER_MANAGE'); // Quản lý đơn hàng
const customerContractRead = allowCrossRoleRead('ORDER_MANAGE', 'CONTRACT_MANAGE');
const dispatcherOnlyRead = requireDispatcherOrAdmin;

const locationController = require('../controllers/location/locationController');
const contractController = require('../controllers/contract/contractController');
const tripController = require('../controllers/trip/tripController');
const incidentController = require('../controllers/incident');
const oversightController = require('../controllers/oversight/oversightController');
const orderWorkflowController = require('../controllers/order/orderWorkflowController');

// 1. Fleet & Drivers (BR-29: Dispatcher chỉ xem xe, chỉ Manager/Admin tạo/sửa xe)
router.get('/fleet/trucks', tripRead, fleetController.getFleetTrucks);
router.post('/fleet/trucks', requireManagerOrAdmin, fleetController.createFleetTruck);
router.patch('/fleet/trucks/:id', requireManagerOrAdmin, fleetController.updateFleetTruck);
router.get('/fleet/drivers', tripRead, fleetController.getFleetDrivers);
router.patch('/fleet/drivers/:id', requireDispatcherOrAdmin, fleetController.updateFleetDriver);
router.get('/fleet/vendors', vendorPickRead, fleetController.getFleetVendors);

// 2. Locations
router.get('/locations', orderRead, locationController.getAllLocations);
router.post('/locations', requireDispatcherOrAdmin, locationController.createLocation);
router.put('/locations/:id', requireDispatcherOrAdmin, locationController.updateLocation);
router.delete('/locations/:id', requireDispatcherOrAdmin, locationController.deleteLocation);

// 3. Contracts & Customers
router.get('/contracts', customerContractRead, contractController.getAllContracts);
router.get('/contracts/documents-bundle', customerContractRead, contractController.getOrderDocumentsBundle);
router.post('/contracts', requireDispatcherOrAdmin, contractController.createContract);
router.get('/customers', customerContractRead, contractController.getAllCustomers);

// 4. Trips & Routing
router.get('/trips', tripRead, tripController.getAllTrips);
router.post('/trips', requireDispatcherOrAdmin, tripController.createTrip);
router.patch('/trips/:id/status', requireDispatcherOrAdmin, tripController.updateTripStatus);
router.post('/trips/optimize-vrptw', requireDispatcherOrAdmin, tripController.optimizeMultiStopRoute);
router.get('/trips/:id/replay', tripRead, tripController.getTripReplay);
router.get('/routing/road-route', tripRead, tripController.calculateRoadRoute);
router.get('/leave-reassignments', tripRead, tripController.getLeaveReassignments);
router.patch('/trips/:id/reassign-driver', requireDispatcherOrAdmin, tripController.reassignTripDriver);
router.get('/trips/gps-simulate/status', tripRead, tripController.getGpsSimulationStatus);
router.post('/trips/:id/gps-simulate/start', requireDispatcherOrAdmin, tripController.startGpsSimulation);
router.post('/trips/:id/gps-simulate/stop', requireDispatcherOrAdmin, tripController.stopGpsSimulation);

// 5. Incidents & Claims (Xem sự cố & khiếu nại bồi thường)
router.get('/incidents', incidentRead, incidentController.getAllIncidents);
router.post('/incidents', requireDispatcherOrAdmin, incidentController.createIncident);
router.patch('/incidents/:id/status', requireDispatcherOrAdmin, incidentController.updateIncidentStatus);
router.get('/claims', claimRead, incidentController.getClaims);
router.get('/claims/:id', claimRead, incidentController.getClaimById);
router.post('/claims', requireDispatcherOrAdmin, incidentController.createDispatcherClaim);
router.post('/claims/:id/record-call', requireDispatcherOrAdmin, incidentController.recordDispatcherClaimCall);
router.post('/claims/:id/documents', requireDispatcherOrAdmin, incidentController.supplementDispatcherClaim);
router.post('/claims/:id/supplement', requireDispatcherOrAdmin, incidentController.supplementDispatcherClaim);
router.post('/claims/:id/attachments', requireDispatcherOrAdmin, incidentController.supplementDispatcherClaim);
router.get('/approvals', claimRead, incidentController.getApprovals);

// 6. Dashboard Stats
router.get('/dashboard-stats', dispatcherOnlyRead, oversightController.getDispatcherDashboardStats);

// 7. Extra Fees Approval (BUG-ITD-07)
router.get('/extra-fees', orderRead, orderWorkflowController.getExtraFeesForDispatcher);
router.patch('/extra-fees/:id/review', requireDispatcherOrAdmin, orderWorkflowController.reviewExtraFee);

// 8. Notifications (Thông báo hệ thống cho Điều phối viên)
const dispatcherNotificationController = require('../controllers/dispatcherNotificationController');
router.get('/notifications', requireAuth, dispatcherNotificationController.getNotifications);
router.patch('/notifications/read-all', requireAuth, dispatcherNotificationController.markAllNotificationsRead);
router.patch('/notifications/:id/read', requireAuth, dispatcherNotificationController.markNotificationRead);

module.exports = router;
