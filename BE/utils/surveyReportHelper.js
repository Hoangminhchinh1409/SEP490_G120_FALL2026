/**
 * Helper chuẩn hóa & phân tách thông tin Biên bản giám định lưu trong compensation_claims.assessment_result
 * Định dạng lưu tương thích ngược (không cần migration DB):
 *   "<Đơn vị giám định> - <Số biên bản> [FILE:<https://...>]"
 */

const FILE_MARKER_REGEX = /\s*\[FILE:(https?:\/\/[^\]]+)\]\s*$/i;
const MAX_ORG_LEN = 120;
const MAX_REPORT_NUM_LEN = 80;
const MAX_COMBINED_LEN = 250;

const parseSurveyReportField = (rawValue) => {
  const raw = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!raw) {
    return {
      survey_org_name: null,
      survey_report_number: null,
      survey_org_report: null,
      survey_report_file_url: null
    };
  }

  let fileUrl = null;
  let text = raw;
  const fileMatch = FILE_MARKER_REGEX.exec(raw);
  if (fileMatch) {
    fileUrl = fileMatch[1].trim();
    text = raw.slice(0, fileMatch.index).trim();
  }

  let orgName = null;
  let reportNumber = null;
  if (text) {
    const sepIdx = text.indexOf(' - ');
    if (sepIdx > 0) {
      orgName = text.slice(0, sepIdx).trim() || null;
      reportNumber = text.slice(sepIdx + 3).trim() || null;
    } else {
      orgName = text;
    }
  }

  return {
    survey_org_name: orgName,
    survey_report_number: reportNumber,
    survey_org_report: text || null,
    survey_report_file_url: fileUrl
  };
};

const extractSurveyInput = (payload = {}) => {
  const hasAnySurveyKey =
    payload.survey_org_name !== undefined ||
    payload.survey_report_number !== undefined ||
    payload.survey_org_report !== undefined ||
    payload.assessment_result !== undefined ||
    payload.survey_report_file_url !== undefined;

  const rawOrg = typeof payload.survey_org_name === 'string' ? payload.survey_org_name.trim().slice(0, MAX_ORG_LEN) : '';
  const rawNum =
    typeof payload.survey_report_number === 'string'
      ? payload.survey_report_number.trim().slice(0, MAX_REPORT_NUM_LEN)
      : '';
  const rawCombinedInput =
    typeof payload.survey_org_report === 'string'
      ? payload.survey_org_report.trim()
      : typeof payload.assessment_result === 'string'
        ? payload.assessment_result.trim()
        : '';

  const parsedCombined = parseSurveyReportField(rawCombinedInput);

  const orgName = rawOrg || parsedCombined.survey_org_name || null;
  const reportNumber = rawNum || parsedCombined.survey_report_number || null;

  let displayText = '';
  if (rawOrg && rawNum) {
    displayText = `${rawOrg} - ${rawNum}`;
  } else if (rawCombinedInput) {
    displayText = parsedCombined.survey_org_report || '';
  } else if (rawOrg) {
    displayText = rawOrg;
  } else if (rawNum) {
    displayText = rawNum;
  }
  displayText = displayText.trim().slice(0, MAX_COMBINED_LEN);

  const rawFileUrl =
    typeof payload.survey_report_file_url === 'string'
      ? payload.survey_report_file_url.trim()
      : parsedCombined.survey_report_file_url || '';

  return {
    hasAnySurveyKey,
    orgName,
    reportNumber,
    displayText: displayText || null,
    fileUrl: rawFileUrl || null
  };
};

const serializeSurveyReportField = ({ displayText, fileUrl }) => {
  const cleanText = typeof displayText === 'string' ? displayText.trim().slice(0, MAX_COMBINED_LEN) : '';
  const cleanUrl = typeof fileUrl === 'string' ? fileUrl.trim() : '';
  if (!cleanText && !cleanUrl) return null;
  if (cleanUrl && /^https?:\/\//i.test(cleanUrl)) {
    return cleanText ? `${cleanText} [FILE:${cleanUrl}]` : `[FILE:${cleanUrl}]`;
  }
  return cleanText || null;
};

const validateSurveyReportForApproval = (payload = {}, existingRaw = null) => {
  const incoming = extractSurveyInput(payload);
  const existing = parseSurveyReportField(existingRaw);

  const orgName = incoming.orgName || existing.survey_org_name;
  const reportNumber = incoming.reportNumber || existing.survey_report_number;
  const displayText = incoming.displayText || existing.survey_org_report;
  const fileUrl = incoming.fileUrl || existing.survey_report_file_url;

  const sentSplitFields =
    payload.survey_org_name !== undefined || payload.survey_report_number !== undefined;

  if (sentSplitFields) {
    if (!orgName) {
      return { valid: false, message: 'Vui lòng nhập Đơn vị giám định trước khi chốt bồi thường.' };
    }
    if (!reportNumber) {
      return { valid: false, message: 'Vui lòng nhập Số biên bản giám định trước khi chốt bồi thường.' };
    }
  } else if (!displayText) {
    return {
      valid: false,
      message: 'Vui lòng nhập Đơn vị giám định và Số biên bản giám định trước khi chốt bồi thường.'
    };
  }

  if (!fileUrl) {
    return {
      valid: false,
      message: 'Vui lòng tải lên tệp hoặc ảnh Biên bản giám định trước khi chốt bồi thường.'
    };
  }

  if (!/^https?:\/\//i.test(fileUrl) && !/^data:/i.test(fileUrl)) {
    return {
      valid: false,
      message: 'Đường dẫn tệp Biên bản giám định không hợp lệ.'
    };
  }

  return {
    valid: true,
    orgName,
    reportNumber,
    displayText,
    fileUrl
  };
};

module.exports = {
  parseSurveyReportField,
  extractSurveyInput,
  serializeSurveyReportField,
  validateSurveyReportForApproval
};
