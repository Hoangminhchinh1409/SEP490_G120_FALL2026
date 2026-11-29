const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middlewares/authMiddleware');

const fleetController = require('../controllers/fleetController');

// BUG-ADM-11: Bảo vệ toàn bộ endpoint của Dispatcher với requireAuth & requireRole
// Cho phép Dispatcher (3) và Admin (1). Các vai trò khác (như Manager 2) chỉ được truy cập đọc (GET/HEAD) nếu được cấp quyền liên quan trong ma trận phân quyền
router.use(requireAuth);
router.use(requireRole(['DISPATCHER', 3, 'ADMINISTRATOR', 1], [
  'ORDER_ASSIGN',
  'TRIP_MONITOR',
  'ORDER_MANAGE',
  'CONTRACT_MANAGE',
  'INCIDENT_MANAGE',
  'FLEET_MANAGE',
  'DRIVER_SHIFT_MANAGE'
]));

const requireDispatcherOrAdmin = requireRole(['DISPATCHER', 3, 'ADMINISTRATOR', 1]);
const requireManagerOrAdmin = requireRole(['MANAGER', 2, 'ADMINISTRATOR', 1]);
const locationController = require('../controllers/locationController');
const contractController = require('../controllers/contractController');
const tripController = require('../controllers/tripController');
const incidentController = require('../controllers/incidentController');
const oversightController = require('../controllers/oversightController');
const orderWorkflowController = require('../controllers/order/orderWorkflowController');

// 1. Fleet & Drivers (BR-29: Dispatcher chỉ xem xe, chỉ Manager/Admin tạo/sửa xe)
router.get('/fleet/trucks', fleetController.getFleetTrucks);
router.post('/fleet/trucks', requireManagerOrAdmin, fleetController.createFleetTruck);
router.patch('/fleet/trucks/:id', requireManagerOrAdmin, fleetController.updateFleetTruck);
router.get('/fleet/drivers', fleetController.getFleetDrivers);
router.patch('/fleet/drivers/:id', requireDispatcherOrAdmin, fleetController.updateFleetDriver);
router.get('/fleet/vendors', fleetController.getFleetVendors);

// 2. Locations
router.get('/locations', locationController.getAllLocations);
router.post('/locations', requireDispatcherOrAdmin, locationController.createLocation);
router.put('/locations/:id', requireDispatcherOrAdmin, locationController.updateLocation);
router.delete('/locations/:id', requireDispatcherOrAdmin, locationController.deleteLocation);

// 3. Contracts & Customers
router.get('/contracts', contractController.getAllContracts);
router.get('/contracts/documents-bundle', contractController.getOrderDocumentsBundle);
router.post('/contracts', requireDispatcherOrAdmin, contractController.createContract);
router.get('/customers', contractController.getAllCustomers);

// 4. Trips & Routing
router.get('/trips', tripController.getAllTrips);
router.post('/trips', requireDispatcherOrAdmin, tripController.createTrip);
router.patch('/trips/:id/status', requireDispatcherOrAdmin, tripController.updateTripStatus);
router.post('/trips/optimize-vrptw', requireDispatcherOrAdmin, tripController.optimizeMultiStopRoute);
router.get('/trips/:id/replay', tripController.getTripReplay);
router.get('/routing/road-route', tripController.calculateRoadRoute);
router.get('/leave-reassignments', tripController.getLeaveReassignments);
router.patch('/trips/:id/reassign-driver', requireDispatcherOrAdmin, tripController.reassignTripDriver);
router.get('/trips/gps-simulate/status', tripController.getGpsSimulationStatus);
router.post('/trips/:id/gps-simulate/start', requireDispatcherOrAdmin, tripController.startGpsSimulation);
router.post('/trips/:id/gps-simulate/stop', requireDispatcherOrAdmin, tripController.stopGpsSimulation);

// 5. Incidents & Claims (Xem sự cố & khiếu nại bồi thường)
router.get('/incidents', incidentController.getAllIncidents);
router.post('/incidents', requireDispatcherOrAdmin, incidentController.createIncident);
router.patch('/incidents/:id/status', requireDispatcherOrAdmin, incidentController.updateIncidentStatus);
router.get('/claims', incidentController.getClaims);
router.get('/claims/:id', incidentController.getClaimById);
router.post('/claims', requireDispatcherOrAdmin, incidentController.createDispatcherClaim);
router.post('/claims/:id/record-call', requireDispatcherOrAdmin, incidentController.recordDispatcherClaimCall);
router.get('/approvals', incidentController.getApprovals);

// 6. Dashboard Stats
router.get('/dashboard-stats', oversightController.getDispatcherDashboardStats);

// 7. Extra Fees Approval (BUG-ITD-07)
router.get('/extra-fees', orderWorkflowController.getExtraFeesForDispatcher);
router.patch('/extra-fees/:id/review', requireDispatcherOrAdmin, orderWorkflowController.reviewExtraFee);

module.exports = router;
