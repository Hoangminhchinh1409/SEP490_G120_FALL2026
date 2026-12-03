const crypto = require("crypto");

// Link chi tiết chuyến công khai (/trips/{code}) gửi cho Group Zalo Ops kèm chữ ký HMAC.
// Mã chuyến (TRIP-xxxx) đoán được, nên API công khai chỉ trả dữ liệu khi chữ ký hợp lệ.
const PURPOSE = "PUBLIC_TRIP_LINK";

const getSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret || !secret.trim()) {
    throw new Error("JWT_SECRET is required to sign public trip links");
  }
  return secret;
};

const normalizeCode = (tripCode) => String(tripCode || "").trim().toUpperCase();

const signTripCode = (tripCode) =>
  crypto
    .createHmac("sha256", getSecret())
    .update(`${PURPOSE}:${normalizeCode(tripCode)}`)
    .digest("base64url")
    .slice(0, 32);

const verifyTripSignature = (tripCode, signature) => {
  if (!normalizeCode(tripCode) || typeof signature !== "string" || !signature) {
    return false;
  }
  const expected = Buffer.from(signTripCode(tripCode), "utf8");
  const actual = Buffer.from(signature, "utf8");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
};

const buildPublicTripUrl = (frontendBaseUrl, tripCode) => {
  const base = String(frontendBaseUrl || "").replace(/\/+$/, "");
  const code = String(tripCode || "").trim();
  return `${base}/trips/${encodeURIComponent(code)}?sig=${signTripCode(code)}`;
};

module.exports = { signTripCode, verifyTripSignature, buildPublicTripUrl };
