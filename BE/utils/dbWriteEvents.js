// Phát sự kiện sau mỗi thao tác ghi qua Prisma (create/update/upsert/delete…), theo tên model.
// Dùng để làm mới cache trong bộ nhớ (vd: danh sách chuyến) mà không phải gọi tay ở mọi chỗ ghi.
// Không bắt được ghi bằng $executeRaw / $queryRaw.
const { EventEmitter } = require("events");

const emitter = new EventEmitter();
emitter.setMaxListeners(50);

const WRITE_OPERATION = /^(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)$/;

const isWriteOperation = (operation) => WRITE_OPERATION.test(String(operation || ""));

const emitModelWrite = (model, operation) => {
  try {
    emitter.emit("write", { model, operation });
  } catch (err) {
    console.warn("[dbWriteEvents] listener error:", err.message);
  }
};

const onModelWrite = (listener) => {
  emitter.on("write", listener);
  return () => emitter.off("write", listener);
};

module.exports = { isWriteOperation, emitModelWrite, onModelWrite };
