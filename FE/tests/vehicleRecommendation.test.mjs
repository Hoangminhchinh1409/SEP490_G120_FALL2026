import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeVehicleRecommendation } from '../src/data/dispatcherPresets.js';

describe('analyzeVehicleRecommendation with huge package counts', () => {
  it('returns quickly instead of simulating one 3D box per package', { timeout: 3000 }, () => {
    const started = Date.now();
    const res = analyzeVehicleRecommendation({
      actualWeightKg: 0,
      items: [{ cargo_name: 'Linh kiện', cargo_type: 'GENERAL', package_count: 999999999, weight: null }],
      customerRequestedVehicle: 'TRUCK_2.5T',
      isCustomerContext: true
    });
    assert.ok(res.recommendedSpec, 'still recommends a vehicle');
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`);
  });

  it('still runs the 3D check for normal small shipments', () => {
    const res = analyzeVehicleRecommendation({
      actualWeightKg: 500,
      items: [{ cargo_name: 'Thùng', cargo_type: 'GENERAL', package_count: 10, weight: 50, length_cm: 60, width_cm: 40, height_cm: 40 }],
      customerRequestedVehicle: 'TRUCK_2.5T'
    });
    assert.ok(res.recommendedSpec.maxPayloadKg >= 500);
  });
});
