// Các lỗi validate đã sửa ngày 01/12 (sheet "Lỗi đã xác nhận"): giá cước, MSG31, biển số / kích thước thùng,
// nhận diện tỉnh, số chì, đăng ký ca MSG57. Không gọi DB thật: module phụ thuộc được stub trước khi nạp.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../config/prisma');
const { assertDeliveryAfterPickup } = require('../services/tripService');
const { detectProvinceFromAddress } = require('../services/orderHelperService');
const { normalizeTruckPlate, parseTruckBoxDimensionCm } = require('../controllers/fleet/fleetValidationHelper');

const makeRes = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.body = payload; return this; }
});

const freshRequire = (modPath) => {
  delete require.cache[require.resolve(modPath)];
  return require(modPath);
};

after(async () => { await prisma.$disconnect().catch(() => {}); });

describe('BUG-07/12/13 updateAgreedPrice', () => {
  const helper = require('../controllers/order/orderDocumentHelper');
  const origFind = helper.findOrderByIdentifier;
  let order = null;
  helper.findOrderByIdentifier = async () => order;
  const { updateAgreedPrice } = freshRequire('../controllers/order/orderDocumentController');
  after(() => { helper.findOrderByIdentifier = origFind; });

  const call = async (body) => {
    const res = makeRes();
    await updateAgreedPrice({ params: { id: '1' }, body, user: { id: 1, role_id: 3 } }, res);
    return res;
  };

  it('rejects non-numeric, fractional and non-positive prices before touching the order', async () => {
    order = null;
    for (const p of ['100abc', '1e6', '3500000.5', 0, -1000, '', null, '3.500.000']) {
      const res = await call({ agreed_price: p });
      assert.equal(res.statusCode, 400, `price ${JSON.stringify(p)}`);
    }
  });

  it('blocks price edits once cargo is picked up (MSG18, 409)', async () => {
    for (const status of ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED']) {
      order = { id: 1n, status, is_closed: false, cancellation_reason: null, meta: null };
      const res = await call({ agreed_price: 3500000 });
      assert.equal(res.statusCode, 409, status);
      assert.equal(res.body.code, 'MSG18');
    }
  });

  it('requires a reason when changing a price already quoted to the customer', async () => {
    order = { id: 1n, status: 'DRAFT', is_closed: false, cancellation_reason: null, agreed_price: 3500000n };
    const res = await call({ agreed_price: 3200000, adjustment_reason: '   ' });
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.code, 'MSG01');
  });
});

describe('BUG-01 public form 4.000 kg limit (BR-01, MSG52)', () => {
  const { validateConsultationOrderInput } = require('../controllers/order/orderCreationHelper');
  const base = {
    customer_name: 'TEST E2E Cong ty A', customer_phone: '0987654321', customer_email: 'a@example.com',
    receiver_name: 'Anh B', receiver_phone: '0912345678', shipping_direction: 'EXPORT',
    flight_datetime: '2099-12-20 18:00', pickup_location_id: 1, delivery_location_id: 2
  };
  const withItems = (items) => validateConsultationOrderInput({ ...base, items });

  it('accepts exactly 4.000 kg of actual weight across lines', () => {
    const res = withItems([
      { cargo_name: 'Linh kien', weight: 1250, package_count: 2 },
      { cargo_name: 'May moc', weight: 1500, package_count: 1 }
    ]);
    assert.equal(res.error, undefined, res.error);
    assert.equal(res.totalActualWeight, 4000);
  });

  it('rejects anything above 4.000 kg with MSG52', () => {
    const res = withItems([{ cargo_name: 'May moc', weight: 4000.5, package_count: 1 }]);
    assert.equal(res.code, 'MSG52');
    const res2 = withItems([{ cargo_name: 'Thep', weight: 2001, package_count: 2 }]);
    assert.equal(res2.code, 'MSG52');
  });
});

describe('BUG-09 MSG31 stop order', () => {
  it('rejects a drop-off placed before the pickup of the same order', () => {
    assert.throws(
      () => assertDeliveryAfterPickup([{ type: 'DROPOFF', order_id: 5 }, { type: 'PICKUP', order_id: 5 }]),
      (err) => err.code === 'MSG31' && err.statusCode === 400
    );
  });

  it('accepts valid orders, multi-order routes and stops without order id falling back to the main order', () => {
    assert.doesNotThrow(() => assertDeliveryAfterPickup([{ type: 'PICKUP', order_id: 5 }, { type: 'DROPOFF', order_id: 5 }]));
    assert.doesNotThrow(() => assertDeliveryAfterPickup([
      { type: 'PICKUP', order_id: 1 }, { type: 'PICKUP', order_id: 2 },
      { type: 'DROP-OFF', order_id: 2 }, { type: 'DROPOFF', order_id: 1 }
    ]));
    assert.throws(() => assertDeliveryAfterPickup([{ type: 'DROPOFF' }, { type: 'PICKUP' }], 9), /sau điểm lấy/);
  });
});

