"use client";
import React, { useState } from 'react';
import { Modal, Upload, Input, message } from 'antd';
import { ImagePlus, MessageSquareWarning, Send } from 'lucide-react';
import { orderApi } from '../../../api/orderApi';
import { Field, SectionTitle, beforeClaimPhotoUpload, makeClaimPhotoUploader, CLAIM_RULES } from './ClaimRequestModal';

// Khớp GUEST_CLAIM_RULES ở BE (claimQueryService.supplementGuestClaimByToken)
const SUPPLEMENT_RULES = { noteMin: 10, noteMax: 1000, photosPerSubmit: 5, photosTotal: 10 };

// Trang cha chỉ render khi mở → mỗi lần mở là form mới
export default function ClaimSupplementModal({ open, onClose, claim, token, onSubmitted }) {
  const [note, setNote] = useState('');
  const [fileList, setFileList] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState(false);

  const existingPhotos = Array.isArray(claim?.evidence_photos) ? claim.evidence_photos.length : 0;
  const photoSlots = Math.max(0, Math.min(SUPPLEMENT_RULES.photosPerSubmit, SUPPLEMENT_RULES.photosTotal - existingPhotos));
  const uploadedUrls = fileList.map((f) => f.url || f.response?.url).filter(Boolean);
  const uploading = fileList.some((f) => f.status === 'uploading');
  const noteLen = note.trim().length;
  const isNeedInfo = String(claim?.status || '').toUpperCase() === 'NEED_INFO';

  const error =
    noteLen < SUPPLEMENT_RULES.noteMin && uploadedUrls.length === 0
      ? `Nhập nội dung bổ sung (tối thiểu ${SUPPLEMENT_RULES.noteMin} ký tự) hoặc đính kèm ít nhất 1 ảnh.`
      : null;

  const handleSubmit = async () => {
    setTouched(true);
    if (uploading) {
      message.warning('Vui lòng chờ ảnh tải lên xong.');
      return;
    }
    if (error) return;
    try {
      setSubmitting(true);
      const res = await orderApi.supplementGuestClaim(token, claim.id, {
        note: note.trim(),
        evidence_photos: uploadedUrls,
      });
      message.success(res?.message || 'Đã bổ sung hồ sơ.');
      onClose();
      await onSubmitted?.();
    } catch (err) {
      message.error(err?.message || 'Không thể bổ sung hồ sơ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onCancel={onClose} width={620} centered destroyOnHidden title={null} footer={null} styles={{ body: { padding: 0 } }}>
      <div className="flex max-h-[85vh] flex-col">
        <header className="border-b border-slate-100 px-6 pb-4 pt-5 pr-12">
          <div className="text-xs uppercase tracking-wider text-slate-500">Hồ sơ {claim?.claim_code}</div>
          <h2 className="m-0 mt-0.5 text-lg font-bold text-slate-900">Bổ sung hồ sơ bồi thường</h2>
          <p className="m-0 mt-1 text-sm text-slate-500">
            Gửi thêm thông tin hoặc ảnh để NEXLOG thẩm định nhanh và chính xác hơn.
          </p>
        </header>

        <div className="flex flex-col gap-5 overflow-y-auto px-6 py-5">
          {isNeedInfo && claim?.review_comment && (
            <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              <MessageSquareWarning size={18} className="mt-0.5 shrink-0 text-amber-600" />
              <div>
                <div className="font-bold">NEXLOG cần Quý khách bổ sung:</div>
                <p className="m-0 mt-0.5 leading-relaxed">{claim.review_comment}</p>
              </div>
            </div>
          )}

          <section className="flex flex-col gap-4">
            <SectionTitle step={1}>Nội dung bổ sung</SectionTitle>
            <Field
              label="Thông tin bổ sung"
              required={uploadedUrls.length === 0}
              error={touched ? error : null}
              hint="VD: số lượng kiện hư hỏng chính xác, hóa đơn giá trị hàng, thời điểm phát hiện..."
              counter={<span className="text-xs text-slate-400">{noteLen}/{SUPPLEMENT_RULES.noteMax}</span>}
            >
              <Input.TextArea
                rows={4}
                maxLength={SUPPLEMENT_RULES.noteMax}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Nhập nội dung bổ sung cho hồ sơ..."
                status={touched && error ? 'error' : undefined}
              />
            </Field>
          </section>

          <section className="flex flex-col gap-4">
            <SectionTitle step={2}>Ảnh bổ sung</SectionTitle>
            <Field
              label={`Ảnh minh chứng (còn thêm được ${photoSlots} ảnh)`}
              hint={`JPG hoặc PNG, mỗi ảnh tối đa ${CLAIM_RULES.maxPhotoMb} MB. Hồ sơ đang có ${existingPhotos} ảnh.`}
            >
              {photoSlots > 0 ? (
                <Upload
                  listType="picture-card"
                  maxCount={photoSlots}
                  multiple
                  accept="image/jpeg,image/png"
                  fileList={fileList}
                  beforeUpload={beforeClaimPhotoUpload}
                  onChange={({ fileList: next }) => setFileList(next)}
                  customRequest={makeClaimPhotoUploader(token)}
                >
                  {fileList.length >= photoSlots ? null : (
                    <div className="flex flex-col items-center gap-1 text-slate-500">
                      <ImagePlus size={20} />
                      <span className="text-xs">Thêm ảnh</span>
                    </div>
                  )}
                </Upload>
              ) : (
                <p className="m-0 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                  Hồ sơ đã đủ {SUPPLEMENT_RULES.photosTotal} ảnh. Nếu cần gửi thêm, vui lòng liên hệ Hotline 1900 3133.
                </p>
              )}
            </Field>
          </section>
        </div>

        <footer className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || uploading}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#0056a0] px-5 py-2 text-sm font-bold text-white hover:bg-[#004785] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Send size={16} />
            {submitting ? 'Đang gửi...' : uploading ? 'Đang tải ảnh...' : 'Gửi bổ sung'}
          </button>
        </footer>
      </div>
    </Modal>
  );
}
