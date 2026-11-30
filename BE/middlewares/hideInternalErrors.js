// Ẩn chi tiết lỗi nội bộ khỏi response 5xx ở production.
// Nhiều controller trả `{ message, error: err.message }`; err.message có thể lộ thông tin DB/hạ tầng.
// Middleware bỏ trường `error` khỏi body JSON khi status >= 500 và ghi lại vào log server.
const hideInternalErrors = ({
  isProduction = process.env.NODE_ENV === "production",
  log = (...args) => console.error(...args),
} = {}) => (req, res, next) => {
  if (!isProduction) return next();

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (
      res.statusCode >= 500 &&
      body &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      Object.prototype.hasOwnProperty.call(body, "error")
    ) {
      const { error, ...safeBody } = body;
      log(`[HiddenError] ${req.method} ${req.originalUrl} ->`, error);
      return originalJson(safeBody);
    }
    return originalJson(body);
  };
  return next();
};

module.exports = { hideInternalErrors };
