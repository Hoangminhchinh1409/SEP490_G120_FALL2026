// Trang chi tiết chuyến công khai (/trips/{code}) chỉ mở được bằng link có chữ ký (gửi cho Group Zalo Ops),
// không tra cứu được bằng ID số hay mã chuyến đoán mò.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { signTripCode, verifyTripSignature, buildPublicTripUrl } = require('../utils/publicTripLink');
const tripService = require('../services/tripService');
const tripController = require('../controllers/trip/tripController');
const zaloService = require('../services/zaloService');

const makeRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.body = payload; return this; }
});

describe('Public trip link signature', () => {
  const restores = [];
  afterEach(() => { while (restores.length) restores.pop()(); });
  const stub = (obj, prop, val) => { const o = obj[prop]; obj[prop] = val; restores.push(() => { obj[prop] = o; }); };

  it('signs and verifies trip codes case-insensitively, rejects tampering', () => {
    const sig = signTripCode('TRIP-1229');
    assert.ok(sig.length >= 20);
    assert.equal(verifyTripSignature('TRIP-1229', sig), true);
    assert.equal(verifyTripSignature('trip-1229', sig), true);
    assert.equal(verifyTripSignature('TRIP-1230', sig), false);
    assert.equal(verifyTripSignature('TRIP-1229', ''), false);
    assert.equal(verifyTripSignature('TRIP-1229', undefined), false);
    assert.equal(verifyTripSignature('TRIP-1229', sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A')), false);
  });

  it('builds a URL carrying the signature', () => {
    const url = buildPublicTripUrl('https://nexlogvn.tech', 'TRIP-1229');
    assert.equal(url, `https://nexlogvn.tech/trips/TRIP-1229?sig=${signTripCode('TRIP-1229')}`);
  });

  it('getPublicTrip returns 404 without touching the DB when signature is missing/invalid or code is a numeric id', async () => {
    let called = 0;
    stub(tripService, 'getPublicTripByCode', async () => { called += 1; return { id: 1 }; });

    for (const [code, sig] of [['TRIP-1229', undefined], ['TRIP-1229', 'bad'], ['1', signTripCode('1')]]) {
      const res = makeRes();
      await tripController.getPublicTrip({ params: { code }, query: sig === undefined ? {} : { sig } }, res);
      assert.equal(res.statusCode, 404, `code=${code} sig=${sig}`);
    }
    assert.equal(called, 0);
  });

  it('getPublicTrip returns the trip for a valid signed link and hides internal error details', async () => {
    stub(tripService, 'getPublicTripByCode', async (code) => ({ trip_code: code }));
    const res = makeRes();
    await tripController.getPublicTrip({ params: { code: 'TRIP-1229' }, query: { sig: signTripCode('TRIP-1229') } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { trip: { trip_code: 'TRIP-1229' } });

    stub(tripService, 'getPublicTripByCode', async () => { throw new Error('connection refused at 10.0.0.5'); });
    const res2 = makeRes();
    await tripController.getPublicTrip({ params: { code: 'TRIP-1229' }, query: { sig: signTripCode('TRIP-1229') } }, res2);
    assert.equal(res2.statusCode, 500);
    assert.equal(JSON.stringify(res2.body).includes('10.0.0.5'), false);
  });

  it('Zalo ops message links to the signed public trip URL', () => {
    const msg = zaloService.formatTripMessage({ tripCode: 'TRIP-1229' });
    assert.ok(msg.includes(`/trips/TRIP-1229?sig=${signTripCode('TRIP-1229')}`));
  });
});
