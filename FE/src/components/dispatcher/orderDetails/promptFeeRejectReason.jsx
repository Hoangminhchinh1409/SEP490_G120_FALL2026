import React from 'react';
import { Modal, Input, message } from 'antd';

/**
 * Hỏi lý do khi Điều phối viên từ chối phụ phí tài xế đề xuất (máy chủ bắt buộc có lý do).
 * @returns {Promise<string|null>} lý do đã nhập, hoặc null nếu người dùng huỷ.
 */
export default function promptFeeRejectReason(feeLabel = '') {
  let reason = '';
  return new Promise((resolve) => {
    Modal.confirm({
      title: `Từ chối phụ phí${feeLabel ? ` ${feeLabel}` : ''}`,
      content: (
        <div className="mt-2 mb-5">
          <div className="text-sm text-gray-600 mb-2">Lý do sẽ được gửi cho tài xế đã đề xuất.</div>
          <Input.TextArea
            autoFocus
            rows={3}
            maxLength={255}
            showCount
            placeholder="VD: Ảnh biên lai không rõ số tiền"
            onChange={(e) => {
              reason = e.target.value;
            }}
          />
        </div>
      ),
      okText: 'Từ chối phụ phí',
      okButtonProps: { danger: true },
      cancelText: 'Huỷ',
      onOk: () => {
        const text = reason.trim();
        if (!text) {
          message.warning('Vui lòng nhập lý do từ chối.');
          return Promise.reject(new Error('missing reason'));
        }
        resolve(text);
        return undefined;
      },
      onCancel: () => resolve(null)
    });
  });
}
