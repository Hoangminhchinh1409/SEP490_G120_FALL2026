const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../config/prisma');
const staffAccountModel = require('../models/staffAccountModel');
const notificationModel = require('../models/notificationModel');
const orderHelperService = require('../services/orderHelperService');
const cloudinaryService = require('../services/cloudinaryService');

const restorers = [];
const stub = (obj, prop, replacement) => {
  const original = obj[prop];
  obj[prop] = replacement;
  restorers.push(() => {
    obj[prop] = original;
  });
};
// Các controller lấy hàm phụ lúc nạp module
stub(orderHelperService, 'saveOrderMeta', async () => ({}));
stub(orderHelperService, 'recordOrderStatusHistory', async () => ({}));
const staffAccountService = require('../services/staffAccountService');
const { validateDirectUploadPayload } = require('../controllers/upload/uploadController');
const { customerUploadContractFile } = require('../controllers/order/orderContractInvoiceController');
restorers.length = 0;

const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const PDF = `data:application/pdf;base64,${b64('%PDF-1.7\n1 0 obj\n')}`;
const PNG = `data:image/png;base64,${b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])}`;
const EXE_AS_PDF = `data:application/pdf;base64,${b64('MZ\x90\x00\x03\x00\x00\x00This program cannot be run in DOS mode')}`;
const EXE = `data:application/x-msdownload;base64,${b64('MZ\x90\x00\x03')}`;
const DOCX = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${b64([0x50, 0x4b, 0x03, 0x04, 0x14, 0])}`;

let transferred;
beforeEach(() => {
  transferred = null;
  stub(staffAccountModel, 'findStaffAccountById', async (id) => (
    Number(id) === 1 ? { id: 1n, role_id: 3, status: 'ACTIVE', full_name: 'ĐPV A' } : { id: 2n, role_id: 3, status: 'ACTIVE', full_name: 'ĐPV B' }
  ));
  stub(staffAccountModel, 'findActiveOrdersForDispatcher', async () => [{ id: 11 }, { id: 12 }]);
  stub(staffAccountModel, 'reassignOrdersTransaction', async ({ orderIds }) => {
    transferred = orderIds;
    return orderIds.map((id) => ({ id, order_code: `NEX-${id}` }));
  });
  stub(staffAccountService, 'getAccountLockCheck', async () => ({ can_lock: true }));
  stub(notificationModel, 'createSystemNotification', async () => ({}));
});
afterEach(() => {
  while (restorers.length > 0) restorers.pop()();
});

const reassign = (body) => staffAccountService.reassignDispatcherOrdersBeforeLock(1, { newDispatcherId: 2, managerId: 9, ...body });
const rejects400 = (fn, pattern) => assert.rejects(fn, (err) => {
  assert.equal(err.statusCode, 400, err.message);
  if (pattern) assert.match(err.message, pattern);
  return true;
});

describe('Bàn giao đơn trước khi khoá tài khoản Điều phối', () => {
  it('bắt buộc nhập lý do, không tự điền lý do mặc định', async () => {
    for (const reason of ['', '   ', undefined, null, 12345]) {
      await rejects400(() => reassign({ orderIds: [11], reason }), /lý do/i);
    }
    assert.equal(transferred, null);
  });

  it('danh sách mã đơn rác không bị hiểu là chuyển tất cả', async () => {
    for (const orderIds of [['abc'], [11, 'abc'], [0], [-1], [1.5], 'abc', []]) {
      await rejects400(() => reassign({ orderIds, reason: 'Nghỉ việc' }), /đơn/i);
    }
    assert.equal(transferred, null);
  });

  it('chuyển đúng các đơn đã chọn; không gửi danh sách thì chuyển toàn bộ đơn đang xử lý', async () => {
    await reassign({ orderIds: [11], reason: 'Nghỉ việc' });
    assert.deepEqual(transferred, [11]);
    await reassign({ reason: 'Nghỉ việc' });
    assert.deepEqual(transferred, [11, 12]);
  });
});

describe('Tải tệp lên: kiểm tra nội dung tệp', () => {
  it('tệp EXE giả khai là PDF bị từ chối', () => {
    assert.equal(validateDirectUploadPayload(EXE_AS_PDF).valid, false);
    assert.equal(validateDirectUploadPayload(`data:image/png;base64,${b64('MZ\x90')}`).valid, false);
    assert.equal(validateDirectUploadPayload(`data:image/jpeg;base64,${b64('%PDF-1.4')}`).valid, false);
  });

  it('tệp thật đúng loại vẫn được nhận', () => {
    for (const ok of [PDF, PNG, DOCX, `data:image/jpeg;base64,${b64([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])}`]) {
      assert.equal(validateDirectUploadPayload(ok).valid, true, ok.slice(0, 40));
    }
  });
});

describe('Khách tải hợp đồng đã ký', () => {
  let saved;
  const order = { id: 9n, order_code: 'NEX-9', status: 'CONFIRMED', is_closed: false, source: 'WEB', document_status: 'Pending', agreed_price: 0n, order_notes: [], signed_order_contract_file: null };
  beforeEach(() => {
    saved = [];
    stub(prisma.orders, 'findFirst', async () => ({ ...order }));
    stub(prisma.orders, 'update', async ({ data }) => {
      saved.push(data);
      return { ...order, ...data };
    });
    stub(cloudinaryService, 'uploadDataUriIfNeeded', async (v) => (String(v).startsWith('data:') ? 'https://res.cloudinary.com/demo/raw/upload/contract.pdf' : v));
  });
  const upload = async (body) => {
    const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    await customerUploadContractFile({ params: { token: 'T'.repeat(43) }, body }, res);
    return res;
  };

  it('chỉ có tên tệp, không có nội dung thì báo 400', async () => {
    const r = await upload({ file_name: 'a.pdf' });
    assert.equal(r.statusCode, 400, JSON.stringify(r.body));
    assert.equal(saved.length, 0);
  });

  it('nội dung là tệp EXE bị từ chối', async () => {
    for (const file_data of [EXE, EXE_AS_PDF]) {
      const r = await upload({ file_name: 'a.pdf', file_data });
      assert.equal(r.statusCode, 400, JSON.stringify(r.body));
    }
    assert.equal(saved.length, 0);
  });

  it('link hợp đồng phải là tệp đã tải lên hệ thống', async () => {
    for (const file_url of ['javascript:alert(1)', 'https://evil.example/a.pdf', 'http://res.cloudinary.com/demo/raw/upload/a.pdf']) {
      const r = await upload({ file_name: 'a.pdf', file_url });
      assert.equal(r.statusCode, 400, file_url);
    }
    assert.equal(saved.length, 0);
  });

  it('tệp PDF thật hoặc link đã tải lên thì lưu được', async () => {
    assert.equal((await upload({ file_name: 'hop-dong.pdf', file_data: PDF })).statusCode, 200);
    assert.equal((await upload({ file_name: 'hop-dong.pdf', file_data: 'https://res.cloudinary.com/demo/raw/upload/hd.pdf', file_url: 'https://res.cloudinary.com/demo/raw/upload/hd.pdf' })).statusCode, 200);
    assert.equal(saved.length, 2);
  });
});
