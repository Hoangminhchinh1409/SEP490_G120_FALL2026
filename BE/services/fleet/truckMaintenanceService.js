const truckMaintenanceModel = require('../../models/truckMaintenanceModel');

const MAX_ODOMETER_KM = 5000000;
const MIN_INTERVAL_KM = 1000;
const MAX_INTERVAL_KM = 100000;

const createError = (message, status = 400) => {
  const err = new Error(message);
  err.status = status;
  err.statusCode = status;
  err.isClientError = true;
  return err;
};

const toInt = (v) => (v === null || v === undefined ? null : Math.round(Number(v)));

// Ngày theo giờ Việt Nam (YYYY-MM-DD) của một thời điểm
const toGmt7DateStr = (instant) => new Date(new Date(instant).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);

const todayGmt7 = () => toGmt7DateStr(Date.now());

// Ngày có thật trên lịch: JS tự đổi 31/11 thành 01/12 nên phải so ngược lại với chuỗi gốc
const isRealDate = (dateStr) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
};

const toDateStr = (d) => {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  // Cột DATE do pg trả về là Date lúc 00:00 giờ máy chủ
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/** Ngưỡng "sắp đến kỳ": 10% chu kỳ, tối thiểu 500 km */
const dueSoonThreshold = (intervalKm) => Math.max(500, Math.round(intervalKm * 0.1));

/**
 * Chuyển một dòng dữ liệu thô sang thông tin bảo dưỡng hiển thị.
 * maintenance_status: NO_ODOMETER | NO_HISTORY | OK | DUE_SOON | OVERDUE
 */
const buildMaintenanceInfo = (row, truckStatus) => {
  const intervalKm = toInt(row.maintenance_interval_km) || 10000;
  const baseOdo = toInt(row.odometer_km);
  const currentOdo = baseOdo === null ? null : baseOdo + Math.round(Number(row.km_since_reading || 0));
  const lastKm = toInt(row.last_maintenance_km);
  const nextKm = lastKm === null ? null : lastKm + intervalKm;
  const kmUntil = nextKm !== null && currentOdo !== null ? nextKm - currentOdo : null;

  let status = 'OK';
  if (currentOdo === null) status = 'NO_ODOMETER';
  else if (lastKm === null) status = 'NO_HISTORY';
  else if (kmUntil <= 0) status = 'OVERDUE';
  else if (kmUntil <= dueSoonThreshold(intervalKm)) status = 'DUE_SOON';

  const inShop = String(truckStatus || '').toUpperCase() === 'MAINTENANCE';
  const startedAt = inShop && row.maintenance_started_at ? new Date(row.maintenance_started_at) : null;
  const downtimeHours = startedAt ? Math.max(0, Math.floor((Date.now() - startedAt.getTime()) / 3600000)) : null;

  return {
    current_odometer_km: currentOdo,
    odometer_km: baseOdo,
    odometer_recorded_at: row.odometer_recorded_at ? new Date(row.odometer_recorded_at).toISOString() : null,
    maintenance_interval_km: intervalKm,
    last_maintenance_km: lastKm,
    last_maintenance_at: toDateStr(row.last_maintenance_at),
    next_maintenance_km: nextKm,
    km_until_maintenance: kmUntil,
    maintenance_status: status,
    maintenance_started_at: startedAt ? startedAt.toISOString() : null,
    downtime_hours: downtimeHours
  };
};

/**
 * Trả về Map<truckId(string), maintenanceInfo>.
 * Nếu cơ sở dữ liệu chưa có cột bảo dưỡng (chưa chạy migration) thì trả Map rỗng để màn hình đội xe vẫn hoạt động.
 */
const getMaintenanceMap = async (statusById = new Map()) => {
  try {
    const rows = await truckMaintenanceModel.findMaintenanceSnapshots();
    const map = new Map();
    rows.forEach((r) => map.set(String(r.id), buildMaintenanceInfo(r, statusById.get(String(r.id)))));
    return map;
  } catch (err) {
    if (err?.code === '42703') {
      console.warn('[truckMaintenance] Thiếu cột bảo dưỡng — hãy chạy migrations/20261202_add_truck_maintenance_tracking.sql');
      return new Map();
    }
    throw err;
  }
};

const parseOdometer = (value, label) => {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > MAX_ODOMETER_KM) {
    throw createError(`${label} phải là số nguyên từ 0 đến ${MAX_ODOMETER_KM.toLocaleString('vi-VN')} km.`);
  }
  return num;
};

const parseInterval = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < MIN_INTERVAL_KM || num > MAX_INTERVAL_KM) {
    throw createError(
      `Chu kỳ bảo dưỡng phải từ ${MIN_INTERVAL_KM.toLocaleString('vi-VN')} đến ${MAX_INTERVAL_KM.toLocaleString('vi-VN')} km.`
    );
  }
  return num;
};

const loadTruckOrThrow = async (truckId) => {
  const truck = await truckMaintenanceModel.findTruckBasics(truckId);
  if (!truck) throw createError('Không tìm thấy xe tải.', 404);
  return truck;
};

