const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const staffAccountService = require('../services/staffAccountService');
const staffAccountModel = require('../models/staffAccountModel');
const userModel = require('../models/userModel');
const notificationModel = require('../models/notificationModel');
const tripService = require('../services/tripService');
const leaveModel = require('../models/leaveModel');

const originals = [];
const stub = (obj, prop, val) => {
  originals.push([obj, prop, obj[prop]]);
  obj[prop] = val;
};

const restoreAll = () => {
  while (originals.length) {
    const [obj, prop, val] = originals.pop();
    obj[prop] = val;
  }
};

const DISPATCHER_ACC = {
  id: 10,
  username: 'disp_an',
  full_name: 'Nguyễn Văn An',
  email: 'an@nexlog.vn',
  phone: '0901112222',
  role_id: 3,
  roles: { id: 3, name: 'DISPATCHER' },
  status: 'ACTIVE',
  driver_profiles: null
};

const REPLACEMENT_DISPATCHER_ACC = {
  id: 11,
  username: 'disp_binh',
  full_name: 'Trần Thị Bình',
  email: 'binh@nexlog.vn',
  phone: '0903334444',
  role_id: 3,
  roles: { id: 3, name: 'DISPATCHER' },
  status: 'ACTIVE',
  driver_profiles: null
};

const DRIVER_ACC = {
  id: 20,
  username: 'driver_cuong',
  full_name: 'Lê Văn Cường',
  email: 'cuong@nexlog.vn',
  phone: '0905556666',
  role_id: 4,
  roles: { id: 4, name: 'DRIVER' },
  status: 'ACTIVE',
  driver_profiles: {
    id: 200,
    license_number: 'GPLX-200',
    license_class: 'C',
    license_expiry: '2029-12-31',
    status: 'ACTIVE'
  }
};