describe('BUG-06/15 truck plate and box dimensions', () => {
  it('accepts Vietnamese truck plates and normalises them', () => {
    assert.equal(normalizeTruckPlate(' 29c-458.99 '), '29C-458.99');
    assert.equal(normalizeTruckPlate('29C-45899'), '29C-45899');
    assert.equal(normalizeTruckPlate('29LD-123.45'), '29LD-123.45');
    assert.equal(normalizeTruckPlate('29C-1234'), '29C-1234');
  });

  it('rejects malformed plates', () => {
    for (const p of ['ABC', '29C-45899999', '', '   ', 'C29-458.99']) {
      assert.throws(() => normalizeTruckPlate(p), (err) => err.statusCode === 400, p);
    }
  });

  it('keeps box dimensions in cm and rejects metre / millimetre input', () => {
    assert.equal(parseTruckBoxDimensionCm(620, 'box_length'), 620);
    assert.equal(parseTruckBoxDimensionCm('210', 'box_width'), 210);
    for (const [v, k] of [[4.2, 'box_length'], [6200, 'box_length'], [1.9, 'box_width'], [2200, 'box_height'], [0, 'box_height']]) {
      assert.throws(() => parseTruckBoxDimensionCm(v, k), (err) => err.statusCode === 400, `${k}=${v}`);
    }
  });
});

describe('BUG-03/04 province detection', () => {
  it('reads the province from the address instead of defaulting to Hà Nội', () => {
    assert.equal(detectProvinceFromAddress('Hell Bull 2 Đường N2, Phường Thống Nhất, Thành phố Đồng Nai'), 'Đồng Nai');
    assert.equal(detectProvinceFromAddress('23 Đường Khu Phố 4-5, Thị Trấn Hóc Môn, Thành phố Hồ Chí Minh'), 'Hồ Chí Minh');
    assert.equal(detectProvinceFromAddress('KCN Bờ Trái Sông Đà, Phường Hòa Bình, Tỉnh Phú Thọ'), 'Phú Thọ');
    assert.equal(detectProvinceFromAddress('KCN Quế Võ, Bắc Ninh'), 'Bắc Ninh');
    assert.equal(detectProvinceFromAddress('Q.1, TP.HCM'), 'Hồ Chí Minh');
    assert.equal(detectProvinceFromAddress('12 Phố Hồ Giám, Phường Quốc Tử Giám, Thành phố Hà Nội'), 'Hà Nội');
    assert.equal(detectProvinceFromAddress('Số 5 ngõ 12 Trần Phú, Hà Đông'), 'Chưa xác định');
  });

  it('matches unaccented addresses on whole words only', () => {
    assert.equal(detectProvinceFromAddress('KCN Tien Son, Phuong Dong Nguyen, Bac Ninh'), 'Bắc Ninh');
    assert.equal(detectProvinceFromAddress('12 Cục Thuế, Ba Đình'), 'Chưa xác định');
    assert.equal(detectProvinceFromAddress('Xã Sơn Lâm, huyện X'), 'Chưa xác định');
    assert.equal(detectProvinceFromAddress('Thôn Xuân Giang, Sóc Sơn'), 'Chưa xác định');
  });
});

describe('BUG-14 seal number length', () => {
  it('reports a too-long seal number instead of truncating it', async () => {
    const driverModel = require('../models/driverModel');
    const origIdem = driverModel.checkIdempotency;
    driverModel.checkIdempotency = async () => false;
    try {
      const { recordPickup } = freshRequire('../services/driver/driverTripExecutionService');
      await assert.rejects(
        recordPickup(1, 1, 1, {
          cargo_photo_url: 'https://x/a.jpg', loaded_cargo_photo_url: 'https://x/b.jpg', seal_photo_url: 'https://x/c.jpg',
          seal_number: 'S'.repeat(35), loaded_packages: 2, loaded_weight: 100
        }),
        (err) => err.code === 'MSG02' && err.statusCode === 400
      );
      await assert.rejects(
        recordPickup(1, 1, 1, {
          cargo_photo_url: 'https://x/a.jpg', loaded_cargo_photo_url: 'https://x/b.jpg', seal_photo_url: 'https://x/c.jpg',
          seal_number: 12345, loaded_packages: 2, loaded_weight: 100
        }),
        (err) => err.code !== 'MSG13' && !(err instanceof TypeError),
        'numeric seal number must not crash with TypeError'
      );
    } finally {
      driverModel.checkIdempotency = origIdem;
    }
  });
});

describe('BUG-08 shift registration MSG57', () => {
  it('rejects registering the current week', async () => {
    const helper = require('../services/driver/driverHelper');
    const origProfile = helper.getMyProfile;
    helper.getMyProfile = async () => ({ id: 6n });
    try {
      const { registerShift } = freshRequire('../services/driver/driverShiftLeaveService');
      const today = helper.getNowGMT7Info().todayStr;
      await assert.rejects(
        registerShift(1, { week_start: today, shift_type: 'MORNING' }),
        (err) => err.code === 'MSG57' && /7 ngày/.test(err.message)
      );
    } finally {
      helper.getMyProfile = origProfile;
    }
  });
});
