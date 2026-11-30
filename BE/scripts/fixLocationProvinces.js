// Sửa dữ liệu địa điểm cũ do getOrCreateLocation trước đây:
//  - tỉnh mặc định "Hà Nội" cho địa chỉ ngoài Hà Nội  → nhận diện lại từ địa chỉ
//  - toạ độ giả 21.0285, 105.8542 (trung tâm Hà Nội) khi thiếu toạ độ → NULL (MSG38)
// Mặc định chỉ in thay đổi (dry-run). Ghi DB: node scripts/fixLocationProvinces.js --apply
require('dotenv').config();
const prisma = require('../config/prisma');
const { detectProvinceFromAddress } = require('../services/orderHelperService');

const FAKE_LAT = 21.0285;
const FAKE_LNG = 105.8542;
const apply = process.argv.includes('--apply');

(async () => {
  const locations = await prisma.locations.findMany({
    where: { type: { notIn: ['ALS Warehouse', 'Customs Checkpoint', 'External Warehouse'] } },
    select: { id: true, name: true, address: true, province: true, latitude: true, longitude: true },
    orderBy: { id: 'asc' },
  });

  const changes = [];
  for (const loc of locations) {
    const data = {};
    const detected = detectProvinceFromAddress(loc.address || loc.name);
    if (detected !== 'Chưa xác định' && detected !== loc.province) data.province = detected;
    if (Number(loc.latitude) === FAKE_LAT && Number(loc.longitude) === FAKE_LNG) {
      data.latitude = null;
      data.longitude = null;
    }
    if (Object.keys(data).length) changes.push({ loc, data });
  }

  for (const { loc, data } of changes) {
    const parts = [];
    if ('province' in data) parts.push(`tỉnh ${loc.province} → ${data.province}`);
    if ('latitude' in data) parts.push('toạ độ giả → NULL');
    console.log(`#${loc.id} ${String(loc.address || loc.name).slice(0, 70)} | ${parts.join('; ')}`);
  }
  console.log(`\n${changes.length} địa điểm cần sửa / ${locations.length} địa điểm khách hàng.`);

  if (!apply) {
    console.log('Dry-run: chưa ghi gì. Chạy lại với --apply để cập nhật DB.');
  } else {
    await prisma.$transaction(changes.map(({ loc, data }) =>
      prisma.locations.update({ where: { id: loc.id }, data: { ...data, updated_at: new Date() } })
    ));
    console.log('Đã cập nhật DB.');
  }
  await prisma.$disconnect();
})().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
