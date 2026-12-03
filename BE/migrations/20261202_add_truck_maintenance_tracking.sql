-- Theo dõi bảo dưỡng định kỳ theo số km cho xe tải.
-- - odometer_km / odometer_recorded_at: số ODO Manager ghi nhận và thời điểm ghi.
--   Số km hiện tại = odometer_km + tổng quãng đường các chuyến hoàn thành sau thời điểm ghi.
-- - maintenance_interval_km: chu kỳ bảo dưỡng (mặc định 10.000 km).
-- - last_maintenance_km / last_maintenance_at: lần bảo dưỡng gần nhất.
-- - maintenance_started_at: thời điểm xe vào trạng thái MAINTENANCE (trigger tự cập nhật,
--   áp dụng cho mọi luồng: Manager đổi tay, đổi xe do sự cố hỏng/tai nạn).
-- Chạy 1 lần, an toàn khi chạy lại (IF NOT EXISTS / OR REPLACE).

BEGIN;

ALTER TABLE trucks ADD COLUMN IF NOT EXISTS odometer_km INTEGER;
ALTER TABLE trucks ADD COLUMN IF NOT EXISTS odometer_recorded_at TIMESTAMPTZ;
ALTER TABLE trucks ADD COLUMN IF NOT EXISTS maintenance_interval_km INTEGER NOT NULL DEFAULT 10000;
ALTER TABLE trucks ADD COLUMN IF NOT EXISTS last_maintenance_km INTEGER;
ALTER TABLE trucks ADD COLUMN IF NOT EXISTS last_maintenance_at DATE;
ALTER TABLE trucks ADD COLUMN IF NOT EXISTS maintenance_started_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trucks_odometer_km_check') THEN
    ALTER TABLE trucks ADD CONSTRAINT trucks_odometer_km_check
      CHECK (odometer_km IS NULL OR (odometer_km >= 0 AND odometer_km <= 5000000));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trucks_last_maintenance_km_check') THEN
    ALTER TABLE trucks ADD CONSTRAINT trucks_last_maintenance_km_check
      CHECK (last_maintenance_km IS NULL OR (last_maintenance_km >= 0 AND last_maintenance_km <= 5000000));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'trucks_maintenance_interval_km_check') THEN
    ALTER TABLE trucks ADD CONSTRAINT trucks_maintenance_interval_km_check
      CHECK (maintenance_interval_km BETWEEN 1000 AND 100000);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION trucks_track_maintenance_start() RETURNS trigger AS $$
BEGIN
  IF UPPER(COALESCE(NEW.status, '')) = 'MAINTENANCE' THEN
    IF TG_OP = 'INSERT' OR UPPER(COALESCE(OLD.status, '')) <> 'MAINTENANCE' OR NEW.maintenance_started_at IS NULL THEN
      NEW.maintenance_started_at := COALESCE(
        CASE WHEN TG_OP = 'UPDATE' AND UPPER(COALESCE(OLD.status, '')) = 'MAINTENANCE' THEN OLD.maintenance_started_at END,
        NOW()
      );
    END IF;
  ELSE
    NEW.maintenance_started_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_trucks_track_maintenance_start ON trucks;
CREATE TRIGGER trg_trucks_track_maintenance_start
  BEFORE INSERT OR UPDATE OF status ON trucks
  FOR EACH ROW EXECUTE FUNCTION trucks_track_maintenance_start();

-- Xe đang nằm xưởng trước khi có cột: lấy tạm updated_at làm mốc bắt đầu
UPDATE trucks
SET maintenance_started_at = COALESCE(updated_at, NOW())
WHERE UPPER(status) = 'MAINTENANCE' AND maintenance_started_at IS NULL;

COMMIT;
