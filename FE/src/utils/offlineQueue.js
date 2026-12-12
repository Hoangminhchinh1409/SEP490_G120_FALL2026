// FE/src/utils/offlineQueue.js
// Quản lý Hàng đợi Ngoại tuyến (IndexedDB) & Cache Tài liệu cho Driver PWA
// Tham chiếu: Report 4 (SDS) Mục 6781, BR-27, BR-37, MSG39

const DB_NAME = "nexlog_driver_pwa_db";
const DB_VERSION = 2;
const STORE_QUEUE = "driver_offline_queue";
const STORE_DOCS = "trip_documents_cache";
const STORE_GPS_BUFFER = "driver_gps_buffer";
const MAX_QUEUE_LIMIT = 50;
const MAX_GPS_BUFFER_LIMIT = 200;
const LAST_KNOWN_GPS_KEY = "nexlog_driver_last_known_gps";
const GPS_BUFFER_LS_KEY = "nexlog_driver_offline_gps_buffer";

/**
 * Khởi tạo hoặc mở IndexedDB
 */
function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      return reject(new Error("IndexedDB is not supported in this environment"));
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(STORE_DOCS)) {
        db.createObjectStore(STORE_DOCS, { keyPath: "tripId" });
      }
      if (!db.objectStoreNames.contains(STORE_GPS_BUFFER)) {
        db.createObjectStore(STORE_GPS_BUFFER, { keyPath: "id", autoIncrement: true });
      }
    };

    request.onsuccess = (event) => resolve(event.target.result);
    request.onerror = (event) => reject(event.target.error);
  });
}

// Fallback localStorage key
const LOCAL_STORAGE_KEY = "nexlog_driver_offline_actions";

function getLocalStorageQueue() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveLocalStorageQueue(items) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
  } catch (e) {
    console.error("Failed to save to localStorage", e);
  }
}

/**
 * Thêm một hành động vào hàng đợi ngoại tuyến (Tối đa 50 hành động - MSG39)
 */
export async function enqueueAction(action) {
  const item = {
    ...action,
    clientActionId: action.clientActionId || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `act_${Date.now()}`),
    phoneTime: action.phoneTime || new Date().toISOString(),
    queuedAt: new Date().toISOString()
  };

  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, "readwrite");
      const store = tx.objectStore(STORE_QUEUE);
      const countReq = store.count();

      countReq.onsuccess = () => {
        if (countReq.result >= MAX_QUEUE_LIMIT) {
          return reject(new Error("Điện thoại đang giữ quá nhiều cập nhật chưa gửi. Hãy kết nối mạng để gửi trước khi làm tiếp."));
        }
        const addReq = store.add(item);
        addReq.onsuccess = () => resolve(item);
        addReq.onerror = () => reject(addReq.error);
      };
      countReq.onerror = () => reject(countReq.error);
    });
  } catch (err) {
    // Fallback to localStorage
    const queue = getLocalStorageQueue();
    if (queue.length >= MAX_QUEUE_LIMIT) {
      throw new Error("Điện thoại đang giữ quá nhiều cập nhật chưa gửi. Hãy kết nối mạng để gửi trước khi làm tiếp.");
    }
    queue.push(item);
    saveLocalStorageQueue(queue);
    return item;
  }
}

/**
 * Lấy tất cả hành động đang chờ gửi
 */
export async function getPendingActions() {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, "readonly");
      const store = tx.objectStore(STORE_QUEUE);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  } catch (err) {
    return getLocalStorageQueue();
  }
}

/**
 * Lấy số lượng hành động đang chờ gửi
 */
export async function getPendingCount() {
  try {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_QUEUE, "readonly");
      const store = tx.objectStore(STORE_QUEUE);
      const countReq = store.count();
      countReq.onsuccess = () => resolve(countReq.result || 0);
      countReq.onerror = () => resolve(getLocalStorageQueue().length);
    });
  } catch (err) {
    return getLocalStorageQueue().length;
  }
}

/**
 * Xóa sạch hàng đợi ngoại tuyến sau khi đồng bộ thành công
 */
export async function clearOfflineQueue() {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, "readwrite");
      const store = tx.objectStore(STORE_QUEUE);
      const clearReq = store.clear();
      clearReq.onsuccess = () => {
        saveLocalStorageQueue([]);
        resolve(true);
      };
      clearReq.onerror = () => reject(clearReq.error);
    });
  } catch (err) {
    saveLocalStorageQueue([]);
    return true;
  }
}

/**
 * Chỉ xóa những hành động đã đồng bộ thành công (giữ lại action lỗi để tránh mất dữ liệu)
 */
export async function removeActionsByClientIds(clientActionIds = []) {
  const idSet = new Set((clientActionIds || []).filter(Boolean));
  if (idSet.size === 0) return false;

  const currentLs = getLocalStorageQueue();
  saveLocalStorageQueue(currentLs.filter((item) => !idSet.has(item.clientActionId)));

  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, "readwrite");
      const store = tx.objectStore(STORE_QUEUE);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const items = getAllReq.result || [];
        items.forEach((item) => {
          if (idSet.has(item.clientActionId) && item.id !== undefined) {
            store.delete(item.id);
          }
        });
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    return true;
  }
}

