const crypto = require("crypto");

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

// Kiểm tra mã captcha người dùng nhập với token đã cấp
const verifyPublicCaptcha = (captchaCode, captchaToken) => {
  const verified = verifyToken(captchaToken, CAPTCHA_PURPOSE);
  return Boolean(
    verified && String(captchaCode || "").trim().toUpperCase() === verified.code
  );
};

// GET /orders/public-captcha — cấp mã captcha 6 ký tự (public)
const getPublicCaptcha = async (req, res) => {
  try {
    let code = "";
    for (let i = 0; i < 6; i += 1) {
      code += CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)];
    }
    return res.json({
      captcha_code: code,
      captcha_token: signToken({ purpose: CAPTCHA_PURPOSE, code }, CAPTCHA_TTL_MS),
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
};
