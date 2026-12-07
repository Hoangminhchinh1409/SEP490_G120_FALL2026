const {
  parsePeriodRange,
  getCurrentPeriodGMT7,
  getPreviousMonthPeriod,
  getPerformanceOverview
} = require('./oversight/managerKpiService');
const { getDriverPerformance } = require('./oversight/driverPerformanceService');

/**
 * Oversight Service — Phân hệ Quản lý & Giám sát Vận hành (Manager Oversight & Dashboard)
 * Bám sát tiêu chuẩn SRS v2 (Mục 7.1 - Screen 16 & 7.2 - Screen 41) và SDS v2 (Mục A18 & Module Dashboard)
 */

const OVERSIGHT_CACHE_TTL_MS = 60000;
const overviewCache = new Map();
const overviewInflight = new Map();
const driverPerfCache = new Map();
const driverPerfInflight = new Map();

const runWithShortTtlCache = async (cacheMap, inflightMap, key, fetcher, forceRefresh = false) => {
  const now = Date.now();
  if (!forceRefresh) {
    const cached = cacheMap.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }
    const pending = inflightMap.get(key);
    if (pending) {
      return pending;
    }
  }

  const promise = Promise.resolve()
    .then(fetcher)
    .then((data) => {
      if (cacheMap.size > 40) {
        const oldestKey = cacheMap.keys().next().value;
        cacheMap.delete(oldestKey);
      }
      cacheMap.set(key, { data, expiresAt: Date.now() + OVERSIGHT_CACHE_TTL_MS });
      return data;
    })
    .finally(() => {
      if (inflightMap.get(key) === promise) {
        inflightMap.delete(key);
      }
    });

  inflightMap.set(key, promise);
  return promise;
};

const TRANSIENT_DB_ERROR_CODES = new Set(['P1001', 'P1017', 'P2024']);

const isTransientDbError = (err) => {
  if (!err) return false;
  if (TRANSIENT_DB_ERROR_CODES.has(err.code)) return true;
  const msg = String(err.message || '');
  return (
    msg.includes("Can't reach database server") ||
    msg.includes('Server has closed the connection') ||
    msg.includes('Timed out fetching a new connection')
  );
};

const withTransientDbRetry = async (fn, retries = 1, delayMs = 300) => {
  try {
    return await fn();
  } catch (err) {
    if (retries > 0 && isTransientDbError(err)) {
      await new Promise((r) => setTimeout(r, delayMs));
      return withTransientDbRetry(fn, retries - 1, delayMs * 2);
    }
    throw err;
  }
};

const getOverviewForPeriod = (period, refresh) => runWithShortTtlCache(
  overviewCache,
  overviewInflight,
  String(period),
  () => withTransientDbRetry(() => getPerformanceOverview(period)),
  refresh
);

const getPerformanceOverviewCached = async (periodStr = getCurrentPeriodGMT7(), options = {}) => {
  const effectivePeriod = periodStr || getCurrentPeriodGMT7();
  const refresh = Boolean(options?.refresh);
  const previousPeriod = getPreviousMonthPeriod(effectivePeriod);

  // Chạy kỳ hiện tại trước rồi mới tải kỳ trước để tránh nhân đôi số kết nối DB đồng thời lên Supabase pooler
  const current = await getOverviewForPeriod(effectivePeriod, refresh);
  // Kỳ trước chỉ dùng để so sánh: lỗi ở đây không được làm hỏng dashboard kỳ hiện tại
  const previous = previousPeriod
    ? await getOverviewForPeriod(previousPeriod, false).catch(() => null)
    : null;

  return {
    ...current,
    previousPeriod: previous ? previousPeriod : null,
    previousKpiCards: previous ? previous.kpiCards : null
  };
};

const getDriverPerformanceCached = (periodStr = 'ALL', options = {}) => {
  const cacheKey = String(periodStr || 'ALL');
  return runWithShortTtlCache(
    driverPerfCache,
    driverPerfInflight,
    cacheKey,
    () => withTransientDbRetry(() => getDriverPerformance(periodStr)),
    Boolean(options?.refresh)
  );
};

const invalidateOversightCache = () => {
  overviewCache.clear();
  driverPerfCache.clear();
};

module.exports = {
  parsePeriodRange,
  getPerformanceOverview: getPerformanceOverviewCached,
  getDriverPerformance: getDriverPerformanceCached,
  invalidateOversightCache
};
