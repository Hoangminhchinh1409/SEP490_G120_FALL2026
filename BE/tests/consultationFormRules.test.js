const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { validateConsultationOrderInput, validateDirectOrderInput } = require('../controllers/order/orderCreationHelper');

const base = {
  customer_name: 'Cong ty A', customer_phone: '0987654321', customer_email: 'a@example.com',
  receiver_name: 'Anh B', receiver_phone: '0912345678', shipping_direction: 'EXPORT',
  flight_datetime: '2099-12-20 18:00', pickup_location_id: 1, delivery_location_id: 2,
  items: [{ cargo_name: 'Linh kien', weight: 10, package_count: 5 }]
};
const run = (patch) => validateConsultationOrderInput({ ...base, ...patch });
const runItem = (patch) => run({ items: [{ ...base.items[0], ...patch }] });
const vnDay = (offset = 0) => new Date(Date.now() + offset * 86400000 + 7 * 3600000).toISOString().slice(0, 10);

describe('Form đăng ký tư vấn: thông tin khách hàng', () => {
  it('tên khách hàng / người nhận phải có chữ cái', () => {
    for (const name of ['@@@ 123 !!!', '12345', '---', 'A1']) {
      assert.match(run({ customer_name: name }).error || '', /Tên khách hàng/, name);
      assert.match(run({ receiver_name: name }).error || '', /Tên người nhận/, name);
    }
    assert.equal(run({ customer_name: 'Công ty TNHH ADTEK 2' }).error, undefined);
    assert.equal(run({ receiver_name: 'Lê An' }).error, undefined);
  });
});

describe('Form đăng ký tư vấn: ngày lấy hàng', () => {
  it('không nhận ngày lấy hàng trong quá khứ, hôm nay vẫn được', () => {
    assert.match(run({ required_pickup_date: '2020-01-01' }).error || '', /quá khứ/);
    assert.match(run({ required_pickup_date: vnDay(-1) }).error || '', /quá khứ/);
    assert.equal(run({ required_pickup_date: vnDay(0) }).error, undefined);
  });
});

describe('Form đăng ký tư vấn: kích thước', () => {
  it('mỗi chiều phải từ 1 cm', () => {
    assert.match(runItem({ length_cm: 0.01, width_cm: 40, height_cm: 30 }).error || '', /từ 1 đến/);
    assert.match(runItem({ length_cm: 50, width_cm: 0.5, height_cm: 30 }).error || '', /từ 1 đến/);
    assert.equal(runItem({ length_cm: 1, width_cm: 1, height_cm: 1 }).error, undefined);
  });
});

describe('Hàng nguy hiểm bị chặn kể cả khi gõ không dấu', () => {
  for (const name of ['thuoc no cong nghiep', 'Xăng A95 đóng phuy', 'XANG A95', 'dầu diesel', 'dau hoa thap sang', 'bình gas 12kg', 'khí LPG', 'hoa chat doc hai', 'Chất dễ cháy', 'phao hoa tet', 'Petrol drum']) {
    it(`chặn "${name}"`, () => {
      assert.match(runItem({ cargo_name: name }).error || '', /hàng nguy hiểm/);
    });
  }
  for (const name of ['Dầu ăn Neptune', 'Đậu đỏ', 'Nước ngọt có gas', 'Viên uống folic acid', 'Pháo sáng giả trang trí', 'Thuốc tây', 'Linh kiện điện tử', 'Gạo ST25', 'Bàn ghế gỗ']) {
    it(`không chặn nhầm "${name}"`, () => {
      assert.equal(runItem({ cargo_name: name }).error, undefined);
    });
  }
  it('đơn điều phối viên tạo cũng chặn bản không dấu', () => {
    const res = validateDirectOrderInput({ customer_name: 'Cong ty A', cargo_name: 'xang dau', items: [{ cargo_name: 'xang dau' }] });
    assert.match(res.error || '', /hàng nguy hiểm/);
  });
});

describe('FE và BE dùng cùng giới hạn hàng hóa', () => {
  let fe;
  before(async () => {
    fe = await import(pathToFileURL(path.join(__dirname, '../../FE/src/components/home/consultation/cargoValidation.js')).href);
  });

  const feItem = (patch) => ({ id: 1, cargo_name: 'Linh kien', cargo_type: 'GENERAL', weight: 10, package_count: 5, ...patch });
  const agree = (patch, feKey) => {
    const feBad = Boolean(fe.validateCargoItem(feItem(patch))[feKey]);
    const beBad = Boolean(runItem(patch).error);
    assert.equal(feBad, beBad, `FE ${feBad ? 'từ chối' : 'chấp nhận'} còn BE ${beBad ? 'từ chối' : 'chấp nhận'}: ${JSON.stringify(patch)}`);
  };

  it('kích thước Dài / Rộng / Cao', () => {
    for (const [l, w, h] of [[1200, 200, 200], [1201, 200, 200], [100, 245, 200], [100, 246, 200], [100, 1000, 200], [100, 200, 260], [100, 200, 261], [100, 200, 1000], [0.01, 50, 50], [1, 1, 1]]) {
      agree({ length_cm: l, width_cm: w, height_cm: h }, 'dimensions');
    }
  });

  it('giá trị khai báo', () => {
    for (const v of [50000, 99999, 100000, 100000000000, 100000000001, 1000000000000, 150000.5]) {
      agree({ declared_value: v }, 'declared_value');
    }
  });

  it('tên hàng nguy hiểm', () => {
    for (const name of ['thuoc no cong nghiep', 'Xăng A95 đóng phuy', 'Dầu ăn', 'Linh kiện']) {
      agree({ cargo_name: name }, 'cargo_name');
    }
  });
});
