import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkAddressLocated,
  markAddressVerified,
  markAddressUnverified,
  markAddressLookupFailed,
  clearAddressVerification
} from '../src/utils/addressValidation.js';

const ADDR = 'Số 12 Đường Trần Phú, Phường Hà Đông, Thành phố Hà Nội';

describe('checkAddressLocated', () => {
  it('accepts an address that has coordinates', () => {
    clearAddressVerification(ADDR);
    assert.deepEqual(checkAddressLocated(ADDR, { lat: 20.97, lng: 105.78 }), { ok: true, located: true, reason: '' });
  });

  it('blocks while the address has not been located yet', () => {
    clearAddressVerification(ADDR);
    const res = checkAddressLocated(ADDR, null);
    assert.equal(res.ok, false);
    assert.match(res.reason, /chưa được định vị/);
  });

  it('blocks an address VietMap could not find, with its reason', () => {
    markAddressUnverified(ADDR, 'Không tìm thấy');
    assert.deepEqual(checkAddressLocated(ADDR, null), { ok: false, located: false, reason: 'Không tìm thấy' });
  });

  it('lets the order through unlocated when VietMap is down', () => {
    markAddressLookupFailed(ADDR);
    assert.deepEqual(checkAddressLocated(ADDR, null), { ok: true, located: false, reason: '' });
  });

  it('does not trust a verified flag without coordinates in the form state', () => {
    markAddressVerified(ADDR, 20.97, 105.78);
    assert.equal(checkAddressLocated(ADDR, null).ok, false);
    assert.equal(checkAddressLocated(ADDR, { lat: 0, lng: 0 }).ok, false);
  });
});
