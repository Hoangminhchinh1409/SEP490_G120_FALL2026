const { PrismaClient } = require('@prisma/client');
const { isWriteOperation, emitModelWrite } = require('../utils/dbWriteEvents');

// Báo cho các cache trong bộ nhớ (utils/dbWriteEvents) sau mỗi thao tác ghi thành công.
const withWriteEvents = (client) => client.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const result = await query(args);
        if (isWriteOperation(operation)) emitModelWrite(model, operation);
        return result;
      },
    },
  },
});

let prisma;

if (process.env.NODE_ENV === 'production') {
  prisma = withWriteEvents(new PrismaClient());
} else {
  if (!global.prisma) {
    global.prisma = withWriteEvents(new PrismaClient({
      log: ['warn', 'error'],
    }));
  }
  prisma = global.prisma;
}

module.exports = prisma;
