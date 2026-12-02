const notificationService = require('../services/notificationService');

const getNotifications = async (req, res) => {
  try {
    const limit = parseInt(req.query?.limit, 10) || 40;
    const result = await notificationService.getUserNotifications(req.user.id, { limit });
    return res.json(result);
  } catch (error) {
    console.error('dispatcherNotificationController.getNotifications error:', error);
    return res.status(error.statusCode || 500).json({ message: error.message || 'Lỗi tải thông báo' });
  }
};

const markNotificationRead = async (req, res) => {
  try {
    const result = await notificationService.markUserNotificationRead(req.user.id, req.params.id);
    return res.json(result);
  } catch (error) {
    console.error('dispatcherNotificationController.markNotificationRead error:', error);
    return res.status(error.statusCode || 500).json({ message: error.message || 'Lỗi cập nhật thông báo' });
  }
};

const markAllNotificationsRead = async (req, res) => {
  try {
    const result = await notificationService.markAllUserNotificationsRead(req.user.id);
    return res.json(result);
  } catch (error) {
    console.error('dispatcherNotificationController.markAllNotificationsRead error:', error);
    return res.status(error.statusCode || 500).json({ message: error.message || 'Lỗi cập nhật thông báo' });
  }
};

module.exports = {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
};
