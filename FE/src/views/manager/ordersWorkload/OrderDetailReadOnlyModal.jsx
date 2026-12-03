"use client";
import React from 'react';
import { Modal, Spin, Tag } from 'antd';
import { displayOrEmpty } from './workloadUi';
import AccountingStatusCard from '../../../components/common/accounting/AccountingStatusCard';
import {
  getOrderStatusLabel,
  getOrderStatusColor,
  getDocumentStatusLabel,
  normalizeOrderStatus
} from '../../../utils/orderStatusLabels';

function Field({ label, children }) {
  return (
    <div>
      <span className="text-on-surface-variant block">{label}</span>
      {children}
    </div>
  );
}

export default function OrderDetailReadOnlyModal({ open, loading, detail, fallbackCode, onClose }) {
  const code = detail?.order_code || fallbackCode;
  return (
    <Modal
      title={
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">visibility</span>
          <span className="font-bold text-base text-primary">Chi tiết đơn hàng {code ? `#${code}` : ''}</span>
          <span className="text-[11px] font-semibold text-on-surface-variant bg-surface-container-low px-2 py-0.5 rounded">
            Chỉ xem
          </span>
        </div>
      }
      open={open}
      onCancel={onClose}
      footer={null}
      width={750}
    >
      {loading ? (
        <div className="py-12 flex justify-center"><Spin /></div>
      ) : detail ? (
        <div className="space-y-4 pt-2 text-xs">
          <div className="grid grid-cols-2 gap-3 bg-surface-container-low p-4 rounded-xl">
            <Field label="Mã vận đơn">
              <span className="font-bold font-mono text-primary text-sm">{detail.order_code}</span>
            </Field>
            <Field label="Trạng thái">
              <Tag color={getOrderStatusColor(detail.status)} className="font-bold mt-0.5">
                {getOrderStatusLabel(detail.status)}
              </Tag>
            </Field>
            <Field label="Khách hàng">
              <span className="font-bold text-primary">
                {displayOrEmpty(detail.customer_name || detail.customer?.company_name)}
              </span>
            </Field>
            <Field label="Điều phối phụ trách">
              <span className="font-bold text-primary">
                {detail.dispatcher?.full_name || detail.dispatcher?.username || 'Chưa gán'}
              </span>
            </Field>
            <Field label="Giá thỏa thuận">
              <span className="font-bold text-primary">
                {Number(detail.agreed_price || 0).toLocaleString('vi-VN')} đ
              </span>
            </Field>
            <Field label="Chứng từ">
              <Tag color={normalizeOrderStatus(detail.document_status) === 'APPROVED' ? 'green' : 'orange'}>
                {getDocumentStatusLabel(detail.document_status)}
              </Tag>
            </Field>
            <Field label="Người nhận">
              <span className="font-bold text-primary">{displayOrEmpty(detail.receiver_name)}</span>
            </Field>
            <Field label="Số điện thoại nhận">
              <span className="font-mono">{displayOrEmpty(detail.receiver_phone)}</span>
            </Field>
          </div>

          <div>
            <h4 className="font-bold text-primary mb-2 uppercase text-[11px] tracking-wide">Tuyến điểm</h4>
            <div className="p-3 bg-surface-container-low rounded-xl text-on-surface-variant space-y-1.5">
              <div>
                <span className="font-bold text-primary">Điểm lấy hàng:</span>{' '}
                {displayOrEmpty(detail.pickup_address || detail.pickup_location?.address)}
              </div>
              <div>
                <span className="font-bold text-primary">Điểm giao hàng:</span>{' '}
                {displayOrEmpty(detail.delivery_address || detail.delivery_location?.address)}
              </div>
              <div>
                <span className="font-bold text-primary">Thời gian tạo:</span>{' '}
                {detail.created_at ? new Date(detail.created_at).toLocaleString('vi-VN') : 'Chưa cập nhật'}
              </div>
            </div>
          </div>

          <AccountingStatusCard accounting={detail.accounting} />
        </div>
      ) : (
        <div className="py-6 text-center text-outline">Không có thông tin chi tiết.</div>
      )}
    </Modal>
  );
}
