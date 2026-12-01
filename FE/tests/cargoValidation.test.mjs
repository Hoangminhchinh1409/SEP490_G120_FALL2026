import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCargoItem,
  validateCargoItems,
  clearCargoFieldError
} from '../src/components/home/consultation/cargoValidation.js';

const valid = { id: 1, cargo_name: 'Linh kiện', cargo_type: 'GENERAL', weight: 100 };

describe('validateCargoItem', () => {
  it('accepts a minimal valid item', () => {
    assert.deepEqual(validateCargoItem(valid), {});
  });

  it('flags required fields on an empty item', () => {
    const errs = validateCargoItem({ id: 1, cargo_name: '   ' });
    assert.deepEqual(Object.keys(errs).sort(), ['cargo_name', 'cargo_type', 'weight']);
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
    assert.equal(validateCargoItem({ ...valid, declared_value: 0 }).declared_value, undefined);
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
