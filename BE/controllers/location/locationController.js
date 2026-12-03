const prisma = require('../../config/prisma');
const locationService = require('../../services/locationService');
const { serializePrisma } = require('../../utils/prismaHelper');

/**
 * Location Controller — Nhóm chức năng Quản lý Địa điểm / Kho bãi
 * - Dispatcher: Xem danh sách, Thêm mới, Cập nhật, Xóa địa điểm (Geofence, tọa độ).
 * - Manager: Tra cứu danh sách địa điểm ở chế độ Chỉ đọc (Read-only).
 */

const getAllLocations = async (req, res) => {
  try {
    const alsOnly = req.query?.als_only === 'true' || req.query?.als_only === '1';
    const formattedLocations = alsOnly
      ? await locationService.getAlsWarehouses()
      : await locationService.getAllLocations();
    return res.json({ locations: formattedLocations });
  } catch (err) {
    console.error('getAllLocations error:', err);
    return res.status(500).json({ message: 'Lỗi tải danh sách địa điểm', error: err.message });
  }
};

const getPublicAlsWarehouses = async (req, res) => {
  try {
    const locations = await locationService.getAlsWarehouses();
    return res.json({ locations });
  } catch (err) {
    console.error('getPublicAlsWarehouses error:', err);
    return res.status(500).json({ message: 'Lỗi tải danh sách kho ALS công khai', error: err.message });
  }
};

const createLocation = async (req, res) => {
  try {
    const userId = req.user?.id || 3;
    const newLoc = await locationService.createLocation(req.body, userId);
    return res.status(201).json({ message: 'Thêm địa điểm thành công', location: newLoc });
  } catch (err) {
    console.error('createLocation error:', err);
    const statusCode = err.statusCode || (err.message.includes('bắt buộc') ? 400 : 500);
    return res.status(statusCode).json({ message: err.message || 'Lỗi thêm địa điểm' });
  }
};

const updateLocation = async (req, res) => {
  try {
    const { id } = req.params;
    const updated = await locationService.updateLocation(id, req.body);
    return res.json({ message: 'Cập nhật địa điểm thành công', location: updated });
  } catch (err) {
    console.error('updateLocation error:', err);
    const statusCode = err.statusCode || (err.message.includes('bắt buộc') ? 400 : 500);
    return res.status(statusCode).json({ message: err.message || 'Lỗi cập nhật địa điểm', error: err.message });
  }
};

const deleteLocation = async (req, res) => {
  try {
    const { id } = req.params;
    await locationService.deleteLocation(id);
    return res.json({ message: 'Đã xóa địa điểm thành công' });
  } catch (err) {
    console.error('deleteLocation error:', err);
    const statusCode = err.statusCode || (err.code === '23503' ? 400: 500);
    return res.status(statusCode).json({
      message: err.message || 'Lỗi xóa địa điểm',
      error: err
    });
  }
};

// Tra cứu Danh sách Địa điểm / Kho bãi Read-only cho Manager
const getLocations = async (req, res) => {
  try {
    const locations = await prisma.locations.findMany({
      orderBy: { id: 'asc' }
    });

    return res.json({
      locations: serializePrisma(locations || []),
      is_read_only: true
    });
  } catch (error) {
    console.error('getLocations Error:', error);
    return res.status(500).json({ message: 'Lỗi tra cứu địa điểm', error: error.message });
  }
};

module.exports = {
  getAllLocations,
  getPublicAlsWarehouses,
  createLocation,
  updateLocation,
  deleteLocation,
  getLocations
};

