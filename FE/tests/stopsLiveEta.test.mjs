import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeStopsLiveEta } from '../src/utils/roadRouting.js';

const stops = [{ name: 'Kho A' }, { name: 'Điểm B' }];
const route = { durationMins: 60, legs: [{ durationMins: 45, distanceKm: 30 }] };
const at0800 = new Date(2026, 11, 13, 8, 0);

describe('computeStopsLiveEta', () => {
  it('mặc định lấy giờ dự kiến xuất phát', () => {
    const out = computeStopsLiveEta(stops, route, '06:30', { now: at0800 });
    assert.equal(out[0].liveEtaTime, '06:30');
    assert.equal(out[1].liveEtaTime, '07:15');
  });

  it('useCurrentClock = true thì bỏ qua giờ dự kiến, lấy giờ hiện tại', () => {
    const out = computeStopsLiveEta(stops, route, '06:30', { useCurrentClock: true, now: at0800 });
    assert.equal(out[0].liveEtaTime, '08:00');
    assert.equal(out[1].liveEtaTime, '08:45');
  });

  it('không có giờ dự kiến thì lấy giờ hiện tại', () => {
    const out = computeStopsLiveEta(stops, route, '', { now: at0800 });
    assert.equal(out[0].liveEtaTime, '08:00');
  });
});
