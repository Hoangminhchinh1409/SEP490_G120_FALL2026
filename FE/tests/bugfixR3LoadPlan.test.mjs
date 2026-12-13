import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculate3DLoadPlan } from '../src/utils/loadPlanAlgorithm.js';
import { analyzeVehicleRecommendation } from '../src/data/dispatcherPresets.js';

describe('BUG-R3-019 (UTC-LP-010) hàng rời BULK chỉ đưa vào bulkCargos, không tạo block ảo', () => {
  it('trả về blocks = [] và bulkCargos.length = 1', () => {
    const plan = calculate3DLoadPlan([{ cargo_type: 'BULK', weight: 1000 }]);
    assert.deepEqual(plan.blocks, []);
    assert.equal(plan.bulkCargos.length, 1);
    assert.equal(plan.summary.totalWeight, 1000);
    assert.equal(plan.summary.packedWeight, 1000);
  });
});

describe('BUG-R3-020 (UTC-LP-013) không tự gán 200 kg mặc định khi thiếu trọng lượng', () => {
  it('trả về totalWeight = 0 và hasMissingWeight = true khi đơn không có weight', () => {
    const plan = calculate3DLoadPlan([
      { package_count: 1, length_cm: 100, width_cm: 80, height_cm: 80 }
    ]);
    assert.equal(plan.summary.totalWeight, 0);
    assert.equal(plan.summary.packedWeight, 0);
    assert.equal(plan.summary.hasMissingWeight, true);
    assert.equal(plan.blocks.length, 1);
  });

  it('cũng trả totalWeight = 0 và hasMissingWeight = true với items không có weight', () => {
    const plan = calculate3DLoadPlan([
      { items: [{ package_count: 1, length_cm: 100, width_cm: 80, height_cm: 80 }] }
    ]);
    assert.equal(plan.summary.totalWeight, 0);
    assert.equal(plan.summary.hasMissingWeight, true);
  });
});

describe('BUG-R3-017 & BUG-R3-018 (UTC-VH-013/018) xác nhận nghiệp vụ BR-12 và xếp hình học 3D', () => {
  it('BR-12: chọn xe theo trọng lượng thực tế (1000 kg -> TRUCK_1.25T), bỏ qua chargeableWeightKg', () => {
    const res = analyzeVehicleRecommendation({
      actualWeightKg: 1000,
      chargeableWeightKg: 2000,
      customerRequestedVehicle: 'TRUCK_1.25T'
    });
    assert.equal(res.effectiveWeightKg, 1000);
    assert.equal(res.recommendedVehicleKey, 'TRUCK_1.25T');
  });

  it('4 kiện lập phương 150x150x150 cm (13.5 m3, 100 kg) cần TRUCK_5T (620 cm) để xếp vừa 4 kiện', () => {
    const res = analyzeVehicleRecommendation({
      actualWeightKg: 100,
      items: [{ package_count: 4, length_cm: 150, width_cm: 150, height_cm: 150, weight: 25 }],
      customerRequestedVehicle: 'TRUCK_2.5T'
    });
    assert.equal(res.recommendedVehicleKey, 'TRUCK_5T');
    assert.equal(res.status, 'UNDER_CAPACITY');
  });
});
