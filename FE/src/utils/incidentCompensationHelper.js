/**
 * Incident Compensation Helper & Business Rules (Manager Screen 14)
 * Bao gồm 4 Module nghiệp vụ cốt lõi:
 * 1. CompensationCalculationModule
 * 2. DecisionValidationModule
 * 3. IncidentLifecycleModule
 * 4. DecisionPayloadBuilderModule
 */

// ==========================================
// 1. MODULE: CompensationCalculationModule
// ==========================================

/**
 * Method 1.1: Tính toán tiền bồi thường đề xuất, làm tròn đến hàng trăm nghìn và áp trần HĐ
 * @param {Object} params
 * @param {number} params.declaredValue - Giá trị khai báo lô hàng (VNĐ)
 * @param {number} params.damagePercentage - Tỷ lệ hư hỏng (0 - 100)
 * @param {'CUSTOMER_RETAIN'|'COMPANY_RECOVERY'} params.handlingMethod - Phương án xử lý
 * @param {number} params.liabilityCap - Trần hạn mức trách nhiệm của Hợp đồng
 * @returns {number} Số tiền bồi thường hợp lệ (VNĐ)
 */
export function calculateAutoCompensation({
  declaredValue = 0,
  damagePercentage = 0,
  handlingMethod = 'CUSTOMER_RETAIN',
  liabilityCap = 500000000
} = {}) {
  const decVal = Number(declaredValue) || 0;
  const pct = Math.max(0, Math.min(100, Number(damagePercentage) || 0));
  const cap = Number(liabilityCap) || 500000000;

  if (decVal <= 0) {
    return 0;
  }

  if (handlingMethod === 'COMPANY_RECOVERY') {
    // Thu hồi hàng thanh lý -> Đền bù 100% giá trị khai báo, khống chế bởi trần HĐ (không phụ thuộc % hỏng)
    return Math.min(decVal, cap);
  }

  if (pct <= 0) {
    return 0;
  }

  // Khách giữ lại hàng hỏng -> Đền bù theo tỷ lệ hư hỏng thực tế làm tròn đến 100.000đ
  const calculated = Math.round((decVal * (pct / 100)) / 100000) * 100000;
  return Math.min(calculated, cap);
}

/**
 * Method 1.1b: Mức hệ thống gợi ý — khớp getSuggestedCompensationAmount ở BE (BE/utils/incidentCompensationRules.js).
 * Trả về null khi chưa đủ dữ liệu: chưa khai báo giá trị, chưa chọn hướng xử lý,
 * hoặc hướng "khách giữ hàng" mà chưa có % hư hỏng.
 * @returns {number|null}
 */
export function getSuggestedCompensation({ declaredValue, damagePercentage, handlingMethod, liabilityCap } = {}) {
  const decVal = Number(declaredValue);
  if (!Number.isFinite(decVal) || decVal <= 0 || !handlingMethod) return null;
  const hasPct =
    damagePercentage !== null &&
    damagePercentage !== undefined &&
    String(damagePercentage).trim() !== '' &&
    Number.isFinite(Number(damagePercentage));
  if (handlingMethod !== 'COMPANY_RECOVERY' && !hasPct) return null;
  return calculateAutoCompensation({
    declaredValue: decVal,
    damagePercentage: hasPct ? Number(damagePercentage) : 0,
    handlingMethod,
    liabilityCap
  });
}

/**
 * Method 1.2a: Nhận diện đơn hàng có Hợp đồng khung đối tác dài hạn hay là khách vãng lai
 * @param {Object} params
 * @param {Object} params.order - Đơn hàng
 * @param {Object} params.contract - Hợp đồng
 * @returns {boolean}
 */
export function checkHasFrameworkContract({ order, contract } = {}) {
  return Boolean(order?.contract_id || contract?.id);
}

/**
 * Method 1.2: Xác định hạn mức bồi thường áp dụng (Hợp đồng khung vs Khách vãng lai)
 * @param {Object} params
 * @param {Object} params.order - Đơn hàng
 * @param {Object} params.contract - Hợp đồng
 * @returns {number} Hạn mức trách nhiệm áp dụng (VNĐ)
 */
export function getEffectiveLiabilityCap({ order, contract } = {}) {
  const hasFramework = checkHasFrameworkContract({ order, contract });
  if (hasFramework && contract?.liability_cap) {
    return Number(contract.liability_cap);
  }
  return 500000000; // Hạn mức mặc định 500M cho khách vãng lai
}

