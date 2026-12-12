import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCargoItem,
  validateCargoItems,
  clearCargoFieldError,
  clampPackageCount,
  getItemUnit,
  summarizeQuantitiesByUnit
} from '../src/components/home/consultation/cargoValidation.js';

describe('units shown to the customer', () => {
  it('uses the chosen unit, else Chuyến for bulk cargo and Kiện otherwise', () => {
    assert.equal(getItemUnit({ package_unit: 'Thùng' }), 'Thùng');
    assert.equal(getItemUnit({ cargo_type: 'BULK' }), 'Chuyến');
    assert.equal(getItemUnit({ cargo_type: 'GENERAL', package_unit: '' }), 'Kiện');
  });

  it('sums quantities per unit instead of calling everything "kiện"', () => {
    const items = [
      { package_unit: 'Thùng', package_count: 10 },
      { package_unit: 'Pallet', package_count: 3 },
      { package_unit: 'Thùng', package_count: 2 },
      { package_count: null }
    ];
    assert.equal(summarizeQuantitiesByUnit(items), '12 thùng, 3 pallet, 1 kiện');
  });

  it('shows the unit in the per-unit weight error', () => {
    const errs = validateCargoItem({ id: 1, cargo_name: 'Hàng A', cargo_type: 'GENERAL', package_unit: 'Bao', weight: 30001 }); // tối đa 30.000 kg/đơn vị
    assert.match(errs.weight, /kg\/bao/);
  });
});

const valid = { id: 1, cargo_name: 'Linh kiện', cargo_type: 'GENERAL', weight: 100 };

describe('validateCargoItem', () => {
  it('accepts a minimal valid item', () => {
    assert.deepEqual(validateCargoItem(valid), {});
  });

  it('flags required fields on an empty item', () => {
    const errs = validateCargoItem({ id: 1, cargo_name: '   ' });
    assert.deepEqual(Object.keys(errs).sort(), ['cargo_name', 'cargo_type', 'weight']);
  });

  it('caps huge quantities and unit weight, and only accepts listed units', () => {
    assert.match(validateCargoItem({ ...valid, package_count: 999999999 }).package_count, /Tối đa 10\.000/);
    assert.equal(validateCargoItem({ ...valid, package_count: 10000 }).package_count, undefined);
    assert.ok(validateCargoItem({ ...valid, weight: 30001 }).weight);
    assert.equal(validateCargoItem({ ...valid, weight: 30000 }).weight, undefined);
    assert.ok(validateCargoItem({ ...valid, package_unit: 'Tấn' }).package_unit);
    assert.equal(validateCargoItem({ ...valid, package_unit: 'Thùng' }).package_unit, undefined);
  });

  it('clamps package count used for calculations', () => {
    assert.equal(clampPackageCount(999999999), 10000);
    assert.equal(clampPackageCount(1e300), 10000);
    assert.equal(clampPackageCount(null), 1);
    assert.equal(clampPackageCount('abc'), 1);
    assert.equal(clampPackageCount(25), 25);
  });

  it('checks lengths, quantity and weight', () => {
    assert.ok(validateCargoItem({ ...valid, cargo_name: 'x'.repeat(256) }).cargo_name);
    assert.ok(validateCargoItem({ ...valid, package_unit: 'u'.repeat(51) }).package_unit);
    assert.ok(validateCargoItem({ ...valid, package_count: 1.5 }).package_count);
    assert.ok(validateCargoItem({ ...valid, package_count: 0 }).package_count);
    assert.ok(validateCargoItem({ ...valid, weight: 0 }).weight);
  });

  it('requires all three dimensions or none, within range, except for bulk cargo', () => {
    assert.ok(validateCargoItem({ ...valid, length_cm: 50, width_cm: 40 }).dimensions);
    assert.ok(validateCargoItem({ ...valid, length_cm: 50, width_cm: 40, height_cm: 100000 }).dimensions);
    assert.equal(validateCargoItem({ ...valid, length_cm: 50, width_cm: 40, height_cm: 30 }).dimensions, undefined);
    assert.equal(validateCargoItem({ ...valid, cargo_type: 'BULK', length_cm: 50 }).dimensions, undefined);
  });

  it('bounds the declared value', () => {
    assert.ok(validateCargoItem({ ...valid, declared_value: -1 }).declared_value);
    assert.ok(validateCargoItem({ ...valid, declared_value: 1e13 }).declared_value);
    // Tối thiểu 100.000 đ (hoặc để trống), khớp máy chủ
    assert.ok(validateCargoItem({ ...valid, declared_value: 0 }).declared_value);
    assert.ok(validateCargoItem({ ...valid, declared_value: 50000 }).declared_value);
    assert.equal(validateCargoItem({ ...valid, declared_value: 100000 }).declared_value, undefined);
    assert.equal(validateCargoItem({ ...valid, declared_value: '' }).declared_value, undefined);
  });

  it('limits each dimension like the truck body and blocks dangerous goods without accents', () => {
    const box = (l, w, h) => validateCargoItem({ ...valid, length_cm: l, width_cm: w, height_cm: h }).dimensions;
    assert.equal(box(1200, 245, 260), undefined);
    assert.ok(box(100, 246, 100));
    assert.ok(box(100, 100, 261));
    assert.ok(box(0.01, 50, 50));
    assert.match(validateCargoItem({ ...valid, cargo_name: 'thuoc no cong nghiep' }).cargo_name, /hàng nguy hiểm/);
    assert.match(validateCargoItem({ ...valid, cargo_name: 'Xăng A95 đóng phuy' }).cargo_name, /hàng nguy hiểm/);
    assert.equal(validateCargoItem({ ...valid, cargo_name: 'Đậu đỏ' }).cargo_name, undefined);
  });
});

describe('validateCargoItems / clearCargoFieldError', () => {
  it('keys errors by item id and omits valid items', () => {
    const res = validateCargoItems([valid, { ...valid, id: 2, weight: null }]);
    assert.deepEqual(Object.keys(res), ['2']);
    assert.ok(res[2].weight);
  });

  it('clears one field and drops the item once it has no errors left', () => {
    const errors = { 2: { weight: 'x', dimensions: 'y' } };
    const afterWeight = clearCargoFieldError(errors, 2, 'weight');
    assert.deepEqual(afterWeight, { 2: { dimensions: 'y' } });
    assert.deepEqual(clearCargoFieldError(afterWeight, 2, 'height_cm'), {});
    assert.equal(clearCargoFieldError(errors, 3, 'weight'), errors);
  });
});
