const crypto = require("crypto");

// Vẽ captcha dạng ảnh SVG: mỗi ký tự là các nét (path) trên lưới 4x6, xoay/lệch ngẫu nhiên + nhiễu.
// Không dùng thẻ <text> để bot không đọc được mã trực tiếp từ mã nguồn SVG.
const GLYPHS = {
  A: [[0, 6, 0, 2, 2, 0, 4, 2, 4, 6], [0, 3.5, 4, 3.5]],
  B: [[0, 0, 0, 6, 3, 6, 4, 5, 4, 4, 3, 3, 0, 3], [0, 0, 3, 0, 4, 1, 4, 2, 3, 3]],
  C: [[4, 1, 3, 0, 1, 0, 0, 1, 0, 5, 1, 6, 3, 6, 4, 5]],
  D: [[0, 0, 0, 6, 2, 6, 4, 4, 4, 2, 2, 0, 0, 0]],
  E: [[4, 0, 0, 0, 0, 6, 4, 6], [0, 3, 3, 3]],
  F: [[4, 0, 0, 0, 0, 6], [0, 3, 3, 3]],
  G: [[4, 1, 3, 0, 1, 0, 0, 1, 0, 5, 1, 6, 3, 6, 4, 5, 4, 3, 2, 3]],
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]],
  J: [[4, 0, 4, 5, 3, 6, 1, 6, 0, 5]],
  K: [[0, 0, 0, 6], [4, 0, 0, 3, 4, 6]],
  L: [[0, 0, 0, 6, 4, 6]],
  M: [[0, 6, 0, 0, 2, 3, 4, 0, 4, 6]],
  N: [[0, 6, 0, 0, 4, 6, 4, 0]],
  P: [[0, 6, 0, 0, 3, 0, 4, 1, 4, 2, 3, 3, 0, 3]],
  Q: [[1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0], [2, 4, 4, 6]],
  R: [[0, 6, 0, 0, 3, 0, 4, 1, 4, 2, 3, 3, 0, 3], [2, 3, 4, 6]],
  S: [[4, 1, 3, 0, 1, 0, 0, 1, 0, 2, 1, 3, 3, 3, 4, 4, 4, 5, 3, 6, 1, 6, 0, 5]],
  T: [[0, 0, 4, 0], [2, 0, 2, 6]],
  U: [[0, 0, 0, 5, 1, 6, 3, 6, 4, 5, 4, 0]],
  V: [[0, 0, 2, 6, 4, 0]],
  W: [[0, 0, 1, 6, 2, 3, 3, 6, 4, 0]],
  X: [[0, 0, 4, 6], [4, 0, 0, 6]],
  Y: [[0, 0, 2, 3, 4, 0], [2, 3, 2, 6]],
  Z: [[0, 0, 4, 0, 0, 6, 4, 6]],
  2: [[0, 1, 1, 0, 3, 0, 4, 1, 4, 2, 0, 6, 4, 6]],
  3: [[0, 1, 1, 0, 3, 0, 4, 1, 4, 2, 3, 3, 1, 3], [3, 3, 4, 4, 4, 5, 3, 6, 1, 6, 0, 5]],
  4: [[3, 6, 3, 0, 0, 4, 4, 4]],
  5: [[4, 0, 0, 0, 0, 3, 3, 3, 4, 4, 4, 5, 3, 6, 0, 6]],
  6: [[4, 1, 3, 0, 1, 0, 0, 1, 0, 5, 1, 6, 3, 6, 4, 5, 4, 4, 3, 3, 0, 3]],
  7: [[0, 0, 4, 0, 1, 6]],
  8: [[1, 3, 0, 2, 0, 1, 1, 0, 3, 0, 4, 1, 4, 2, 3, 3, 1, 3, 0, 4, 0, 5, 1, 6, 3, 6, 4, 5, 4, 4, 3, 3]],
  9: [[4, 3, 1, 3, 0, 2, 0, 1, 1, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5]],
};

const WIDTH = 168;
const HEIGHT = 52;
const rand = (min, max) => min + (crypto.randomInt(0, 10001) / 10000) * (max - min);
const fmt = (n) => n.toFixed(1);

const renderGlyph = (ch, index) => {
  const strokes = GLYPHS[ch];
  if (!strokes) throw new Error(`Unsupported captcha character: ${ch}`);
  const scaleX = rand(4.2, 5.2);
  const scaleY = rand(5, 5.8);
  const originX = 12 + index * 25 + rand(-2, 2);
  const originY = (HEIGHT - 6 * scaleY) / 2 + rand(-3, 3);
  const angle = rand(-22, 22);
  const cx = originX + 2 * scaleX;
  const cy = originY + 3 * scaleY;
  const color = `hsl(${crypto.randomInt(0, 360)},55%,${crypto.randomInt(22, 38)}%)`;

  const d = strokes
    .map((pts) => {
      const parts = [];
      for (let i = 0; i < pts.length; i += 2) {
        const x = originX + pts[i] * scaleX + rand(-0.8, 0.8);
        const y = originY + pts[i + 1] * scaleY + rand(-0.8, 0.8);
        parts.push(`${i === 0 ? "M" : "L"}${fmt(x)} ${fmt(y)}`);
      }
      return parts.join(" ");
    })
    .join(" ");

  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${fmt(rand(2, 2.8))}" stroke-linecap="round" stroke-linejoin="round" transform="rotate(${fmt(angle)} ${fmt(cx)} ${fmt(cy)})"/>`;
};

const renderNoise = () => {
  const items = [];
  for (let i = 0; i < 4; i += 1) {
    items.push(
      `<path d="M${fmt(rand(0, 20))} ${fmt(rand(5, HEIGHT - 5))} C${fmt(rand(30, 70))} ${fmt(rand(0, HEIGHT))} ${fmt(rand(90, 130))} ${fmt(rand(0, HEIGHT))} ${fmt(rand(WIDTH - 20, WIDTH))} ${fmt(rand(5, HEIGHT - 5))}" fill="none" stroke="hsl(${crypto.randomInt(0, 360)},40%,55%)" stroke-width="${fmt(rand(1, 1.8))}" opacity="0.7"/>`
    );
  }
  for (let i = 0; i < 30; i += 1) {
    items.push(`<circle cx="${fmt(rand(0, WIDTH))}" cy="${fmt(rand(0, HEIGHT))}" r="${fmt(rand(0.6, 1.6))}" fill="hsl(${crypto.randomInt(0, 360)},40%,50%)" opacity="0.6"/>`);
  }
  return items.join("");
};

const renderCaptchaSvg = (code) => {
  const glyphs = String(code).split("").map(renderGlyph).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><rect width="100%" height="100%" fill="#f8fafc"/>${renderNoise()}${glyphs}</svg>`;
};

const renderCaptchaDataUri = (code) =>
  `data:image/svg+xml;base64,${Buffer.from(renderCaptchaSvg(code), "utf8").toString("base64")}`;

module.exports = { renderCaptchaSvg, renderCaptchaDataUri, CAPTCHA_GLYPH_CHARS: Object.keys(GLYPHS).join("") };
