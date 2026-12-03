const express = require("express");
const { rateLimit } = require("express-rate-limit");

const authController = require("../controllers/auth/authController");
const { requireAuth } = require("../middlewares/authMiddleware");

const router = express.Router();
const createRateLimiter = (windowMs, limit, message, keyGenerator, extra = {}) => rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    ...extra,
    handler: (_req, res) => res.status(429).json({ message, code: "MSG28" })
});

// Chống dò mật khẩu: chỉ đếm lần đăng nhập THẤT BẠI (skipSuccessfulRequests)
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginTooManyMessage = "Bạn đã đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.";
const loginIpRateLimit = createRateLimiter(
    LOGIN_WINDOW_MS,
    20,
    loginTooManyMessage,
    null,
    { skipSuccessfulRequests: true }
);
const loginAccountRateLimit = createRateLimiter(
    LOGIN_WINDOW_MS,
    5,
    loginTooManyMessage,
    (req) => `login:${String(req.body?.identifier || "").trim().toLowerCase()}`,
    { skipSuccessfulRequests: true }
);

const forgotPasswordRateLimit = createRateLimiter(
    60 * 60 * 1000,
    5,
    "Bạn đã yêu cầu quá nhiều lần. Vui lòng thử lại sau."
);
const resetPasswordRateLimit = createRateLimiter(
    15 * 60 * 1000,
    10,
    "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau."
);
const changePasswordIpRateLimit = createRateLimiter(
    15 * 60 * 1000,
    20,
    "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau."
);
const changePasswordUserRateLimit = createRateLimiter(
    15 * 60 * 1000,
    5,
    "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.",
    (req) => `user:${req.user.id}`
);

router.post("/login", loginIpRateLimit, loginAccountRateLimit, authController.login);

router.post("/forgot-password", forgotPasswordRateLimit, authController.forgotPassword);

router.post("/reset-password", resetPasswordRateLimit, authController.resetPassword);

router.get("/me", requireAuth, authController.getMe);

router.patch("/me", requireAuth, authController.updateProfile);

router.patch(
    "/change-password",
    requireAuth,
    changePasswordIpRateLimit,
    changePasswordUserRateLimit,
    authController.changePassword
);

router.post("/logout", authController.logout);

module.exports = router;