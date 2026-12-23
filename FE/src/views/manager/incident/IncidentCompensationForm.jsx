"use client";
import React, { useRef, useState } from 'react';
import { Input, Select, InputNumber, Space, Alert, Spin, message as antdMessage } from 'antd';
import { managerApi } from '../../../api/managerApi';
import { uploadApi } from '../../../api/uploadApi';

export default function IncidentCompensationForm({
  currentData,
  isPending,
  isNeedInfo = false,
  needInfoNote = null,
  isApproved = false,
  isPaid = false,
  isRejected,
  isDone,
  isReadOnly,
  isFormLocked: isFormLockedProp,
  submitting,
  damagePercentage,
  fault,
  surveyReportFileUrl,
  setSurveyReportFileUrl,
  uploadingSurveyReport = false,
  onUploadSurveyReportFile,
  goodsHandlingMethod,
  contractClauseRef,
  setContractClauseRef,
  compensationAmount,
  setCompensationAmount,
  resolutionNote,
  setResolutionNote,
  hasFrameworkContract,
  effectiveLiabilityCap,
  declaredValue,
  requestedClaimAmount = 0,
  suggestedAmount = null,
  customerEmailDisplay,
  handlePercentageChange,
  handleFaultChange,
  handleHandlingMethodChange,
  handleApproveCompensation,
  onOpenRejectModal,
  onOpenRequestInfoModal,
  onPaymentRecorded
}) {
  const isFormLocked = isFormLockedProp !== undefined ? isFormLockedProp : (!isPending || isReadOnly);
  const surveyFileInputRef = useRef(null);
  const paymentProofInputRef = useRef(null);
  const [txCodeInput, setTxCodeInput] = useState('');
  const [payDateInput, setPayDateInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [payProofUrl, setPayProofUrl] = useState('');
  const [payNoteInput, setPayNoteInput] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [recordedPaymentLocal, setRecordedPaymentLocal] = useState(null);

  const handleUploadPaymentProof = async (file) => {
    if (!file) return;
    setUploadingProof(true);
    try {
      const uploaded = await uploadApi.uploadFileDirect(file, 'nexlog/claims/payments', {
        requireAuthCookie: true
      });
      setPayProofUrl(uploaded.url);
      antdMessage.success('Đã tải biên lai chuyển khoản thành công!');
    } catch (err) {
      antdMessage.error(err?.message || 'Không thể tải biên lai chuyển khoản');
    } finally {
      setUploadingProof(false);
    }
  };

  const handleRecordPayment = async () => {
    const cleanTx = txCodeInput.trim();
    if (!cleanTx) {
      antdMessage.warning('Vui lòng nhập mã giao dịch chuyển khoản.');
      return;
    }
    const targetId = currentData?.raw_id || currentData?.id;
    if (!targetId) return;
    setRecordingPayment(true);
    try {
      await managerApi.closeIncidentCase(targetId, {
        transaction_code: cleanTx,
        payment_date: payDateInput || undefined,
        payment_proof_url: payProofUrl.trim() || undefined,
        close_note: payNoteInput.trim() || undefined
      });
      setRecordedPaymentLocal({
        transaction_code: cleanTx,
        payment_date: payDateInput,
        payment_proof_url: payProofUrl.trim() || null
      });
      antdMessage.success('Đã ghi nhận thanh toán bồi thường và gửi email thông báo cho khách hàng!');
      if (typeof onPaymentRecorded === 'function') {
        onPaymentRecorded();
      }
    } catch (err) {
      antdMessage.error(err?.message || 'Không thể ghi nhận thanh toán bồi thường');
    } finally {
      setRecordingPayment(false);
    }
  };
  const resolvedSurveyFileUrl = currentData?.survey_report_file_url || surveyReportFileUrl || '';
  const formatVnd = (v) => `${Number(v || 0).toLocaleString('vi-VN')} đ`;
  const hasApprovedAmount = compensationAmount !== null && compensationAmount !== undefined && compensationAmount !== '';
  const deviationFromSuggested =
    suggestedAmount !== null && hasApprovedAmount ? Number(compensationAmount) - suggestedAmount : 0;
  return (
    <>
      {/* THÔNG BÁO KHI HỒ SƠ ĐANG CHỜ BỔ SUNG THÔNG TIN / CHỨNG TỪ (NEED_INFO) */}
      {isPending && isNeedInfo && needInfoNote && (
        <Alert
          type="warning"
          showIcon
          title={<b className="text-xs">Hồ sơ đang ở trạng thái Chờ bổ sung chứng từ / minh chứng</b>}
          description={
            <p className="text-xs mt-0.5 text-amber-950 leading-relaxed m-0">
              <b>Nội dung đã yêu cầu bổ sung:</b> {needInfoNote}
            </p>
          }
          className="rounded-2xl p-3 border border-amber-300"
        />
      )}

      {/* MỤC 10: KẾT QUẢ GIÁM ĐỊNH (GIÁM ĐỊNH THỰC HIỆN NGOÀI HỆ THỐNG) */}
      <div className="p-4 bg-surface-container-low rounded-2xl border border-surface-container space-y-3 shadow-2xs">
        <div className="pb-1 border-b border-surface-container/60">
          <span className="font-bold text-primary uppercase text-xs tracking-wider">
            Kết quả giám định (giám định thực hiện ngoài hệ thống)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Cột 1: Tỷ lệ hàng hỏng (%) */}
          <div className="space-y-1.5">
            <label className="block font-bold text-primary text-xs">
              Tỷ lệ hàng hỏng (%) * :
            </label>
            <div className="space-y-2">
              <Space.Compact block className="w-full">
                <InputNumber
                  min={0}
                  max={100}
                  controls={false}
                  value={damagePercentage}
                  onChange={handlePercentageChange}
                  disabled={isFormLocked || goodsHandlingMethod === 'COMPANY_RECOVERY'}
                  placeholder="Nhập %"
                  style={{ width: '100%' }}
                  className="w-full font-mono font-bold text-center h-9 text-xs"
                />
                <span className="inline-flex items-center px-3 bg-surface-container border border-l-0 border-outline-variant/40 text-on-surface-variant font-bold text-xs rounded-r-lg select-none flex-shrink-0">
                  %
                </span>
              </Space.Compact>

              <div className="grid grid-cols-4 gap-1.5">
                {[10, 30, 50, 100].map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={isFormLocked || goodsHandlingMethod === 'COMPANY_RECOVERY'}
                    onClick={() => handlePercentageChange(p)}
                    className={`h-7.5 rounded-lg text-xs font-bold cursor-pointer border transition-all text-center flex items-center justify-center ${
                      damagePercentage === p
                        ? 'bg-secondary text-white border-secondary shadow-xs font-black'
                        : 'bg-surface-container-lowest border-surface-container hover:bg-surface-container text-primary'
                    }`}
                  >
                    {p}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Cột 2: Lỗi thuộc về */}
          <div className="space-y-1.5">
            <label className="block font-bold text-primary text-xs">
              Lỗi thuộc về * :
            </label>
            <Select
              value={fault}
              onChange={handleFaultChange}
              disabled={isFormLocked}
              placeholder="Chọn bên chịu trách nhiệm lỗi..."
              className="w-full h-9"
              options={[
                { value: 'COMPANY', label: 'Công ty vận chuyển (ALS)' },
                { value: 'CUSTOMER', label: 'Khách hàng' },
                { value: 'THIRD_PARTY', label: 'Bên thứ ba / Khách quan' }
              ]}
            />
            {fault === 'CUSTOMER' && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 leading-snug">
                Gợi ý: Lỗi thuộc Khách hàng → đã đưa mức bồi thường về 0 đ (có thể bấm Từ chối hoặc nhập hỗ trợ ngoại lệ).
              </p>
            )}
            {fault === 'THIRD_PARTY' && (
              <p className="text-[11px] text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-2 py-1 leading-snug">
                Lưu ý: Lỗi bên thứ ba/khách quan → đối chiếu điều khoản bất khả kháng &amp; quyền truy đòi trong hợp đồng.
              </p>
            )}
          </div>

          {/* Cột 3: Tệp / Ảnh biên bản giám định */}
          <div className="space-y-1.5">
            <label className="block font-bold text-primary text-xs">
              Tệp / Ảnh biên bản giám định * :
            </label>
            <input
              ref={surveyFileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file && onUploadSurveyReportFile) {
                  onUploadSurveyReportFile(file);
                }
              }}
            />

            {resolvedSurveyFileUrl ? (
              <div className="h-9 px-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                <a
                  href={resolvedSurveyFileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-emerald-800 font-bold hover:underline truncate"
                >
                  <span className="material-symbols-outlined text-[16px] shrink-0">description</span>
                  <span className="truncate">Xem biên bản giám định</span>
                </a>
                {!isFormLocked && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={uploadingSurveyReport}
                      onClick={() => surveyFileInputRef.current?.click()}
                      className="text-[11px] text-secondary font-bold hover:underline cursor-pointer px-1"
                    >
                      Đổi tệp
                    </button>
                    <button
                      type="button"
                      disabled={uploadingSurveyReport}
                      onClick={() => setSurveyReportFileUrl('')}
                      className="text-error hover:text-red-700 cursor-pointer inline-flex items-center"
                      title="Gỡ tệp biên bản"
                    >
                      <span className="material-symbols-outlined text-[15px]">close</span>
                    </button>
                  </div>
                )}
              </div>
            ) : !isFormLocked ? (
              <button
                type="button"
                disabled={uploadingSurveyReport}
                onClick={() => surveyFileInputRef.current?.click()}
                className="w-full h-9 px-3 rounded-xl border border-dashed border-secondary/60 bg-surface-container-lowest hover:bg-secondary/5 text-secondary font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
              >
                {uploadingSurveyReport ? (
                  <>
                    <Spin size="small" />
                    <span>Đang tải tệp lên...</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[16px]">upload_file</span>
                    <span>Tải lên biên bản (PDF / Ảnh)</span>
                  </>
                )}
              </button>
            ) : (
              <div className="h-9 px-3 rounded-xl bg-surface-container-lowest border border-surface-container flex items-center text-xs text-outline italic">
                Chưa đính kèm tệp biên bản
              </div>
            )}
          </div>
        </div>

        <p className="text-[11px] text-on-surface-variant italic pt-0.5">
          * Tải lên biên bản giám định (PDF, JPG, PNG, Word tối đa 10 MB). Bắt buộc đính kèm trước khi chốt bồi thường.
        </p>
      </div>

      {/* MỤC 11: HẠN MỨC VÀ CÁCH TÍNH THEO HỢP ĐỒNG (HỘP VÀNG HIGHLIGHT) */}
      <div className="p-3.5 bg-amber-500/10 rounded-2xl border border-amber-300 space-y-1.5 shadow-2xs">
        <span className="font-bold text-amber-950 uppercase text-xs tracking-wider block">
          Hạn mức và cách tính theo hợp đồng
        </span>
        {/* 3 con số đặt cạnh nhau: khách yêu cầu / hệ thống gợi ý / hạn mức */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-amber-950">
          <div className="p-2.5 bg-white/70 rounded-xl border border-amber-200 space-y-0.5">
            <span className="text-[11px] block">Khách yêu cầu</span>
            <b className="font-mono text-sm block">
              {Number(requestedClaimAmount) > 0 ? formatVnd(requestedClaimAmount) : 'Chưa ghi nhận số tiền'}
            </b>
          </div>
          <div className="p-2.5 bg-white/70 rounded-xl border border-amber-200 space-y-0.5">
            <span className="text-[11px] block">Hệ thống gợi ý</span>
            <b className="font-mono text-sm block text-secondary">
              {suggestedAmount !== null ? formatVnd(suggestedAmount) : '—'}
            </b>
            <span className="text-[11px] block leading-snug">
              {declaredValue === null || declaredValue === undefined || Number(declaredValue) <= 0
                ? 'Đơn chưa khai báo giá trị hàng, không tính được mức gợi ý.'
                : suggestedAmount === null
                  ? `Giá trị khai báo ${formatVnd(declaredValue)} — chọn % hư hỏng để tính.`
                  : goodsHandlingMethod === 'COMPANY_RECOVERY'
                    ? `100% giá trị khai báo ${formatVnd(declaredValue)}, áp trần.`
                    : `${formatVnd(declaredValue)} × ${Number(damagePercentage)}%, làm tròn 100.000 đ, áp trần.`}
            </span>
          </div>
          <div className="p-2.5 bg-white/70 rounded-xl border border-amber-200 space-y-0.5">
            <span className="text-[11px] block">Hạn mức áp dụng</span>
            <b className="font-mono text-sm block">{formatVnd(effectiveLiabilityCap)}</b>
            <span className="text-[11px] block leading-snug">
              {hasFrameworkContract ? 'Theo hợp đồng khung' : 'Khách vãng lai (mặc định)'}
            </span>
          </div>
        </div>
      </div>

      {/* MỤC 12, 13, 14: QUYẾT ĐỊNH CỦA NGƯỜI DUYỆT */}
      <div className="p-4 bg-surface-container-lowest rounded-2xl border border-surface-container space-y-3.5 shadow-2xs">
        <div className="pb-1 border-b border-surface-container/60">
          <span className="font-bold text-primary uppercase text-xs tracking-wider">
            Quyết định của người duyệt
          </span>
        </div>

        {/* Mục 12: Hướng xử lý */}
        <div className="space-y-1.5">
          <label className="block font-bold text-primary text-xs">
            Hướng xử lý * :
          </label>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <Select
              value={goodsHandlingMethod}
              onChange={(val) => handleHandlingMethodChange(val)}
              disabled={isFormLocked}
              placeholder="Chọn hướng xử lý bồi thường..."
              className="w-full sm:w-[420px] h-9"
              options={[
                { value: 'CUSTOMER_RETAIN', label: 'Bồi thường' },
                { value: 'COMPANY_RECOVERY', label: 'Lấy hàng về và bồi thường' }
              ]}
            />
            <span className="text-[11px] text-on-surface-variant italic">
              (Bồi thường - Giao phần hàng tốt và bồi thường phần hỏng · Lấy hàng về và bồi thường)
            </span>
          </div>
        </div>

        {/* Điều khoản hợp đồng viện dẫn */}
        <div className="space-y-1.5">
          <label className="block font-bold text-primary text-xs">
            Điều khoản Hợp đồng viện dẫn:
          </label>
          <Input
            value={contractClauseRef}
            onChange={(e) => setContractClauseRef(e.target.value)}
            disabled={isFormLocked}
            placeholder="VD: Điều 8.2 - Bồi thường thiệt hại hàng hóa (HĐVC-2026/01)"
            className="w-full sm:w-[420px] h-9 rounded-xl text-xs font-medium"
          />
        </div>

        {/* Mục 13: Số tiền duyệt (đ) */}
        <div className="space-y-1.5">
          <label className="block font-bold text-primary text-xs">
            Số tiền duyệt (đ) * :
          </label>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="w-full sm:w-[420px]">
              <Space.Compact block className="w-full">
                <InputNumber
                  min={0}
                  step={500000}
                  controls={false}
                  value={compensationAmount}
                  onChange={(val) => setCompensationAmount(val === null || val === undefined ? null : Number(val))}
                  disabled={isFormLocked}
                  placeholder="Nhập số tiền chốt bồi thường..."
                  formatter={(val) => (val !== undefined && val !== null && val !== '') ? `${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : ''}
                  parser={(val) => String(val || '').replace(/\./g, '')}
                  style={{ width: '100%' }}
                  className="w-full font-mono font-bold text-sm text-error h-9 text-right pr-2 [&_input]:text-right"
                />
                <span className="inline-flex items-center px-3 bg-surface-container border border-l-0 border-outline-variant/40 text-on-surface-variant font-bold text-xs rounded-r-lg select-none font-mono flex-shrink-0">
                  đ
                </span>
              </Space.Compact>
            </div>
            <span className="text-[11px] text-on-surface-variant italic">
              Mặc định bằng mức hệ thống gợi ý, người duyệt có thể sửa kèm lý do.
            </span>
          </div>
          {!isFormLocked && deviationFromSuggested !== 0 && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 leading-snug w-full sm:w-[420px]">
              {deviationFromSuggested > 0 ? 'Cao hơn' : 'Thấp hơn'} mức gợi ý {formatVnd(Math.abs(deviationFromSuggested))} — ghi rõ lý do điều chỉnh trong ô Nhận xét.
            </p>
          )}
          {!isFormLocked && hasApprovedAmount && Number(compensationAmount) > effectiveLiabilityCap && (
            <p className="text-[11px] text-error bg-red-50 border border-red-200 rounded-lg px-2 py-1 leading-snug font-bold w-full sm:w-[420px]">
              ⚠ Vượt hạn mức trách nhiệm {formatVnd(effectiveLiabilityCap)} — cần lý do ngoại lệ.
            </p>
          )}
        </div>

        {/* Mục 14: Nhận xét của người duyệt */}
        <div className="space-y-1.5">
          <label className="block font-bold text-primary text-xs">
            Nhận xét * <span className="font-normal text-on-surface-variant">(Bắt buộc khi từ chối, khi sửa số tiền, hoặc vượt hạn mức)</span>:
          </label>
          <Input.TextArea
            rows={3}
            maxLength={500}
            showCount
            value={resolutionNote}
            onChange={(e) => setResolutionNote(e.target.value)}
            disabled={isFormLocked}
            placeholder="Nhập nhận xét; khi từ chối đây là lý do gửi cho khách..."
            className="rounded-xl text-xs p-3 leading-relaxed border-surface-container focus:border-secondary transition-colors"
          />
        </div>

        <div className="pt-1 text-[11px] text-error font-semibold">
          * Vui lòng kiểm tra kỹ kết quả giám định và căn cứ hợp đồng trước khi ban hành quyết định.
        </div>

        {/* CỤM NÚT HÀNH ĐỘNG (MỤC 15, 16, 17) */}
        {isPending && !isReadOnly ? (
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-surface-container/60">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {/* Nút 15: Từ chối bồi thường */}
              <button
                type="button"
                onClick={onOpenRejectModal}
                disabled={submitting}
                className="w-full sm:w-auto h-10 px-4 rounded-xl bg-red-100 hover:bg-red-200 text-error font-bold cursor-pointer transition-all border border-red-300 inline-flex items-center justify-center gap-1.5 text-xs shadow-2xs"
              >
                <span className="material-symbols-outlined text-[18px]">cancel</span>
                <span>Từ chối bồi thường</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
              {/* Nút 16: Yêu cầu bổ sung hồ sơ */}
              <button
                type="button"
                onClick={onOpenRequestInfoModal}
                disabled={submitting}
                className="w-full sm:w-auto h-10 px-5 rounded-xl bg-surface-container hover:bg-surface-container-high text-primary font-bold cursor-pointer transition-all border border-surface-container-highest inline-flex items-center justify-center gap-1.5 text-xs shadow-2xs"
              >
                <span className="material-symbols-outlined text-[18px]">contact_support</span>
                <span>Yêu cầu bổ sung hồ sơ</span>
              </button>

              {/* Nút 17: Chốt bồi thường */}
              <button
                type="button"
                onClick={handleApproveCompensation}
                disabled={submitting}
                className="w-full sm:w-auto h-10 px-6 rounded-xl bg-secondary hover:bg-blue-700 text-white font-bold cursor-pointer transition-all shadow-xs inline-flex items-center justify-center gap-1.5 text-xs hover:scale-102"
              >
                <span className="material-symbols-outlined text-[18px]">task_alt</span>
                <span>{submitting ? 'Đang lưu...' : 'Chốt bồi thường'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className={`pt-2.5 mt-1 border-t border-surface-container/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-bold ${
            isRejected ? 'text-error' : isPaid ? 'text-cyan-700' : isApproved ? 'text-blue-700' : 'text-emerald-700'
          }`}>
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px]">
                {isRejected ? 'block' : isPaid ? 'payments' : isApproved ? 'hourglass_top' : 'lock'}
              </span>
              <span>
                {isRejected
                  ? (isDone ? 'Đã ban hành quyết định Từ chối bồi thường · Hồ sơ đã khóa' : 'Đã từ chối bồi thường · Chờ ĐPV gọi điện thông báo khách hàng')
                  : isPaid
                    ? 'Đã chuyển khoản chi trả · Chờ khách hàng xác nhận nhận tiền (tự đóng sau 7 ngày)'
                    : isApproved
                      ? 'Đã phê duyệt bồi thường · Chờ ĐPV gọi khách & Quản lý ghi nhận chi trả'
                      : Number(currentData.approved_compensation_amount || compensationAmount) > 0
                        ? '✔ Đã chốt mức bồi thường & hoàn tất chi trả · Hồ sơ đã đóng'
                        : '✔ Sự cố đã xử lý hoàn tất (không phát sinh chi trả) · Hồ sơ đã khóa'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* KHI ĐÃ XÉT DUYỆT / CHI TRẢ / ĐÓNG: READ-ONLY SUMMARY KẾT QUẢ */}
      {!isPending && (
        <div className="p-4 bg-emerald-500/5 rounded-2xl border border-emerald-400/40 space-y-3 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-emerald-200/70">
            <span className="font-bold text-primary uppercase text-xs flex items-center gap-2 tracking-wide">
              <span className={`material-symbols-outlined text-[20px] ${isRejected ? 'text-error' : isPaid ? 'text-cyan-600' : isApproved ? 'text-blue-600' : 'text-emerald-600'}`}>
                {isRejected ? 'cancel' : isPaid ? 'payments' : isApproved ? 'pending_actions' : 'verified'}
              </span>
              {isRejected
                ? (isDone ? 'Hồ sơ bồi thường đã đóng (Từ chối)' : 'Đã từ chối bồi thường (Chờ ĐPV gọi khách)')
                : isPaid
                  ? 'Đã chi trả bồi thường (Chờ khách xác nhận)'
                  : isApproved
                    ? 'Đã duyệt bồi thường (Chờ gọi khách & chi trả)'
                    : 'Quyết định Chốt Bồi thường & Hoàn tất'}
            </span>
            {(currentData.closed_at || currentData.resolved_time) && (
              <span className="text-[11px] text-outline font-mono">
                Cập nhật lúc: {new Date(currentData.closed_at || currentData.resolved_time).toLocaleString('vi-VN')}
              </span>
            )}
          </div>

          {isRejected || currentData.rejection_reason ? (
            <Alert
              type="error"
              showIcon
              title={<b className="text-xs">ĐÃ TỪ CHỐI BỒI THƯỜNG</b>}
              description={
                <div className="text-xs mt-1 space-y-1 leading-relaxed">
                  <p>• Điều khoản viện dẫn: <b>{currentData.contract_clause_ref || contractClauseRef}</b></p>
                  <p>• Lý do từ chối: {currentData.rejection_reason || resolutionNote}</p>
                  {resolvedSurveyFileUrl && (
                    <p>
                      • Biên bản giám định:{' '}
                      <a href={resolvedSurveyFileUrl} target="_blank" rel="noopener noreferrer" className="text-error font-bold underline">
                        Xem tệp biên bản đính kèm
                      </a>
                    </p>
                  )}
                  <p>• Hotline hỗ trợ khiếu nại: <b className="font-mono text-primary font-bold">{currentData.contact_hotline || '1900 3133'}</b></p>
                </div>
              }
              className="rounded-xl p-3 border border-red-200"
            />
          ) : Number(currentData.approved_compensation_amount || compensationAmount) > 0 ? (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 bg-white rounded-xl border border-emerald-200/80 space-y-0.5">
                  <span className="text-[11px] text-on-surface-variant block">Mức bồi thường đã duyệt:</span>
                  <strong className="text-error font-mono text-base font-black block">
                    {Number(currentData.approved_compensation_amount || compensationAmount).toLocaleString('vi-VN')} đ
                  </strong>
                </div>

                <div className="p-3 bg-white rounded-xl border border-emerald-200/80 space-y-0.5">
                  <span className="text-[11px] text-on-surface-variant block">Email thông báo khách hàng:</span>
                  <strong className="text-emerald-700 font-bold block">
                    {currentData.customer_email || customerEmailDisplay || 'Chưa có email'}
                  </strong>
                </div>

                <div className="p-3 bg-white rounded-xl border border-emerald-200/80 space-y-0.5">
                  <span className="text-[11px] text-on-surface-variant block">Trạng thái luồng xử lý:</span>
                  <strong className={`${isPaid ? 'text-cyan-700' : isApproved ? 'text-blue-700' : 'text-emerald-700'} font-bold block`}>
                    {isPaid
                      ? 'Đã chuyển khoản (Chờ khách xác nhận)'
                      : isApproved
                        ? 'Đã duyệt (Chờ ĐPV gọi khách & chi trả)'
                        : 'Đã chốt & Kết thúc luồng'}
                  </strong>
                </div>
              </div>

              {(currentData.transaction_code || currentData.payment_proof_url || recordedPaymentLocal) && (
                <div className="p-3 bg-cyan-50/70 rounded-xl border border-cyan-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-cyan-950">Chứng từ thanh toán: </span>
                    <span className="font-mono">
                      {currentData.transaction_code || recordedPaymentLocal?.transaction_code || '—'}
                    </span>
                    {(currentData.payment_date || recordedPaymentLocal?.payment_date) && (
                      <span> · Ngày: <b>{currentData.payment_date || recordedPaymentLocal?.payment_date}</b></span>
                    )}
                  </div>
                  {(currentData.payment_proof_url || recordedPaymentLocal?.payment_proof_url) && (
                    <a
                      href={currentData.payment_proof_url || recordedPaymentLocal?.payment_proof_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-800 font-bold underline"
                    >
                      Xem biên lai chuyển khoản
                    </a>
                  )}
                </div>
              )}

              {/* BUG-UI-13: Form ghi nhận thanh toán bồi thường khi đã duyệt (APPROVED) & chưa chi trả */}
              {isApproved && !isPaid && !isReadOnly && !recordedPaymentLocal && (
                <div className="p-3.5 bg-blue-50/60 rounded-xl border border-blue-200 space-y-2.5">
                  <div className="text-xs font-bold text-blue-950 uppercase tracking-wider">
                    Ghi nhận thanh toán bồi thường (Chuyển khoản cho khách hàng)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                        Mã giao dịch chuyển khoản <span className="text-red-500">*</span>
                      </label>
                      <Input
                        value={txCodeInput}
                        onChange={(e) => setTxCodeInput(e.target.value)}
                        placeholder="VD: FT26121400123456"
                        className="text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                        Ngày chuyển khoản
                      </label>
                      <Input
                        type="date"
                        value={payDateInput}
                        onChange={(e) => setPayDateInput(e.target.value)}
                        className="text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      Biên lai / Ủy nhiệm chi (ảnh hoặc PDF)
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={paymentProofInputRef}
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadPaymentProof(f);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploadingProof}
                        onClick={() => paymentProofInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-white border border-blue-300 text-blue-800 font-bold text-xs hover:bg-blue-50 disabled:opacity-50"
                      >
                        {uploadingProof ? 'Đang tải lên...' : 'Tải biên lai lên'}
                      </button>
                      <Input
                        value={payProofUrl}
                        onChange={(e) => setPayProofUrl(e.target.value)}
                        placeholder="Hoặc dán link chứng từ chuyển khoản (https://...)"
                        className="flex-1 min-w-[200px] text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700 block mb-1">
                      Ghi chú chi trả (tùy chọn)
                    </label>
                    <Input
                      value={payNoteInput}
                      onChange={(e) => setPayNoteInput(e.target.value)}
                      placeholder="VD: Đã chuyển khoản đủ qua tài khoản công ty"
                      className="text-xs"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={recordingPayment || uploadingProof}
                      onClick={handleRecordPayment}
                      className="px-4 py-2 rounded-lg bg-blue-700 text-white font-bold text-xs hover:bg-blue-800 disabled:opacity-50"
                    >
                      {recordingPayment ? 'Đang ghi nhận...' : 'Xác nhận đã chi trả bồi thường'}
                    </button>
                  </div>
                </div>
              )}

              {resolvedSurveyFileUrl && (
                <div className="p-3 bg-white rounded-xl border border-emerald-200/80 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-primary">
                    Biên bản giám định đính kèm
                  </span>
                  <a
                    href={resolvedSurveyFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-xs hover:bg-emerald-100 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[15px]">description</span>
                    <span>Xem tệp biên bản</span>
                  </a>
                </div>
              )}

              <div className="p-3 bg-white rounded-xl border border-emerald-200/80 space-y-1">
                <span className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider block">
                  Nội dung / Căn cứ chốt bồi thường:
                </span>
                <p className="text-xs text-primary font-medium leading-relaxed">
                  {currentData.resolution_note || resolutionNote || 'Đã chốt mức bồi thường và gửi email thông báo cho khách hàng.'}
                </p>
              </div>
            </div>
          ) : (
            <Alert
              type="success"
              showIcon
              title={<b className="text-xs">Hồ sơ sự cố đã xử lý hoàn tất · Không phát sinh khoản chi bồi thường</b>}
              description={
                <p className="text-xs mt-1 text-slate-700 leading-relaxed">
                  {currentData.resolution_note || 'Sự cố đã được xử lý xong tại hiện trường và đóng hồ sơ.'}
                </p>
              }
              className="rounded-xl p-3 border border-emerald-200"
            />
          )}
        </div>
      )}
    </>
  );
}
