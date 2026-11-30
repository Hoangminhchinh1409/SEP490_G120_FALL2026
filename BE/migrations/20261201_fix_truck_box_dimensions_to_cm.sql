-- Chuẩn hoá kích thước thùng xe về đơn vị cm (form Manager, bảng xe và 3D load plan dùng cm).
-- Dữ liệu cũ lẫn 3 đơn vị: mét (4.2 x 1.9 x 1.9), cm (620 x 210 x 220), mm (6200 x 2100 x 2200).
-- Quy tắc: < 20 → mét (x100); > 2000 → mm (/10); còn lại giữ nguyên là cm.
-- Chạy 1 lần. Kiểm tra trước bằng câu SELECT bên dưới.

-- SELECT id, plate_number, box_length, box_width, box_height FROM trucks ORDER BY id;

BEGIN;

UPDATE trucks SET box_length = box_length * 100 WHERE box_length IS NOT NULL AND box_length < 20;
UPDATE trucks SET box_width  = box_width  * 100 WHERE box_width  IS NOT NULL AND box_width  < 20;
UPDATE trucks SET box_height = box_height * 100 WHERE box_height IS NOT NULL AND box_height < 20;

UPDATE trucks SET box_length = box_length / 10 WHERE box_length IS NOT NULL AND box_length > 2000;
UPDATE trucks SET box_width  = box_width  / 10 WHERE box_width  IS NOT NULL AND box_width  > 2000;
UPDATE trucks SET box_height = box_height / 10 WHERE box_height IS NOT NULL AND box_height > 2000;

COMMIT;
