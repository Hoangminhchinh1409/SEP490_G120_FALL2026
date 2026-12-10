const pool = require('../config/db');

/**
 * Số liệu bảo dưỡng của mọi xe chưa xóa.
 * km_since_reading = tổng quãng đường các chuyến đã hoàn thành của xe, kết thúc sau thời điểm ghi ODO.
 * Chuyến chưa có quãng đường thực tế thì lấy quãng đường kế hoạch.
 */
const findMaintenanceSnapshots = async () => {
  const { rows } = await pool.query(`
    SELECT
      t.id,
      t.odometer_km,
      t.odometer_recorded_at,
      t.maintenance_interval_km,
      t.last_maintenance_km,
      t.last_maintenance_at,
      t.maintenance_started_at,
      COALESCE(trip_km.km, 0) AS km_since_reading
    FROM trucks t
    LEFT JOIN LATERAL (
      SELECT SUM(COALESCE(tr.actual_distance, tr.planned_distance, 0)) AS km
      FROM trip_trucks tt
      JOIN trips tr ON tr.id = tt.trip_id
      WHERE tt.truck_id = t.id
        AND UPPER(tr.status) = 'COMPLETED'
        AND t.odometer_recorded_at IS NOT NULL
        AND COALESCE(tt.released_time, tr.updated_at) > t.odometer_recorded_at
    ) trip_km ON TRUE
    WHERE t.deleted_at IS NULL
  `);
  return rows;
};

const findMaintenanceSnapshotById = async (truckId) => {
  const rows = await findMaintenanceSnapshots();
  return rows.find((r) => String(r.id) === String(truckId)) || null;
};

const findTruckBasics = async (truckId) => {
  const { rows } = await pool.query(
    `SELECT id, plate_number, status, inspection_expiry, last_maintenance_at
     FROM trucks WHERE id = $1 AND deleted_at IS NULL`,
    [truckId]
  );
  return rows[0] || null;
};

/** Cập nhật số ODO hiện tại và/hoặc chu kỳ bảo dưỡng */
const updateOdometerSettings = async (truckId, { odometerKm, intervalKm }) => {
  const { rows } = await pool.query(
    `UPDATE trucks SET
       odometer_km = COALESCE($2::int, odometer_km),
       odometer_recorded_at = CASE WHEN $2::int IS NOT NULL THEN NOW() ELSE odometer_recorded_at END,
       maintenance_interval_km = COALESCE($3::int, maintenance_interval_km),
       updated_at = NOW()
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING id`,
    [truckId, odometerKm, intervalKm]
  );
  return rows[0] || null;
};

/**
 * Ghi nhận một lần bảo dưỡng: ODO lúc bảo dưỡng trở thành mốc mới cho cả ODO và kỳ kế tiếp.
 * keepOdometer = true (nhập bù lần bảo dưỡng cũ) thì giữ nguyên số ODO và thời điểm nhập hiện có.
 * returnToService = true thì đưa xe từ MAINTENANCE về AVAILABLE trong cùng giao dịch.
 */
const recordMaintenance = async (truckId, { odometerKm, performedAt, returnToService, keepOdometer = false }) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE trucks SET
         last_maintenance_km = $2::int,
         last_maintenance_at = $3::date,
         odometer_km = CASE WHEN $5::boolean THEN odometer_km ELSE $2::int END,
         odometer_recorded_at = CASE
           WHEN $5::boolean THEN odometer_recorded_at
           WHEN $3::date >= (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date THEN NOW()
           ELSE ($3::date + INTERVAL '1 day' - INTERVAL '1 second') AT TIME ZONE 'Asia/Ho_Chi_Minh'
         END,
         status = CASE WHEN $4::boolean AND UPPER(status) = 'MAINTENANCE' THEN 'AVAILABLE' ELSE status END,
         updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING id, status`,
      [truckId, odometerKm, performedAt, Boolean(returnToService), Boolean(keepOdometer)]
    );
    await client.query('COMMIT');
    return rows[0] || null;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

module.exports = {
  findMaintenanceSnapshots,
  findMaintenanceSnapshotById,
  findTruckBasics,
  updateOdometerSettings,
  recordMaintenance
};