// ==========================================
// 2. MODULE: DecisionValidationModule
// ==========================================

const FILE_MARKER_REGEX = /\s*\[FILE:(https?:\/\/[^\]]+)\]\s*$/i;

export function parseSurveyReportField(rawValue) {
  const raw = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!raw) {
    return {
      surveyOrgName: '',
      surveyReportNumber: '',
      surveyOrgReport: '',
      surveyReportFileUrl: ''
    };
  }
  let fileUrl = '';
  let text = raw;
  const match = FILE_MARKER_REGEX.exec(raw);
  if (match) {
    fileUrl = match[1].trim();
    text = raw.slice(0, match.index).trim();
  }
  let orgName = '';
  let reportNumber = '';
  if (text) {
    const sepIdx = text.indexOf(' - ');
    if (sepIdx > 0) {
      orgName = text.slice(0, sepIdx).trim();
      reportNumber = text.slice(sepIdx + 3).trim();
    } else {
      orgName = text;
    }
  }
  return {
    surveyOrgName: orgName,
    surveyReportNumber: reportNumber,
    surveyOrgReport: text,
    surveyReportFileUrl: fileUrl
  };
}

export function buildSurveyReportDisplay(orgName, reportNumber) {
  const org = String(orgName || '').trim();
  const num = String(reportNumber || '').trim();
  if (org && num) return `${org} - ${num}`;
  return org || num || '';
}

/**
 * Method 2.1: Validate khi Manager phê duyệt bồi thường (APPROVE)
 * @param {Object} params
 * @returns {{ isValid: boolean, error?: string }}
 */
export function validateApprovalDecision({
  fault,
  damagePercentage,
  surveyOrgName,
  surveyReportNumber,
  surveyReportFileUrl,
  goodsHandlingMethod,
  resolutionNote,
  compensationAmount
} = {}) {
  if (!fault || !String(fault).trim()) {
    return { isValid: false, error: 'Vui lòng chọn bên chịu trách nhiệm lỗi!' };
  }
  if (damagePercentage === null || damagePercentage === undefined || damagePercentage === '' || Number(damagePercentage) < 0 || Number(damagePercentage) > 100) {
    return { isValid: false, error: 'Vui lòng nhập hoặc chọn tỷ lệ hàng hỏng (0 - 100%)!' };
  }
  if (!surveyOrgName || !String(surveyOrgName).trim()) {
    return { isValid: false, error: 'Vui lòng nhập Đơn vị giám định trước khi chốt bồi thường!' };
  }
  if (!surveyReportNumber || !String(surveyReportNumber).trim()) {
    return { isValid: false, error: 'Vui lòng nhập Số biên bản giám định trước khi chốt bồi thường!' };
  }
  if (!surveyReportFileUrl || !String(surveyReportFileUrl).trim()) {
    return { isValid: false, error: 'Vui lòng tải lên tệp hoặc ảnh Biên bản giám định trước khi chốt bồi thường!' };
  }
  if (!goodsHandlingMethod || !String(goodsHandlingMethod).trim()) {
    return { isValid: false, error: 'Vui lòng chọn hướng xử lý bồi thường!' };
  }
  if (compensationAmount === null || compensationAmount === undefined || compensationAmount === '' || Number(compensationAmount) <= 0) {
    return { isValid: false, error: 'Vui lòng nhập số tiền chốt bồi thường lớn hơn 0 đ!' };
  }
  if (!resolutionNote || !String(resolutionNote).trim()) {
    return { isValid: false, error: 'Vui lòng nhập nhận xét & căn cứ giải quyết!' };
  }
  return { isValid: true };
}

/**
 * Method 2.2: Validate khi Manager từ chối bồi thường (REJECT)
 * @param {Object} params
 * @returns {{ isValid: boolean, error?: string }}
 */
export function validateRejectionDecision({ rejectionReason, rejectionClause } = {}) {
  if (!rejectionReason || !String(rejectionReason).trim()) {
    return { isValid: false, error: 'Vui lòng nhập lý do từ chối bồi thường chi tiết!' };
  }
  if (!rejectionClause || !String(rejectionClause).trim()) {
    return { isValid: false, error: 'Vui lòng viện dẫn điều khoản hợp đồng áp dụng!' };
  }
  return { isValid: true };
}

/**
 * Method 2.3: Validate khi Manager ghi nhận chi tiền và tải biên lai (RECORD_PAYMENT)
 * @param {Object} params
 * @returns {{ isValid: boolean, error?: string }}
 */
