"use client";
import React, { useState } from 'react';
import { Modal, Upload, Input, InputNumber, message } from 'antd';
import { PackageX, PackageMinus, PackageSearch, ImagePlus, Info, ShieldCheck, Send } from 'lucide-react';
import { orderApi } from '../../../api/orderApi';
import { uploadApi } from '../../../api/uploadApi';
import { formatVnd } from './trackingFormat';

// Quy tắc nhập khớp với BE createGuestClaimByToken (SRS BF-04, BR-35; tài liệu luồng khiếu nại)
export const CLAIM_RULES = {
  reasonMin: 20,
  reasonMax: 1000,
  maxPhotos: 5,
  maxPhotoMb: 10,
  maxAmount: 100000000000, // 100 tỷ đồng
  phoneRegex: /^0\d{9}$/,
};

const CLAIM_TYPES = [
  {
    value: 'Damage',
    title: 'Hư hỏng',
    desc: 'Hàng móp, vỡ, ướt, biến dạng',
    Icon: PackageX,
    placeholder: 'VD: 2/10 thùng bị móp góc, 1 thùng bị ướt, linh kiện bên trong vỡ màn hình. Phát hiện khi mở kiện lúc 15:00 ngày 02/12.',
    photoRequired: true,
  },
  {
    value: 'Shortage',
    title: 'Thiếu hàng',
    desc: 'Số kiện / số lượng không đủ',
    Icon: PackageMinus,
    placeholder: 'VD: Vận đơn ghi 10 kiện nhưng chỉ nhận 8 kiện; thiếu 2 kiện mã hàng ABC-01.',
    photoRequired: false,
  },
  {
    value: 'Loss',
    title: 'Thất lạc / Mất',
    desc: 'Không nhận được hàng',
    Icon: PackageSearch,
    placeholder: 'VD: Đơn báo đã giao nhưng bên nhận không nhận được bất kỳ kiện hàng nào.',
    photoRequired: false,
  },
];

const normalizePhone = (v) => String(v || '').replace(/[\s.\-()]/g, '').replace(/^\+84/, '0');

// Kiểm tra ảnh trước khi tải lên (BR-35: JPG/PNG, ≤ 10 MB)
export const beforeClaimPhotoUpload = (file) => {
  const okType = ['image/jpeg', 'image/png'].includes(file.type);
  if (!okType) {
    message.error('Chỉ nhận ảnh JPG hoặc PNG.');
    return Upload.LIST_IGNORE;
  }
  if (file.size > CLAIM_RULES.maxPhotoMb * 1024 * 1024) {
    message.error(`Ảnh vượt quá ${CLAIM_RULES.maxPhotoMb} MB.`);
    return Upload.LIST_IGNORE;
  }
  return true;
};

// Tải ảnh minh chứng lên Cloudinary bằng tracking token (khách không đăng nhập)
export const makeClaimPhotoUploader = (token) => async ({ file, onSuccess, onError }) => {
  try {
    const uploaded = await uploadApi.uploadToCloudinary(file, 'nexlog/claims', {
      requireAuthCookie: false,
      trackingToken: token,
    });
    onSuccess?.({ url: uploaded.url });
  } catch (err) {
    message.error(err?.message || 'Không tải được ảnh lên.');
    onError?.(err);
  }
};

export const Field = ({ label, required, hint, error, children, counter }) => (
  <div className="flex flex-col gap-1.5">
    <div className="flex items-baseline justify-between gap-2">
      <label className="text-sm font-semibold text-slate-800">
        {label}
        {required ? <span className="text-red-500"> *</span> : <span className="font-normal text-slate-400"> (không bắt buộc)</span>}
      </label>
      {counter}
    </div>
    {children}
    {error ? <p className="m-0 text-xs text-red-600">{error}</p> : hint ? <p className="m-0 text-xs text-slate-500">{hint}</p> : null}
  </div>
);

export const SectionTitle = ({ step, children }) => (
  <div className="flex items-center gap-2">
    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0056a0] text-xs font-bold text-white">{step}</span>
    <h3 className="m-0 text-sm font-bold uppercase tracking-wider text-slate-700">{children}</h3>
  </div>
);

