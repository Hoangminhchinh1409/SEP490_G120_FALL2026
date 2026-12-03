const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../config/prisma');
const tripController = require('../controllers/trip/tripController');

const origTripFindFirst = prisma.trips.findFirst;
const origStopsFindMany = prisma.trip_stops.findMany;
const origPointsFindMany = prisma.trip_track_points.findMany;
const origEventsFindMany = prisma.trip_events.findMany;

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

describe('tripController.getTripReplay', () => {
  after(async () => {
    prisma.trips.findFirst = origTripFindFirst;
    prisma.trip_stops.findMany = origStopsFindMany;
    prisma.trip_track_points.findMany = origPointsFindMany;
    prisma.trip_events.findMany = origEventsFindMany;
    await prisma.$disconnect().catch(() => {});
  });

  it('synthesizes GPS track using trip.id when trip_track_points is empty and stops >= 2', async () => {
    prisma.trips.findFirst = async () => ({
      id: 42n,
      trip_code: 'TRIP-2026-042',
      planned_start: new Date('2026-12-01T08:00:00.000Z'),
      planned_distance: 120.5,
      planned_duration: 180,
      actual_distance: null,
      actual_duration: null,
      status: 'In Progress',
      created_at: new Date('2026-12-01T07:00:00.000Z')
    });
    prisma.trip_stops.findMany = async () => [
      {
        id: 1n,
        sequence: 1,
        stop_type: 'Pickup',
        location_id: 10n,
        planned_arrival: null,
        actual_arrival: null,
        distance_from_previous_stop: 0,
        status: 'Completed',
        locations: { id: 10n, name: 'Kho A', address: 'HN', latitude: 21.0285, longitude: 105.8542 }
      },
      {
        id: 2n,
        sequence: 2,
        stop_type: 'Delivery',
        location_id: 11n,
        planned_arrival: null,
        actual_arrival: null,
        distance_from_previous_stop: 120.5,
        status: 'Pending',
        locations: { id: 11n, name: 'Kho B', address: 'HP', latitude: 20.8449, longitude: 106.6881 }
      }
    ];
    prisma.trip_track_points.findMany = async () => [];
    prisma.trip_events.findMany = async () => [];

    const res = mockRes();
    await tripController.getTripReplay({ params: { id: '42' } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.trip.id, 42);
    assert.equal(res.body.stops.length, 2);
    assert.equal(res.body.gps_track.length, 13);
    assert.equal(res.body.gps_track[0].trip_id, 42);
    assert.equal(res.body.gps_track[0].is_simulated, true);
  });

  it('returns 404 when trip does not exist', async () => {
    prisma.trips.findFirst = async () => null;
    const res = mockRes();
    await tripController.getTripReplay({ params: { id: '999999' } }, res);

    assert.equal(res.statusCode, 404);
  });
});