export function validatePaymentRecording({ transactionCode, paymentProofUrl } = {}) {
  if (!transactionCode || !String(transactionCode).trim()) {
    return { isValid: false, error: 'Vui lòng nhập Mã giao dịch ngân hàng!' };
  }
  if (!paymentProofUrl || !String(paymentProofUrl).trim()) {
    return { isValid: false, error: 'Vui lòng nhập link ảnh hoặc tải biên lai chuyển khoản!' };
  }
  return { isValid: true };
}

/**
 * Method 2.4: Validate khi Manager yêu cầu bổ sung hồ sơ (REQUEST_MORE_INFO)
 * @param {Object} params
 * @returns {{ isValid: boolean, error?: string }}
 */
export function validateRequestMoreInfo({ requestInfoNote } = {}) {
  if (!requestInfoNote || !String(requestInfoNote).trim()) {
    return { isValid: false, error: 'Vui lòng ghi rõ nội dung hoặc giấy tờ cần bổ sung!' };
  }
  return { isValid: true };
}

// ==========================================
// 3. MODULE: IncidentLifecycleModule
// ==========================================

/**
 * Method 3.1: Xác định cờ trạng thái vòng đời của hồ sơ sự cố
 * @param {Object} incident
 * @returns {Object}
 */
export function determineIncidentStatus(incident = {}) {
  const rawStatus = (incident.raw_status || incident.status || '').toUpperCase();
  const normStatus = (incident.status || '').toUpperCase();
  const claimStatus = String(incident.claim_status || '').toUpperCase();
  const isClosedRejected =
    claimStatus === 'CLOSED_REJECTED' ||
    normStatus === 'CLOSED_REJECTED' ||
    rawStatus === 'CLOSED_REJECTED';
  const isRejected =
    isClosedRejected ||
    claimStatus === 'REJECTED' ||
    normStatus === 'REJECTED' ||
    rawStatus === 'REJECTED' ||
    Boolean(incident.rejection_reason) ||
    Boolean(incident.resolution_note && String(incident.resolution_note).includes('Từ chối bồi thường'));
  const isPaid =
    !isRejected &&
    (claimStatus === 'PAID' || normStatus === 'PAID' || rawStatus === 'PAID');
  const isClosedCompensated =
    !isPaid &&
    !isRejected &&
    (claimStatus === 'CLOSED_COMPENSATED' ||
      normStatus === 'CLOSED_COMPENSATED' ||
      normStatus === 'DONE' ||
      (['DONE', 'CLOSED', 'RESOLVED'].includes(rawStatus) && !['APPROVED', 'PAID', 'PENDING'].includes(claimStatus)));
  const isApproved =
    !isClosedCompensated &&
    !isPaid &&
    !isRejected &&
    (normStatus === 'APPROVED' || rawStatus === 'APPROVED' || claimStatus === 'APPROVED');
  const isDone = isClosedCompensated || isClosedRejected || (isRejected && !claimStatus);
  const isPending = !isDone && !isApproved && !isRejected && !isPaid;
  const isNeedInfo = isPending && (claimStatus === 'NEED_INFO' || rawStatus === 'IN_PROGRESS');

  let badge = { color: 'orange', label: 'Chờ Quản lý xét duyệt' };
  if (isClosedRejected || (isRejected && isDone)) {
    badge = { color: 'red', label: 'Đã từ chối bồi thường (Đóng)' };
  } else if (isClosedCompensated) {
    badge = { color: 'green', label: 'Đã hoàn tất (Đóng)' };
  } else if (isPaid) {
    badge = { color: 'cyan', label: 'Đã chi trả (Chờ khách xác nhận)' };
  } else if (isApproved) {
    badge = { color: 'blue', label: 'Đã duyệt (Chờ chi trả)' };
  } else if (isRejected) {
    badge = { color: 'red', label: 'Đã từ chối (Chờ ĐPV gọi khách)' };
  } else if (isNeedInfo) {
    badge = { color: 'gold', label: 'Chờ bổ sung hồ sơ' };
  }

  return {
    isPending,
    isNeedInfo,
    isApproved,
    isPaid,
    isRejected,
    isPaymentClosed: isClosedCompensated,
    isDone,
    badge
  };
}

/**
 * Method 3.2: Kiểm tra điều kiện tiên quyết cho phép thực hiện hành động
 * @param {Object} params
 * @returns {boolean}
 */
