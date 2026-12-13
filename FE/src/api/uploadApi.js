import { fetchWithAuth } from './apiClient';
import { API_URL } from './apiConfig';

const readFileAsDataUrl = (file) => {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Không tìm thấy tệp để tải lên'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu tệp'));
    reader.readAsDataURL(file);
  });
};

// Khớp BE uploadController (BR-35, MSG07)
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const UPLOAD_TYPE_MESSAGE = 'Chỉ nhận tệp PDF, JPG, PNG, Excel hoặc Word, tối đa 10 MB.';

/**
 * Kiểm tra định dạng & dung lượng ngay ở trình duyệt, trước khi tốn thời gian đọc / gửi tệp.
 * Trả về chuỗi lỗi hoặc null nếu hợp lệ.
 */
export const validateUploadFile = (file) => {
  if (!file) return 'Không tìm thấy tệp để tải lên';
  if (file.size > MAX_UPLOAD_BYTES) return UPLOAD_TYPE_MESSAGE;
  const mime = String(file.type || '').toLowerCase();
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(mime)) return UPLOAD_TYPE_MESSAGE;
  return null;
};

const requestUploadSignature = async (folder, trackingToken) => {
  const headers = { 'Content-Type': 'application/json' };
  if (trackingToken) headers['X-Tracking-Token'] = trackingToken;
  const response = await fetch(`${API_URL}/uploads/sign`, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ folder, ...(trackingToken ? { tracking_token: trackingToken } : {}) })
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json?.signature || !json?.cloudName) {
    const err = new Error(json?.message || 'Không lấy được chữ ký tải tệp');
    err.status = response.status;
    throw err;
  }
  return json;
};

// Gửi tệp nhị phân (multipart) thẳng lên Cloudinary, có báo % tiến độ
const postToCloudinary = (file, sign, onProgress) => {
  // Giống BE cloudinaryService.uploadFile: tệp không phải ảnh (PDF/Word/Excel) lưu dạng raw
  const resourceType = /^image\//i.test(file.type || '') ? 'image' : 'raw';
  const form = new FormData();
  form.append('file', file);
  form.append('api_key', sign.apiKey);
  form.append('timestamp', String(sign.timestamp));
  form.append('signature', sign.signature);
  form.append('folder', sign.folder);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${sign.cloudName}/${resourceType}/upload`);
    xhr.timeout = 180000;
    if (onProgress) {
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) onProgress(Math.round((evt.loaded / evt.total) * 100));
      };
    }
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText || '{}'); } catch { body = {}; }
      if (xhr.status >= 200 && xhr.status < 300 && body.secure_url) {
        resolve({
          url: body.secure_url,
          public_id: body.public_id || null,
          bytes: body.bytes || null,
          format: body.format || null
        });
        return;
      }
      const err = new Error(body?.error?.message || 'Cloudinary từ chối tệp tải lên');
      err.status = xhr.status;
      reject(err);
    };
    xhr.onerror = () => {
      const err = new Error('Mất kết nối khi tải tệp lên. Vui lòng kiểm tra mạng và thử lại.');
      err.network = true;
      reject(err);
    };
    xhr.ontimeout = () => {
      const err = new Error('Tải tệp quá lâu, vui lòng kiểm tra mạng và thử lại.');
      err.network = true;
      reject(err);
    };
    xhr.send(form);
  });
};

export const uploadApi = {
  /**
   * Chuyển File thành Data URI để đẩy lên Cloudinary qua Back-end hoặc lưu hàng đợi offline
   */
  fileToDataUrl: readFileAsDataUrl,

  /**
   * Upload File thẳng từ trình duyệt lên Cloudinary bằng chữ ký từ BE (/uploads/sign):
   * tệp đi 1 chặng, dạng nhị phân, không đọc base64 trên main thread.
   * Nếu không lấy được chữ ký hoặc Cloudinary trả lỗi HTTP → fallback về /uploads/direct cũ.
   * Lỗi mạng / timeout thì không fallback (gửi lại qua BE chỉ làm khách chờ gấp đôi).
   */
  uploadFileDirect: async (file, folder = 'nexlog/uploads', { trackingToken = null, onProgress = null, requireAuthCookie = false } = {}) => {
    const invalid = validateUploadFile(file);
    if (invalid) throw new Error(invalid);

    let sign;
    try {
      sign = await requestUploadSignature(folder, trackingToken);
    } catch (signErr) {
      // 429 = vượt giới hạn tải lên: không fallback (đường cũ dùng chung rate limit)
      if (signErr.status === 429 || signErr.status === 401) throw signErr;
      console.warn('uploadFileDirect: fallback /uploads/direct do không lấy được chữ ký:', signErr.message);
      return uploadApi.uploadToCloudinary(file, folder, { requireAuthCookie, trackingToken });
    }

    try {
      return await postToCloudinary(file, sign, onProgress);
    } catch (uploadErr) {
      if (uploadErr.network) throw uploadErr;
      console.warn('uploadFileDirect: fallback /uploads/direct do Cloudinary lỗi:', uploadErr.message);
      return uploadApi.uploadToCloudinary(file, folder, { requireAuthCookie, trackingToken });
    }
  },

  /**
   * Tải trực tiếp File hoặc Data URI lên Cloudinary thông qua API Back-end (/api/uploads/direct)
   * Có fallback fetch không gắn header auth nếu là cổng khách hàng công khai.
   */
  uploadToCloudinary: async (fileOrDataUrl, folder = 'nexlog/uploads', { requireAuthCookie = true, trackingToken = null } = {}) => {
    const filePayload =
      typeof fileOrDataUrl === 'string'
        ? fileOrDataUrl
        : await readFileAsDataUrl(fileOrDataUrl);

    if (requireAuthCookie) {
      const res = await fetchWithAuth('/uploads/direct', {
        method: 'POST',
        body: JSON.stringify({
          file: filePayload,
          folder
        })
      });
      const secureUrl = res?.url || res?.data?.url;
      if (!secureUrl) {
        throw new Error(res?.message || 'Không nhận được URL Cloudinary trả về');
      }
      return {
        url: secureUrl,
        public_id: res?.public_id || res?.data?.public_id || null,
        bytes: res?.data?.bytes || null,
        format: res?.data?.format || null
      };
    }

    const headers = { 'Content-Type': 'application/json' };
    if (trackingToken) {
      headers['X-Tracking-Token'] = trackingToken;
    }

    const response = await fetch(`${API_URL}/uploads/direct`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        file: filePayload,
        folder,
        ...(trackingToken ? { tracking_token: trackingToken } : {})
      })
    });
    const resJson = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(resJson?.message || 'Lỗi tải tệp lên Cloudinary');
    }
    const secureUrl = resJson?.url || resJson?.data?.url;
    if (!secureUrl) {
      throw new Error('Không nhận được URL Cloudinary trả về');
    }
    return {
      url: secureUrl,
      public_id: resJson?.public_id || resJson?.data?.public_id || null,
      bytes: resJson?.data?.bytes || null,
      format: resJson?.data?.format || null
    };
  }
};
