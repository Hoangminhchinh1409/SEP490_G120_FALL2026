const prisma = require('../config/prisma');
const { serializePrisma } = require('../utils/prismaHelper');
const { stripInternalTags } = require('../utils/notificationText');

const getUserNotifications = async (userId, { limit = 40 } = {}) => {
  const bigUserId = BigInt(Number(userId));
  const [rows, unreadCount] = await Promise.all([
    prisma.notifications.findMany({
      where: { user_account_id: bigUserId },
      orderBy: { created_time: 'desc' },
      take: Math.min(100, Math.max(1, Number(limit) || 40)),
    }),
    prisma.notifications.count({
      where: { user_account_id: bigUserId, read_time: null },
    }),
  ]);

  return {
    notifications: (serializePrisma(rows) || []).map((n) => ({ ...n, message: stripInternalTags(n.message) })),
    unreadCount,
  };
};

const markUserNotificationRead = async (userId, notificationId) => {
  const bigUserId = BigInt(Number(userId));
  const numId = Number(notificationId);
  if (!Number.isInteger(numId) || numId <= 0) {
    const err = new Error('Mã thông báo không hợp lệ');
    err.statusCode = 400;
    throw err;
  }

  await prisma.notifications.updateMany({
    where: { id: BigInt(numId), user_account_id: bigUserId, read_time: null },
    data: { read_time: new Date() },
  });

  return { success: true };
};

const markAllUserNotificationsRead = async (userId) => {
  const bigUserId = BigInt(Number(userId));
  await prisma.notifications.updateMany({
    where: { user_account_id: bigUserId, read_time: null },
    data: { read_time: new Date() },
  });

  return { success: true };
};

module.exports = {
  getUserNotifications,
  markUserNotificationRead,
  markAllUserNotificationsRead,
};
