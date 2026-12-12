/**
 * Nhận diện hàng nguy hiểm theo tên / mô tả hàng (không nhận vận chuyển: chất nổ, xăng dầu, khí gas, hoá chất độc...).
 * So khớp trên chữ đã bỏ dấu, theo cả cụm từ, để "thuoc no" và "thuốc nổ" cùng bị chặn.
 *
 * Cụm từ được chọn để không chặn nhầm vì bỏ dấu trùng chữ:
 *   - không dùng "dau do" (đậu đỏ), "gas" đứng riêng (nước ngọt có gas), "acid" (folic acid).
 * Giữ khớp với FE: FE/src/components/home/consultation/cargoValidation.js (DANGEROUS_CARGO_KEYWORDS).
 */
const DANGEROUS_CARGO_KEYWORDS = [
  // Chất nổ, pháo
  'chat no', 'vat lieu no', 'thuoc no', 'kip no', 'ngoi no', 'phao no', 'phao hoa', 'chay no',
  // Phóng xạ, độc, ăn mòn
  'phong xa', 'chat doc', 'hoa chat doc', 'axit',
  // Dễ cháy, nhiên liệu, khí
  'de chay', 'xang', 'dau diesel', 'dau hoa', 'dau thai', 'nhien lieu', 'khi gas', 'binh gas', 'gas lpg', 'lpg', 'khi hoa long',
  // Tiếng Anh
  'explosive', 'explosives', 'fireworks', 'radioactive', 'hazmat', 'dangerous goods', 'flammable', 'gasoline', 'petrol', 'diesel'
];

/** Bỏ dấu, chữ thường, chỉ giữ chữ và số cách nhau một khoảng trắng. */
const foldCargoText = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** true nếu chữ có chứa trọn một cụm từ hàng nguy hiểm. */
const isDangerousCargoText = (value) => {
  const padded = ` ${foldCargoText(value)} `;
  if (padded.trim() === '') return false;
  return DANGEROUS_CARGO_KEYWORDS.some((keyword) => padded.includes(` ${keyword} `));
};

module.exports = { DANGEROUS_CARGO_KEYWORDS, foldCargoText, isDangerousCargoText };