export function canPerformAction({ currentStatus, action, isReadOnly = false } = {}) {
  if (isReadOnly) return false;

  const status = (currentStatus || '').toUpperCase();
  const act = (action || '').toUpperCase();

  // Hồ sơ đã DONE/CLOSED/RESOLVED/APPROVED/REJECTED không được thao tác thêm
  if (status === 'DONE' || status === 'CLOSED' || status === 'REJECTED' || status === 'RESOLVED' || status === 'APPROVED') {
    return false;
  }

  if (status === 'PENDING_APPROVAL' || status === 'REPORTED' || status === 'ESCALATED' || status === 'IN_PROGRESS') {
    if (['APPROVE', 'REJECT', 'REQUEST_MORE_INFO'].includes(act)) {
      return true;
    }
    if (act === 'RECORD_PAYMENT' || act === 'CLOSE') {
      return false;
    }
  }

  return false;
}

// ==========================================
// 4. MODULE: DecisionPayloadBuilderModule
// ==========================================

/**
 * Method 4.1: Đóng gói payload cho quyết định Phê duyệt (APPROVE)
 * @param {Object} params
 * @returns {Object}
 */
export function buildApprovalPayload({
  fault,
  compensationAmount,
  damagePercentage,
  goodsHandlingMethod,
  contractClauseRef,
  surveyOrgName,
  surveyReportNumber,
  surveyOrgReport,
  surveyReportFileUrl,
  resolutionNote
} = {}) {
  const cleanOrg = String(surveyOrgName || '').trim();
  const cleanNum = String(surveyReportNumber || '').trim();
  const cleanDisplay = buildSurveyReportDisplay(cleanOrg, cleanNum) || String(surveyOrgReport || '').trim();
  const cleanFileUrl = String(surveyReportFileUrl || '').trim();
  return {
    action: 'APPROVE',
    fault,
    approved_amount: Number(compensationAmount) || 0,
    damage_percentage: Number(damagePercentage) || 0,
    goods_handling_method: goodsHandlingMethod,
    contract_clause_ref: contractClauseRef,
    survey_org_name: cleanOrg || undefined,
    survey_report_number: cleanNum || undefined,
    survey_org_report: cleanDisplay || undefined,
    survey_report_file_url: cleanFileUrl || undefined,
    resolution_note: String(resolutionNote || '').trim()
  };
}

/**
 * Method 4.2: Đóng gói payload cho quyết định Từ chối (REJECT)
 * @param {Object} params
 * @returns {Object}
 */
export function buildRejectionPayload({
  rejectionReason,
  rejectionClause,
  contactHotline,
  surveyOrgName,
  surveyReportNumber,
  surveyOrgReport,
  surveyReportFileUrl
} = {}) {
  const reason = String(rejectionReason || '').trim();
  const clause = String(rejectionClause || '').trim();
  const hotline = String(contactHotline || '').trim();
  const cleanOrg = String(surveyOrgName || '').trim();
  const cleanNum = String(surveyReportNumber || '').trim();
  const cleanDisplay = buildSurveyReportDisplay(cleanOrg, cleanNum) || String(surveyOrgReport || '').trim();
  const cleanFileUrl = String(surveyReportFileUrl || '').trim();

  return {
    action: 'REJECT',
    fault: 'CUSTOMER',
    rejection_reason: reason,
    contract_clause_ref: clause,
    contact_hotline: hotline,
    ...(cleanOrg ? { survey_org_name: cleanOrg } : {}),
    ...(cleanNum ? { survey_report_number: cleanNum } : {}),
    ...(cleanDisplay ? { survey_org_report: cleanDisplay } : {}),
    ...(cleanFileUrl ? { survey_report_file_url: cleanFileUrl } : {}),
    resolution_note: `Từ chối bồi thường theo ${clause}. Lý do: ${reason}`
  };
}

/**
 * Method 4.3: Đóng gói payload cho việc Chi tiền & Đóng hồ sơ (CLOSE)
 * @param {Object} params
 * @returns {Object}
 */
export function buildPaymentClosingPayload({
  paymentDate,
  transactionCode,
  paymentProofUrl,
  approvedAmount
} = {}) {
  const date = paymentDate || new Date().toISOString().split('T')[0];
  const tx = String(transactionCode || '').trim();
  const proof = String(paymentProofUrl || '').trim();

  return {
    payment_date: date,
    transaction_code: tx,
    payment_proof_url: proof,
    ...(approvedAmount !== undefined ? { approved_amount: Number(approvedAmount) || 0 } : {}),
    close_note: `Đã hoàn tất chi tiền ngày ${date}. Mã GD: ${tx}`
  };
}
