const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  evaluateOrderFlags,
  evaluateDispatcherLoad,
  parseSettingNumber,
  FLAG_TYPES
} = require('../services/oversight/orderWorkloadFlags');

const NOW = new Date('2026-12-01T12:00:00Z');
const hoursAgo = (h) => new Date(NOW.getTime() - h * 60 * 60 * 1000).toISOString();

describe('orderWorkloadFlags — BR-09 / MSG32 (UC-20)', () => {
  it('reassigning (updated_at = now) does not reset the waiting clock of a CONFIRMED order', () => {
    const order = {
      status: 'CONFIRMED',
      document_status: 'APPROVED',
      created_at: hoursAgo(10),
      updated_at: hoursAgo(0), // vừa điều chuyển ĐPV
      order_status_history: [
        { status: 'DRAFT', changed_at: hoursAgo(10) },
        { status: 'CONFIRMED', changed_at: hoursAgo(6) }
      ]
    };
    const r = evaluateOrderFlags(order, { now: NOW, waitingHours: 4 });
    assert.equal(r.isFlagged, true);
    assert.deepEqual(r.flagTypes, [FLAG_TYPES.WAITING_TOO_LONG]);
    assert.equal(Math.round(r.ageHours), 6);
  });

  it('uses the latest entry into the current status, not the first one', () => {
    const order = {
      status: 'CONFIRMED',
      document_status: 'APPROVED',
      created_at: hoursAgo(30),
      order_status_history: [
        { status: 'CONFIRMED', changed_at: hoursAgo(30) },
        { status: 'DRAFT', changed_at: hoursAgo(5) },
        { status: 'Confirmed', changed_at: hoursAgo(2) }
      ]
    };
    const r = evaluateOrderFlags(order, { now: NOW, waitingHours: 4 });
    assert.equal(r.isFlagged, false);
  });

  it('flags CONFIRMED with unapproved documents past the document deadline', () => {
    const order = {
      status: 'CONFIRMED',
      document_status: 'Pending Documents',
      created_at: hoursAgo(40),
      order_status_history: [{ status: 'CONFIRMED', changed_at: hoursAgo(30) }]
    };
    const r = evaluateOrderFlags(order, { now: NOW, waitingHours: 4, docDeadlineHours: 24 });
    assert.deepEqual(r.flagTypes, [FLAG_TYPES.WAITING_TOO_LONG, FLAG_TYPES.OVERDUE_DOCS]);
    assert.equal(r.shouldSetWaitingFlag, true);
  });

  it('READY_FOR_PLANNING with a trip is not flagged; without a trip it is', () => {
    const order = { status: 'READY_FOR_PLANNING', ready_for_planning_at: hoursAgo(6), created_at: hoursAgo(20) };
    assert.equal(evaluateOrderFlags(order, { now: NOW, waitingHours: 4, hasTrip: true }).isFlagged, false);
    const r = evaluateOrderFlags(order, { now: NOW, waitingHours: 4, hasTrip: false });
    assert.equal(r.isFlagged, true);
    assert.equal(r.thresholdHours, 4);
  });

  it('never flags closed orders', () => {
    const order = { status: 'DELIVERED', created_at: hoursAgo(100) };
    const r = evaluateOrderFlags(order, { now: NOW, waitingHours: 4 });
    assert.equal(r.isClosed, true);
    assert.equal(r.isActive, false);
    assert.equal(r.isFlagged, false);
  });

  it('flags IN_TRANSIT as late risk but does not set the waiting flag', () => {
    const r = evaluateOrderFlags(
      { status: 'IN_TRANSIT', created_at: hoursAgo(50), order_status_history: [{ status: 'IN_TRANSIT', changed_at: hoursAgo(30) }] },
      { now: NOW }
    );
    assert.deepEqual(r.flagTypes, [FLAG_TYPES.LATE_RISK]);
    assert.equal(r.shouldSetWaitingFlag, false);
  });
});

describe('orderWorkloadFlags — dispatcher load & settings', () => {
  it('classifies load levels from one source of truth', () => {
    assert.equal(evaluateDispatcherLoad(0).level, 'AVAILABLE');
    assert.equal(evaluateDispatcherLoad(4).level, 'BUSY');
    assert.equal(evaluateDispatcherLoad(6).level, 'OVERLOADED');
    assert.equal(evaluateDispatcherLoad(20).loadPercent, 100);
  });

  it('parses numeric settings stored as number, string or JSON', () => {
    assert.equal(parseSettingNumber('6', 4), 6);
    assert.equal(parseSettingNumber({ value: 8 }, 4), 8);
    assert.equal(parseSettingNumber(null, 4), 4);
    assert.equal(parseSettingNumber('abc', 4), 4);
  });
});
