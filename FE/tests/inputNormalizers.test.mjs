import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhoneInput,
  normalizeTaxCode,
  sanitizeNumericText,
  formatThousands
} from '../src/components/home/consultation/inputNormalizers.js';

describe('sanitizeNumericText', () => {
  it('drops letters and symbols from integer fields', () => {
    assert.equal(sanitizeNumericText('12abc3', { max: 10000 }), '123');
    assert.equal(sanitizeNumericText('abc', { max: 10000 }), '');
    assert.equal(sanitizeNumericText('-5', { max: 10000 }), '5');
    assert.equal(sanitizeNumericText('1e5', { max: 10000 }), '15');
  });

  it('never lets the value exceed max, however many digits are typed or pasted', () => {
    assert.equal(sanitizeNumericText('10001', { max: 10000 }), '10000');
    assert.equal(sanitizeNumericText('99999999999999999999', { max: 10000 }), '10000');
    assert.equal(sanitizeNumericText('9999', { max: 10000 }), '9999');
  });

  it('strips leading zeros', () => {
    assert.equal(sanitizeNumericText('007', { max: 100 }), '7');
    assert.equal(sanitizeNumericText('0', { max: 100 }), '0');
  });

  it('handles decimals with "." or "," and limits fraction digits', () => {
    assert.equal(sanitizeNumericText('12,5', { decimals: 2, max: 4000 }), '12.5');
    assert.equal(sanitizeNumericText('12.345', { decimals: 2, max: 4000 }), '12.34');
    assert.equal(sanitizeNumericText('1.2.3', { decimals: 2, max: 4000 }), '1.23');
    assert.equal(sanitizeNumericText('.5', { decimals: 1, max: 4000 }), '0.5');
    assert.equal(sanitizeNumericText('12.', { decimals: 2, max: 4000 }), '12.');
    assert.equal(sanitizeNumericText('4000.5', { decimals: 2, max: 4000 }), '4000');
    assert.equal(sanitizeNumericText('1a2.b5kg', { decimals: 2, max: 4000 }), '12.5');
  });

  it('formats thousands with dots for the declared value', () => {
    assert.equal(formatThousands('100000000'), '100.000.000');
    assert.equal(formatThousands('999'), '999');
    assert.equal(formatThousands(''), '');
  });
});

describe('normalizePhoneInput', () => {
  it('drops letters and symbols while typing', () => {
    assert.equal(normalizePhoneInput('09a8b8'), '0988');
    assert.equal(normalizePhoneInput('abc'), '');
  });

  it('cleans pasted numbers with spaces, dots or dashes and caps at 10 digits', () => {
    assert.equal(normalizePhoneInput('0988 123 456'), '0988123456');
    assert.equal(normalizePhoneInput('0988.123.456'), '0988123456');
    assert.equal(normalizePhoneInput('098812345678'), '0988123456');
  });

  it('converts +84 / 84 prefixes to a leading 0', () => {
    assert.equal(normalizePhoneInput('+84 988 123 456'), '0988123456');
    assert.equal(normalizePhoneInput('84988123456'), '0988123456');
  });

  it('leaves non-string values untouched', () => {
    assert.equal(normalizePhoneInput(undefined), undefined);
  });
});

describe('normalizeTaxCode', () => {
  it('keeps digits and a single branch dash', () => {
    assert.equal(normalizeTaxCode('MST: 0101 234 567'), '0101234567');
    assert.equal(normalizeTaxCode('0101234567--001'), '0101234567-001');
    assert.equal(normalizeTaxCode('01012345670019999'), '01012345670019');
  });
});
