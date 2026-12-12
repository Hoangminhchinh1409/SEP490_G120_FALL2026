const cloudinaryService = require('../../services/cloudinaryService');
const { contentMatchesMime } = require('../../utils/fileSignature');

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB (BR-35, MSG07)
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

const validateDirectUploadPayload = (fileInput) => {
  const raw = String(fileInput || '').trim();
  if (!raw) {
    return { valid: false, message: 'Vui lòng cung cấp dữ liệu ảnh hoặc tài liệu cần tải lên', code: 'MSG01' };
  }

  if (raw.startsWith('data:')) {
    const match = /^data:([^;]+);base64,(.*)$/i.exec(raw);
    if (!match) {
      return {
        valid: false,
        message: 'Chỉ nhận tệp PDF, JPG, PNG, Excel hoặc Word, tối đa 10 MB.',
        code: 'MSG07'
      };
    }
    const mime = match[1].toLowerCase().trim();
    if (!ALLOWED_UPLOAD_MIME_TYPES.has(mime)) {
      return {
        valid: false,
        message: 'Chỉ nhận tệp PDF, JPG, PNG, Excel hoặc Word, tối đa 10 MB.',
        code: 'MSG07'
      };
    }
    const byteLength = Buffer.byteLength(match[2], 'base64');
    if (byteLength > MAX_UPLOAD_BYTES) {
      return {
        valid: false,
        message: 'Chỉ nhận tệp PDF, JPG, PNG, Excel hoặc Word, tối đa 10 MB.',
        code: 'MSG07'
      };
    }
    // Nội dung phải đúng loại đã khai (VD tệp EXE đổi đuôi thành PDF bị chặn)
    if (!contentMatchesMime(mime, match[2])) {
      return {
        valid: false,
        message: 'Nội dung tệp không đúng định dạng đã chọn. Chỉ nhận tệp PDF, JPG, PNG, Excel hoặc Word thật.',
        code: 'MSG07'
      };
    }
    return { valid: true };
  }

  if (!/^https:\/\/[a-z0-9.-]+/i.test(raw)) {
    return {
      valid: false,
      message: 'Chỉ nhận tệp PDF, JPG, PNG, Excel hoặc Word, tối đa 10 MB.',
      code: 'MSG07'
    };
  }
  return { valid: true };
};

const DEFAULT_UPLOAD_FOLDER = 'nexlog/uploads';
const STAFF_FOLDER_PATTERN = /^nexlog(\/[A-Za-z0-9_-]+){1,5}$/;

// Thư mục Cloudinary được phép ghi:
// - Khách (tracking_token): chỉ trong thư mục của chính đơn hàng đó.
// - Nhân viên: bên trong "nexlog/", chỉ ký tự an toàn (không "..", khoảng trắng).
const resolveUploadFolder = (req) => {
  const requested = String(req.body?.folder || '').trim();
  if (req.guestOrderId !== undefined && req.guestOrderId !== null) {
    const orderId = String(req.guestOrderId);
    const ownOrderPattern = new RegExp(`^nexlog/orders/${orderId}/[A-Za-z0-9_-]+$`);
    return ownOrderPattern.test(requested) ? requested : `nexlog/orders/${orderId}/guest`;
  }
  return STAFF_FOLDER_PATTERN.test(requested) ? requested : DEFAULT_UPLOAD_FOLDER;
};

/**
 * Controller xử lý Upload và sinh chữ ký upload Cloudinary
 */
const getUploadSignature = async (req, res) => {
  try {
    const signData = cloudinaryService.generateUploadSignature(resolveUploadFolder(req));
    return res.status(200).json({
      success: true,
      ...signData,
      maxBytes: MAX_UPLOAD_BYTES
    });
  } catch (error) {
    console.error('getUploadSignature Error:', error.message);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Không thể khởi tạo chữ ký tải ảnh Cloudinary',
      error: error.message
    });
  }
};

const uploadDirect = async (req, res) => {
  try {
    const { file } = req.body || {};
    const validation = validateDirectUploadPayload(file);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        message: validation.message,
        code: validation.code
      });
    }

    const result = await cloudinaryService.uploadFile(file, resolveUploadFolder(req));
    return res.status(200).json({
      success: true,
      message: 'Tải tệp lên Cloudinary thành công',
      url: result.url,
      public_id: result.public_id,
      data: result
    });
  } catch (error) {
    console.error('uploadDirect Error:', error.message);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Lỗi tải tệp lên Cloudinary',
      error: error.message
    });
  }
};

module.exports = {
  getUploadSignature,
  uploadDirect,
  validateDirectUploadPayload,
  resolveUploadFolder
};