/** Cập nhật số ODO đọc trên đồng hồ và chu kỳ bảo dưỡng */
const updateOdometer = async (truckId, body = {}) => {
  const truck = await loadTruckOrThrow(truckId);
  const odometerKm = parseOdometer(body.odometer_km, 'Số km trên đồng hồ');
  const intervalKm = parseInterval(body.maintenance_interval_km);
  if (odometerKm === null && intervalKm === null) {
    throw createError('Vui lòng nhập số km trên đồng hồ hoặc chu kỳ bảo dưỡng.');
  }

  if (odometerKm !== null) {
    const snap = await truckMaintenanceModel.findMaintenanceSnapshotById(truckId);
    const lastKm = toInt(snap?.last_maintenance_km);
    if (lastKm !== null && odometerKm < lastKm) {
      throw createError(
        `Số km (${odometerKm.toLocaleString('vi-VN')}) không được nhỏ hơn số km lúc bảo dưỡng gần nhất (${lastKm.toLocaleString('vi-VN')} km).`
      );
    }
    // So với số đã nhập, không so với số ước tính (đã cộng quãng đường chuyến) vì ước tính có thể cao hơn đồng hồ thật
    const readingKm = toInt(snap?.odometer_km);
    if (readingKm !== null && odometerKm < readingKm) {
      throw createError(
        `Số km (${odometerKm.toLocaleString('vi-VN')}) không được nhỏ hơn số km đã nhập gần nhất (${readingKm.toLocaleString('vi-VN')} km).`
      );
    }
  }

  await truckMaintenanceModel.updateOdometerSettings(truckId, { odometerKm, intervalKm });
  return { message: `Đã cập nhật số km của xe ${truck.plate_number}.` };
};

/** Ghi nhận một lần bảo dưỡng đã làm xong */
const recordMaintenance = async (truckId, body = {}) => {
  const truck = await loadTruckOrThrow(truckId);
  const odometerKm = parseOdometer(body.odometer_km, 'Số km lúc bảo dưỡng');
  if (odometerKm === null) throw createError('Vui lòng nhập số km trên đồng hồ lúc bảo dưỡng.');

  const performedAt = typeof body.performed_at === 'string' ? body.performed_at.slice(0, 10) : '';
  if (!isRealDate(performedAt)) {
    throw createError('Ngày bảo dưỡng không hợp lệ.');
  }
  if (performedAt > todayGmt7()) throw createError('Ngày bảo dưỡng không được ở tương lai.');

  const lastAt = toDateStr(truck.last_maintenance_at);
  if (lastAt && performedAt < lastAt) {
    throw createError(`Ngày bảo dưỡng không được trước lần bảo dưỡng gần nhất (${lastAt.split('-').reverse().join('/')}).`);
  }

  const snap = await truckMaintenanceModel.findMaintenanceSnapshotById(truckId);
  const lastKm = toInt(snap?.last_maintenance_km);
  if (lastKm !== null && odometerKm < lastKm) {
    throw createError(
      `Số km lúc bảo dưỡng không được nhỏ hơn lần bảo dưỡng trước (${lastKm.toLocaleString('vi-VN')} km).`
    );
  }

  // Nhập bù lần bảo dưỡng diễn ra trước ngày nhập số km gần nhất: chỉ lưu lần bảo dưỡng, giữ số đồng hồ hiện tại
  const readingKm = toInt(snap?.odometer_km);
  const isBackdated =
    readingKm !== null &&
    Boolean(snap.odometer_recorded_at) &&
    performedAt < toGmt7DateStr(snap.odometer_recorded_at);
  if (readingKm !== null && !isBackdated && odometerKm < readingKm) {
    throw createError(
      `Số km lúc bảo dưỡng không được nhỏ hơn số km đã nhập gần nhất (${readingKm.toLocaleString('vi-VN')} km).`
    );
  }
  if (isBackdated && odometerKm > readingKm) {
    throw createError(
      `Số km lúc bảo dưỡng không được lớn hơn số km đã nhập sau đó (${readingKm.toLocaleString('vi-VN')} km).`
    );
  }

  const returnToService = Boolean(body.return_to_service);
  const inShop = String(truck.status || '').toUpperCase() === 'MAINTENANCE';
  if (returnToService && inShop) {
    const inspection = toDateStr(truck.inspection_expiry);
    if (inspection && inspection < todayGmt7()) {
      throw createError(
        `Xe ${truck.plate_number} đã hết hạn đăng kiểm nên không thể đưa về Sẵn sàng. Bỏ chọn "Đưa xe về Sẵn sàng" để chỉ lưu lần bảo dưỡng.`
      );
    }
  }

  const updated = await truckMaintenanceModel.recordMaintenance(truckId, {
    odometerKm,
    performedAt,
    returnToService,
    keepOdometer: isBackdated
  });
  const backToService = returnToService && inShop && String(updated?.status || '').toUpperCase() === 'AVAILABLE';
  return {
    message: backToService
      ? `Đã ghi nhận bảo dưỡng và đưa xe ${truck.plate_number} về Sẵn sàng.`
      : `Đã ghi nhận bảo dưỡng cho xe ${truck.plate_number}.`
  };
};

module.exports = {
  buildMaintenanceInfo,
  getMaintenanceMap,
  updateOdometer,
  recordMaintenance,
  dueSoonThreshold
};