// Trang cha chỉ render component khi mở form → mỗi lần mở là một form mới (không cần effect để reset)
export default function ClaimRequestModal({ open, onClose, order, token, onSubmitted }) {
  const [claimType, setClaimType] = useState('Damage');
  const [contactName, setContactName] = useState(order?.customer || '');
  const [contactPhone, setContactPhone] = useState('');
  const [amount, setAmount] = useState(null);
  const [reason, setReason] = useState('');
  const [fileList, setFileList] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState(false);

  const typeCfg = CLAIM_TYPES.find((t) => t.value === claimType) || CLAIM_TYPES[0];
  const uploadedUrls = fileList.map((f) => f.url || f.response?.url).filter(Boolean);
  const uploading = fileList.some((f) => f.status === 'uploading');
  const phone = normalizePhone(contactPhone);
  const reasonLen = reason.trim().length;
  const declared = order?.claimDeclaredValue || null;

  const errors = {
    contactName: !contactName.trim() ? 'Vui lòng nhập họ tên người liên hệ.' : null,
    contactPhone: !phone
      ? 'Vui lòng nhập số điện thoại để Điều phối viên liên hệ.'
      : !CLAIM_RULES.phoneRegex.test(phone)
        ? 'Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.'
        : null,
    reason:
      reasonLen < CLAIM_RULES.reasonMin
        ? `Mô tả tối thiểu ${CLAIM_RULES.reasonMin} ký tự (hiện ${reasonLen}).`
        : null,
    photos: typeCfg.photoRequired && uploadedUrls.length === 0 ? 'Cần ít nhất 1 ảnh hàng hóa bị hư hỏng.' : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const showError = (key) => (touched ? errors[key] : null);

  const handleSubmit = async () => {
    setTouched(true);
    if (uploading) {
      message.warning('Vui lòng chờ ảnh tải lên xong.');
      return;
    }
    if (hasErrors) {
      message.warning('Vui lòng kiểm tra lại các ô được đánh dấu.');
      return;
    }
    try {
      setSubmitting(true);
      const res = await orderApi.submitGuestClaim(token, {
        claim_type: claimType,
        amount: amount !== null && amount !== undefined ? Number(amount) : 0,
        reason: reason.trim(),
        submitted_by_name: contactName.trim(),
        submitted_by_phone: phone,
        evidence_photos: uploadedUrls,
      });
      message.success(res?.message || 'Đã gửi yêu cầu bồi thường. NEXLOG sẽ liên hệ Quý khách sớm.');
      onClose();
      await onSubmitted?.();
    } catch (err) {
      message.error(err?.message || 'Không thể gửi yêu cầu bồi thường.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={680}
      centered
      destroyOnHidden
      title={null}
      footer={null}
      styles={{ body: { padding: 0 } }}
    >
      <div className="flex max-h-[85vh] flex-col">
        <header className="border-b border-slate-100 px-6 pb-4 pt-5 pr-12">
          <div className="text-xs uppercase tracking-wider text-slate-500">Đơn hàng {order?.id}</div>
          <h2 className="m-0 mt-0.5 text-lg font-bold text-slate-900">Gửi yêu cầu bồi thường</h2>
          <p className="m-0 mt-1 text-sm text-slate-500">
            Điền thông tin thiệt hại, NEXLOG sẽ thẩm định và phản hồi qua email / điện thoại.
          </p>
        </header>

        <div className="flex flex-col gap-6 overflow-y-auto px-6 py-5">
          {/* 1. Loại khiếu nại */}
          <section className="flex flex-col gap-3">
            <SectionTitle step={1}>Loại thiệt hại</SectionTitle>
            <div role="radiogroup" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {CLAIM_TYPES.map((t) => {
                const active = t.value === claimType;
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`${t.title}: ${t.desc}`}
                    onClick={() => setClaimType(t.value)}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 text-left transition-colors ${
                      active ? 'border-[#0056a0] bg-blue-50/60' : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${active ? 'bg-[#0056a0] text-white' : 'bg-slate-100 text-slate-500'}`}>
                      <t.Icon size={18} />
                    </span>
                    <span className="min-w-0">
                      <span className={`block text-sm font-bold ${active ? 'text-[#0056a0]' : 'text-slate-800'}`}>{t.title}</span>
                      <span className="block text-xs leading-snug text-slate-500">{t.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Chi tiết thiệt hại */}
          <section className="flex flex-col gap-4">
            <SectionTitle step={2}>Chi tiết thiệt hại</SectionTitle>

            <Field
              label="Mô tả thiệt hại"
              required
              error={showError('reason')}
              hint="Ghi rõ số kiện / sản phẩm bị ảnh hưởng, tình trạng và thời điểm phát hiện."
              counter={
                <span className={`text-xs ${reasonLen > CLAIM_RULES.reasonMax ? 'text-red-600' : 'text-slate-400'}`}>
                  {reasonLen}/{CLAIM_RULES.reasonMax}
                </span>
              }
            >
              <Input.TextArea
                rows={4}
                maxLength={CLAIM_RULES.reasonMax}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={typeCfg.placeholder}
                status={showError('reason') ? 'error' : undefined}
              />
            </Field>

            <Field
              label={`Ảnh minh chứng (tối đa ${CLAIM_RULES.maxPhotos} ảnh)`}
              required={typeCfg.photoRequired}
              error={showError('photos')}
              hint={`JPG hoặc PNG, mỗi ảnh tối đa ${CLAIM_RULES.maxPhotoMb} MB. Nên chụp cả bao bì, tem nhãn và phần hàng bị ảnh hưởng.`}
            >
              <Upload
                listType="picture-card"
                maxCount={CLAIM_RULES.maxPhotos}
                multiple
                accept="image/jpeg,image/png"
                fileList={fileList}
                beforeUpload={beforeClaimPhotoUpload}
                onChange={({ fileList: next }) => setFileList(next)}
                customRequest={makeClaimPhotoUploader(token)}
              >
                {fileList.length >= CLAIM_RULES.maxPhotos ? null : (
                  <div className="flex flex-col items-center gap-1 text-slate-500">
                    <ImagePlus size={20} />
                    <span className="text-xs">Thêm ảnh</span>
                  </div>
                )}
              </Upload>
            </Field>

            <Field
              label="Số tiền đề nghị bồi thường"
              hint={
                declared
                  ? `Tham khảo: không vượt giá trị hàng đã khai báo ${formatVnd(declared)}.`
                  : 'Dùng để tham khảo; mức bồi thường cuối cùng do NEXLOG xác định sau giám định.'
              }
              error={declared && Number(amount) > declared ? `Cao hơn giá trị khai báo ${formatVnd(declared)}; phần vượt sẽ không được bồi thường.` : null}
            >
              <InputNumber
                style={{ width: '100%' }}
                min={0}
                max={CLAIM_RULES.maxAmount}
                step={100000}
                value={amount}
                onChange={setAmount}
                suffix="đ"
                formatter={(v) => (v ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '')}
                parser={(v) => (v ? v.replace(/\./g, '') : '')}
                placeholder="VD: 2.000.000"
              />
            </Field>
          </section>

          {/* 3. Người liên hệ */}
          <section className="flex flex-col gap-4">
            <SectionTitle step={3}>Người liên hệ</SectionTitle>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Họ tên" required error={showError('contactName')}>
                <Input
                  value={contactName}
                  maxLength={150}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Người gửi khiếu nại"
                  status={showError('contactName') ? 'error' : undefined}
                />
              </Field>
              <Field
                label="Số điện thoại"
                required
                error={showError('contactPhone')}
                hint="Điều phối viên gọi số này để xác minh và báo kết quả."
              >
                <Input
                  value={contactPhone}
                  inputMode="tel"
                  maxLength={15}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="VD: 0912345678"
                  status={showError('contactPhone') ? 'error' : undefined}
                />
              </Field>
            </div>
          </section>

          <div className="flex gap-3 rounded-xl border border-blue-100 bg-blue-50/70 p-3 text-xs leading-relaxed text-blue-900">
            <Info size={16} className="mt-0.5 shrink-0 text-blue-600" />
            <div>
              <b>Mức bồi thường tối đa:</b>{' '}
              {declared ? <>không vượt giá trị hàng đã khai báo <b>{formatVnd(declared)}</b>, </> : null}
              và trong hạn mức trách nhiệm theo hợp đồng (tối đa 500.000.000 đ/khiếu nại nếu không có hợp đồng). Số tiền
              đề nghị dùng để tham khảo; mức cuối cùng do NEXLOG xác định sau giám định.
            </div>
          </div>
        </div>

        <footer className="flex flex-col-reverse gap-3 border-t border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck size={14} className="shrink-0" /> Chỉ dùng để xử lý khiếu nại đơn này.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:flex-none"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || uploading}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-red-600 px-5 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
            >
              <Send size={16} />
              {submitting ? 'Đang gửi...' : uploading ? 'Đang tải ảnh...' : 'Gửi yêu cầu bồi thường'}
            </button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
