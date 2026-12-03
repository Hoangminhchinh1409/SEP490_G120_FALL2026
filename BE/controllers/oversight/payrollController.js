const oversightService = require('../../services/oversightService');
const payrollService = require('../../services/oversight/driverPayrollService');

const sendError = (res, error, fallbackMessage, tag) => {
  if (error?.statusCode >= 400 && error.statusCode < 500) {
    return res.status(error.statusCode).json({ message: error.message });
  }
  console.error(`[payrollController] ${tag} Error:`, error);
  return res.status(500).json({ message: fallbackMessage });
};

// GET /manager/payroll?period=YYYY-MM — bảng lương tài xế nháp
const getDriverPayroll = async (req, res) => {
  try {
    const refresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
    const result = await payrollService.getPayroll(req.query.period, (period) =>
      oversightService.getDriverPerformance(period, { refresh })
    );
    return res.json(result);
  } catch (error) {
    return sendError(res, error, 'Lỗi máy chủ khi tính bảng lương tài xế.', 'getDriverPayroll');
  }
};

// GET /manager/payroll/policy
const getPayrollPolicy = async (req, res) => {
  try {
    return res.json(await payrollService.getPolicy());
  } catch (error) {
    return sendError(res, error, 'Lỗi máy chủ khi tải chính sách lương.', 'getPayrollPolicy');
  }
};

// PUT /manager/payroll/policy
const updatePayrollPolicy = async (req, res) => {
  try {
    const result = await payrollService.savePolicy(req.body?.policy ?? req.body, {
      id: req.user?.id,
      role: req.user?.role
    });
    return res.json({ message: 'Đã lưu chính sách lương tài xế.', ...result });
  } catch (error) {
    return sendError(res, error, 'Lỗi máy chủ khi lưu chính sách lương.', 'updatePayrollPolicy');
  }
};

module.exports = {
  getDriverPayroll,
  getPayrollPolicy,
  updatePayrollPolicy
};
