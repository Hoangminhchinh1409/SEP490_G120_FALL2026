const accountingService = require('../../services/oversight/accountingConfirmationService');
const { serializePrisma } = require('../../utils/prismaHelper');

const sendError = (res, error, fallbackMessage, tag) => {
  if (error?.statusCode >= 400 && error.statusCode < 500) {
    return res.status(error.statusCode).json({ message: error.message });
  }
  console.error(`[accountingConfirmationController] ${tag} Error:`, error);
  return res.status(500).json({ message: fallbackMessage });
};

// POST /manager/orders/accounting-file/preview { rows } — đọc thử, không ghi gì
const previewAccountingFile = async (req, res) => {
  try {
    return res.json(serializePrisma(await accountingService.previewFile({ rows: req.body?.rows })));
  } catch (error) {
    return sendError(res, error, 'Lỗi kiểm tra file kế toán gửi lại.', 'previewAccountingFile');
  }
};

// POST /manager/orders/accounting-file/apply { rows, order_codes?, file_name, file_url }
const applyAccountingFile = async (req, res) => {
  try {
    const result = await accountingService.applyFile(req.body || {}, { id: req.user?.id });
    return res.json(serializePrisma(result));
  } catch (error) {
    return sendError(res, error, 'Lỗi ghi nhận file kế toán gửi lại.', 'applyAccountingFile');
  }
};

module.exports = {
  previewAccountingFile,
  applyAccountingFile
};
