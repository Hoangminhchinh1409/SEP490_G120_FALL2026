const crypto = require("crypto");
const { renderCaptchaDataUri } = require("../../utils/captchaImage");

// Captcha cho tra cứu nhanh đơn hàng trên Trang chủ (bổ sung cho 2FA + rate limit, BR-24).
// Token captcha ký HMAC, không lưu DB, hết hạn sau 5 phút.
const CAPTCHA_SECRET = process.env.JWT_SECRET || "nexlog-public-captcha-secret";
const CAPTCHA_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CAPTCHA_PURPOSE = "PUBLIC_LOOKUP_CAPTCHA";
const CAPTCHA_TTL_MS = 5 * 60 * 1000;

const signToken = (payload, ttlMs) => {
  const encoded = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + ttlMs }),
    "utf8"
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", CAPTCHA_SECRET)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
};

const verifyToken = (token, expectedPurpose) => {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", CAPTCHA_SECRET)
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!decoded || decoded.purpose !== expectedPurpose) return null;
    if (!decoded.exp || Date.now() > Number(decoded.exp)) return null;
    return decoded;
  } catch {
    return null;
  }
};

// Token chỉ chứa nonce + HMAC(nonce:code), không chứa mã dạng đọc được
const hashCaptchaCode = (nonce, code) =>
  crypto
    .createHmac("sha256", CAPTCHA_SECRET)
    .update(`${CAPTCHA_PURPOSE}:${nonce}:${code}`)
    .digest("base64url");

// Tạo challenge mới: mã 6 ký tự + token đã ký (dùng cho API và test)
const createCaptchaChallenge = () => {
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)];
  }
  const nonce = crypto.randomBytes(12).toString("base64url");
  const token = signToken(
    { purpose: CAPTCHA_PURPOSE, n: nonce, h: hashCaptchaCode(nonce, code) },
    CAPTCHA_TTL_MS
  );
  return { code, token };
};

// Captcha đã giải đúng (nonce → hạn token): mỗi captcha chỉ dùng được một lần.
// Lưu trong bộ nhớ tiến trình: nếu chạy nhiều tiến trình BE thì phải chuyển sang kho dùng chung.
const usedCaptchaNonces = new Map();

const consumeCaptchaNonce = (nonce, exp) => {
  const now = Date.now();
  for (const [usedNonce, usedExp] of usedCaptchaNonces) {
    if (usedExp < now) usedCaptchaNonces.delete(usedNonce);
  }
  if (usedCaptchaNonces.has(nonce)) return false;
  usedCaptchaNonces.set(nonce, Number(exp));
  return true;
};

// Kiểm tra mã captcha người dùng nhập với token đã cấp; nhập đúng thì captcha đó hết hiệu lực
const verifyPublicCaptcha = (captchaCode, captchaToken) => {
  const verified = verifyToken(captchaToken, CAPTCHA_PURPOSE);
  if (!verified || typeof verified.n !== "string" || typeof verified.h !== "string") {
    return false;
  }
  const typed = String(captchaCode || "").trim().toUpperCase();
  const expected = Buffer.from(verified.h, "utf8");
  const actual = Buffer.from(hashCaptchaCode(verified.n, typed), "utf8");
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return false;
  return consumeCaptchaNonce(verified.n, verified.exp);
};

// GET /orders/public-captcha — cấp captcha 6 ký tự dạng ảnh SVG (public).
// Không trả mã dạng văn bản để bot không đọc trực tiếp từ JSON.
const getPublicCaptcha = async (req, res) => {
  try {
    const { code, token } = createCaptchaChallenge();
    res.setHeader?.("Cache-Control", "no-store");
    return res.json({
      captcha_image: renderCaptchaDataUri(code),
      captcha_token: token,
      expires_in_seconds: CAPTCHA_TTL_MS / 1000,
    });
  } catch (err) {
    console.error("getPublicCaptcha Error:", err);
    return res.status(500).json({ message: "Không thể tạo mã xác thực" });
  }
};

module.exports = {
  getPublicCaptcha,
  verifyPublicCaptcha,
  createCaptchaChallenge,
  // Dùng lại cho vé ngắn hạn khác của trang công khai (VD: vé gửi link theo dõi sau khi tra cứu)
  signPublicToken: signToken,
  verifyPublicToken: verifyToken,
};