/**
 * Lưu bộ chứng từ chuyến xe (Waybill, giấy tờ hải quan) để đọc ngoại tuyến (Mục 6781)
 */
export async function cacheTripDocuments(tripId, documents) {
  if (!tripId) return;
  const payload = {
    tripId: String(tripId),
    documents,
    cachedAt: new Date().toISOString()
  };

  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOCS, "readwrite");
      const store = tx.objectStore(STORE_DOCS);
      const req = store.put(payload);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    try {
      localStorage.setItem(`nexlog_docs_${tripId}`, JSON.stringify(payload));
    } catch (e) {}
  }
}

/**
 * Đọc bộ chứng từ chuyến xe đã cache khi mất sóng
 */
export async function getCachedTripDocuments(tripId) {
  if (!tripId) return null;
  try {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_DOCS, "readonly");
      const store = tx.objectStore(STORE_DOCS);
      const req = store.get(String(tripId));
      req.onsuccess = () => resolve(req.result ? req.result.documents : null);
      req.onerror = () => resolve(null);
    });
  } catch (err) {
    try {
      const raw = localStorage.getItem(`nexlog_docs_${tripId}`);
      return raw ? JSON.parse(raw).documents : null;
    } catch (e) {
      return null;
    }
  }
}

/**
 * Xóa cache chứng từ khi chuyến xe hoàn thành (Completed) (Workflow Spec Sec 33)
 */
export async function removeCachedTripDocuments(tripId) {
  if (!tripId) return;
  try {
    const db = await openDatabase();
    const tx = db.transaction(STORE_DOCS, "readwrite");
    tx.objectStore(STORE_DOCS).delete(String(tripId));
  } catch (err) {
    try {
      localStorage.removeItem(`nexlog_docs_${tripId}`);
    } catch (e) {}
  }
}

// ============================================================================
// OFFLINE GPS BUFFER & LAST KNOWN POSITION (Hầm / Vùng lõm sóng)
// ============================================================================

function gpsDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isValidGpsPoint(point) {
  if (
    !point ||
    point.latitude === null ||
    point.latitude === undefined ||
    point.longitude === null ||
    point.longitude === undefined
  ) {
    return false;
  }
  if (typeof point.latitude === "boolean" || typeof point.longitude === "boolean") {
    return false;
  }
  if (String(point.latitude).trim() === "" || String(point.longitude).trim() === "") {
    return false;
  }
  const lat = Number(point.latitude);
  const lng = Number(point.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return false;
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return false;
  }
  if (lat === 0 && lng === 0) {
    return false;
  }
  return true;
}

export function saveLastKnownGps(point) {
  if (!isValidGpsPoint(point)) {
    return;
  }
  try {
    localStorage.setItem(LAST_KNOWN_GPS_KEY, JSON.stringify(point));
  } catch {}
}

export function getLastKnownGps() {
  try {
    const raw = localStorage.getItem(LAST_KNOWN_GPS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function getOfflineGpsBuffer() {
  try {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_GPS_BUFFER, "readonly");
      const req = tx.objectStore(STORE_GPS_BUFFER).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    try {
      const raw = localStorage.getItem(GPS_BUFFER_LS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
}

export async function clearOfflineGpsBuffer() {
  try {
    const db = await openDatabase();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_GPS_BUFFER, "readwrite");
      tx.objectStore(STORE_GPS_BUFFER).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
  try {
    localStorage.removeItem(GPS_BUFFER_LS_KEY);
  } catch {}
}

/**
 * Đẩy 1 tọa độ GPS vào bộ đệm ngoại tuyến (chống trùng lặp: bỏ qua nếu < 20m & < 10s; giới hạn 200 điểm).
 */
export async function enqueueOfflineGpsPoint(point) {
  if (!isValidGpsPoint(point)) {
    return 0;
  }
  const existing = await getOfflineGpsBuffer();
  const last = existing[existing.length - 1];
  if (last) {
    const dtMs = new Date(point.timestamp || Date.now()).getTime() - new Date(last.timestamp || 0).getTime();
    const distM = gpsDistanceMeters(
      Number(last.latitude),
      Number(last.longitude),
      Number(point.latitude),
      Number(point.longitude),
    );
    if (distM < 20 && dtMs < 10000) {
      return existing.length;
    }
  }

  const item = {
    latitude: Number(point.latitude),
    longitude: Number(point.longitude),
    accuracy: point.accuracy ?? null,
    heading: point.heading ?? null,
    speed: point.speed ?? null,
    trip_id: point.trip_id ?? null,
    timestamp: point.timestamp || new Date().toISOString(),
  };

  try {
    const db = await openDatabase();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_GPS_BUFFER, "readwrite");
      const store = tx.objectStore(STORE_GPS_BUFFER);
      if (existing.length >= MAX_GPS_BUFFER_LIMIT && existing[0]?.id !== undefined) {
        store.delete(existing[0].id);
      }
      store.add(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    return Math.min(existing.length + 1, MAX_GPS_BUFFER_LIMIT);
  } catch {
    try {
      const next = [...existing.slice(-(MAX_GPS_BUFFER_LIMIT - 1)), item];
      localStorage.setItem(GPS_BUFFER_LS_KEY, JSON.stringify(next));
      return next.length;
    } catch {
      return existing.length;
    }
  }
}