describe('Manager staff account lock validation & handover', () => {
  beforeEach(() => {
    stub(userModel, 'invalidateAuthSessionCache', () => {});
    stub(notificationModel, 'createSystemNotification', async () => ({ id: 1 }));
    stub(tripService, 'invalidateTripsCache', () => {});
    stub(leaveModel, 'invalidateLeaveReassignmentCache', () => {});
  });

  afterEach(() => {
    restoreAll();
  });

  it('allows locking an idle dispatcher with no active orders', async () => {
    stub(staffAccountModel, 'findStaffAccountById', async () => DISPATCHER_ACC);
    stub(staffAccountModel, 'findActiveOrdersForDispatcher', async () => []);
    stub(staffAccountModel, 'findReplacementDispatchers', async () => []);
    stub(staffAccountModel, 'updateAccountStatus', async (id, status) => ({
      id,
      username: DISPATCHER_ACC.username,
      full_name: DISPATCHER_ACC.full_name,
      status
    }));

    const check = await staffAccountService.getAccountLockCheck(10);
    assert.equal(check.can_lock, true);
    assert.equal(check.blocking_count, 0);

    const res = await staffAccountService.toggleStaffAccountStatus(10, 'LOCKED');
    assert.equal(res.status, 'LOCKED');
  });

  it('blocks locking a dispatcher who has active orders with 409 ACCOUNT_HAS_ACTIVE_WORK', async () => {
    const activeOrders = [
      { id: 101, order_code: 'ORD-101', status: 'CONFIRMED', customer_name: 'ABC Corp' },
      { id: 102, order_code: 'ORD-102', status: 'IN_TRANSIT', customer_name: 'XYZ Co' }
    ];
    stub(staffAccountModel, 'findStaffAccountById', async () => DISPATCHER_ACC);
    stub(staffAccountModel, 'findActiveOrdersForDispatcher', async () => activeOrders);
    stub(staffAccountModel, 'findReplacementDispatchers', async () => [
      { id: 11, full_name: 'Trần Thị Bình', active_orders: 1, load_capacity: 8 }
    ]);

    const check = await staffAccountService.getAccountLockCheck(10);
    assert.equal(check.can_lock, false);
    assert.equal(check.blocking_type, 'DISPATCHER_ACTIVE_ORDERS');
    assert.equal(check.blocking_count, 2);
    assert.equal(check.active_orders.length, 2);

    await assert.rejects(
      () => staffAccountService.toggleStaffAccountStatus(10, 'LOCKED'),
      (err) => err.statusCode === 409 && err.code === 'ACCOUNT_HAS_ACTIVE_WORK'
    );

    await assert.rejects(
      () => staffAccountService.updateStaffAccount(10, { status: 'LOCKED' }),
      (err) => err.statusCode === 409 && err.code === 'ACCOUNT_HAS_ACTIVE_WORK'
    );
  });

  it('reassigns dispatcher orders and unlocks the lock-check state', async () => {
    let remainingOrders = [
      { id: 101, order_code: 'ORD-101', status: 'READY_FOR_PLANNING', customer_name: 'ABC Corp' }
    ];

    stub(staffAccountModel, 'findStaffAccountById', async (id) => {
      if (Number(id) === 10) return DISPATCHER_ACC;
      if (Number(id) === 11) return REPLACEMENT_DISPATCHER_ACC;
      return null;
    });
    stub(staffAccountModel, 'findActiveOrdersForDispatcher', async () => remainingOrders);
    stub(staffAccountModel, 'findReplacementDispatchers', async () => [
      { id: 11, full_name: 'Trần Thị Bình', active_orders: 1, load_capacity: 8 }
    ]);
    stub(staffAccountModel, 'reassignOrdersTransaction', async ({ orderIds }) => {
      const moved = remainingOrders.filter((o) => orderIds.includes(o.id));
      remainingOrders = remainingOrders.filter((o) => !orderIds.includes(o.id));
      return moved;
    });

    const result = await staffAccountService.reassignDispatcherOrdersBeforeLock(10, {
      orderIds: [101],
      newDispatcherId: 11,
      reason: 'Chuyển giao đơn trước khi khóa tài khoản',
      managerId: 2
    });

    assert.equal(result.reassigned_count, 1);
    assert.equal(result.lock_check.can_lock, true);
    assert.equal(result.lock_check.active_orders.length, 0);
  });

  it('blocks locking a driver on an active trip and allows locking once idle', async () => {
    let activeTrips = [
      {
        trip_id: 501,
        trip_code: 'TRIP-501',
        status: 'In Progress',
        plate_number: '29C-123.45',
        required_license_class: 'C',
        order_codes: ['ORD-501']
      }
    ];

    stub(staffAccountModel, 'findStaffAccountById', async () => DRIVER_ACC);
    stub(staffAccountModel, 'findActiveTripsForDriver', async () => activeTrips);
    stub(staffAccountModel, 'findReplacementDrivers', async () => []);
    stub(staffAccountModel, 'updateAccountStatus', async (id, status) => ({
      id,
      username: DRIVER_ACC.username,
      full_name: DRIVER_ACC.full_name,
      status
    }));

    const checkBusy = await staffAccountService.getAccountLockCheck(20);
    assert.equal(checkBusy.can_lock, false);
    assert.equal(checkBusy.blocking_type, 'DRIVER_ACTIVE_TRIPS');
    assert.equal(checkBusy.blocking_count, 1);

    await assert.rejects(
      () => staffAccountService.toggleStaffAccountStatus(20, 'LOCKED'),
      (err) => err.statusCode === 409 && err.code === 'ACCOUNT_HAS_ACTIVE_WORK'
    );

    activeTrips = [];
    const checkIdle = await staffAccountService.getAccountLockCheck(20);
    assert.equal(checkIdle.can_lock, true);

    const locked = await staffAccountService.toggleStaffAccountStatus(20, 'LOCKED');
    assert.equal(locked.status, 'LOCKED');
  });

  it('validates replacement driver license/availability and swaps driver on active trip', async () => {
    let activeTrips = [
      {
        trip_id: 501,
        trip_code: 'TRIP-501',
        status: 'In Progress',
        plate_number: '29C-123.45',
        required_license_class: 'C',
        order_codes: ['ORD-501']
      }
    ];

    const candidates = [
      {
        id: 201,
        user_account_id: 21,
        full_name: 'Tài xế bằng B2',
        license_class: 'B2',
        license_expiry: '2029-12-31',
        license_expired: false,
        status: 'ACTIVE',
        is_profile_ready: true,
        is_busy: false,
        active_trip_codes: []
      },
      {
        id: 202,
        user_account_id: 22,
        full_name: 'Tài xế đang bận',
        license_class: 'FC',
        license_expiry: '2029-12-31',
        license_expired: false,
        status: 'ACTIVE',
        is_profile_ready: true,
        is_busy: true,
        active_trip_codes: ['TRIP-999']
      },
      {
        id: 203,
        user_account_id: 23,
        full_name: 'Tài xế đủ điều kiện',
        license_class: 'FC',
        license_expiry: '2029-12-31',
        license_expired: false,
        status: 'ACTIVE',
        is_profile_ready: true,
        is_busy: false,
        active_trip_codes: []
      }
    ];

    stub(staffAccountModel, 'findStaffAccountById', async () => DRIVER_ACC);
    stub(staffAccountModel, 'findActiveTripsForDriver', async () => activeTrips);
    stub(staffAccountModel, 'findReplacementDrivers', async () => candidates);
    stub(staffAccountModel, 'reassignTripDriverTransaction', async ({ tripId }) => {
      activeTrips = activeTrips.filter((t) => t.trip_id !== Number(tripId));
      return { driver_role: 'Primary' };
    });

    // Reject insufficient license class (B2 < C)
    await assert.rejects(
      () =>
        staffAccountService.reassignTripDriverBeforeLock(20, {
          tripId: 501,
          newDriverId: 201,
          reason: 'Đổi tài xế trước khi khóa tài khoản',
          managerId: 2
        }),
      (err) => err.statusCode === 400 && err.code === 'MSG35'
    );

    // Reject busy driver (MSG26)
    await assert.rejects(
      () =>
        staffAccountService.reassignTripDriverBeforeLock(20, {
          tripId: 501,
          newDriverId: 202,
          reason: 'Đổi tài xế trước khi khóa tài khoản',
          managerId: 2
        }),
      (err) => err.statusCode === 400 && err.code === 'MSG26'
    );

    // Succeed with eligible driver (FC, available)
    const res = await staffAccountService.reassignTripDriverBeforeLock(20, {
      tripId: 501,
      newDriverId: 203,
      reason: 'Đổi tài xế trước khi khóa tài khoản',
      managerId: 2
    });

    assert.equal(res.trip_id, 501);
    assert.equal(res.new_driver_id, 203);
    assert.equal(res.lock_check.can_lock, true);
    assert.equal(res.lock_check.active_trips.length, 0);
  });
});
