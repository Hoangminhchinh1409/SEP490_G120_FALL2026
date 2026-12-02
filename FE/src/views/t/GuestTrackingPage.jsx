"use client";
import React, { useState, useEffect, useCallback } from 'react';
import { Upload, Button, Alert, Modal, Result, Spin, message, Input, InputNumber, Select } from 'antd';
import { Upload as LucideUpload } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { fetchWithoutAuth } from '../../api/apiClient';
import { orderApi } from '../../api/orderApi';
import { uploadApi } from '../../api/uploadApi';
import TrackingHeader from './tracking/TrackingHeader';
import TrackingNotices from './tracking/TrackingNotices';
import TrackingInfoCards from './tracking/TrackingInfoCards';
import TrackingClaimsSection from './tracking/TrackingClaimsSection';

function mapOrderStatusToStep(rawStatus) {
  if (typeof rawStatus === 'number' && Number.isFinite(rawStatus)) {
    return Math.max(0, Math.min(3, rawStatus));
  }
  const normalized = String(rawStatus || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  if (['DELIVERED', 'DELIVERED_EXCEPTION', 'CLOSED', 'COMPLETED'].includes(normalized)) return 3;
  if (['IN_TRANSIT', 'PICKED_UP', 'IN_PROGRESS', 'HANDED_OVER_VENDOR', 'HANDED_OVER_TO_VENDOR', 'INCIDENT'].includes(normalized)) return 2;
  if (['READY_FOR_PLANNING', 'ASSIGNED', 'PLANNED', 'ACCEPTED', 'DISPATCHED'].includes(normalized)) return 1;
  return 0;
}

function mapApiOrderToViewModel(apiOrder) {
  const phoneDigits = String(apiOrder.dispatcher_phone || '0988123456').replace(/[^0-9]/g, '');
  const upperStatus = String(apiOrder.status || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const rawUpperStatus = String(apiOrder.raw_status || apiOrder.status || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const isRefused =
    upperStatus === 'DELIVERED_EXCEPTION' ||
    rawUpperStatus === 'DELIVERED_EXCEPTION' ||
    Boolean(apiOrder.refusal_reason);
  return {
    id: apiOrder.order_code || String(apiOrder.id || ''),
    customer: apiOrder.customer_name || 'Quý khách hàng',
    status: mapOrderStatusToStep(apiOrder.status),
    rawStatus: rawUpperStatus,
    isClosed: Boolean(apiOrder.is_closed),
    orderType: apiOrder.order_type || 'Import',
    isRefused,
    refusalReason: apiOrder.refusal_reason || null,
    warehouseName: apiOrder.warehouse_name || null,
    pickup: apiOrder.pickup_address || 'Đang cập nhật điểm lấy hàng',
    dropoff: apiOrder.delivery_address || 'Đang cập nhật điểm giao hàng',
    dispatcher: {
      name: apiOrder.dispatcher_name || 'Điều phối viên NEXLOG',
      phone: apiOrder.dispatcher_phone || '0988 123 456',
      zalo: apiOrder.dispatcher_zalo || `https://zalo.me/${phoneDigits || '0988123456'}`,
    },
    isVendor: ['HANDED_OVER_VENDOR', 'HANDED_OVER_TO_VENDOR'].includes(upperStatus),
    vendorName: apiOrder.vendor_name || '',
    vendorTracking: apiOrder.vendor_tracking || '',
    incident: apiOrder.incident || null,
    claims: Array.isArray(apiOrder.claims) ? apiOrder.claims : [],
    canSubmitClaim: Boolean(apiOrder.can_submit_claim),
    claimWindowDays: Number(apiOrder.claim_window_days || 14),
    claimWindowDeadline: apiOrder.claim_window_deadline || null,
    claimWindowExpired: Boolean(apiOrder.claim_window_expired),
    claimDeclaredValue: Number(apiOrder.claim_declared_value) > 0 ? Number(apiOrder.claim_declared_value) : null,
  };
}

export default function GuestTrackingPage() {
  const params = useParams();
  const token = Array.isArray(params?.token) ? params.token[0] : params?.token;

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState(null);
  const [isClaimModalOpen, setIsClaimModalOpen] = useState(false);
  const [claimType, setClaimType] = useState('Damage');
  const [claimAmount, setClaimAmount] = useState(null);
  const [claimReason, setClaimReason] = useState('');
  const [claimContactName, setClaimContactName] = useState('');
  const [claimContactPhone, setClaimContactPhone] = useState('');
  const [claimFileList, setClaimFileList] = useState([]);
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [confirmingClaimId, setConfirmingClaimId] = useState(null);

  const loadOrder = useCallback(async () => {
    if (!token) {
      setNotFoundError('Không tìm thấy thông tin đơn hàng hoặc đường link đã hết hạn.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setNotFoundError(null);
    try {
      const res = await fetchWithoutAuth(`/orders/customer-view/${encodeURIComponent(token)}?view=tracking`);
      if (res?.order) {
        setOrder(mapApiOrderToViewModel(res.order));
        setLoading(false);
        return;
      }
      setOrder(null);
      setNotFoundError('Không tìm thấy thông tin đơn hàng hoặc đường link đã hết hạn.');
    } catch (err) {
      console.warn('Không tải được dữ liệu thực qua tracking token:', err?.message);
      setOrder(null);
      setNotFoundError(err?.message || 'Không tìm thấy thông tin đơn hàng hoặc đường link đã hết hạn.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadOrder();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadOrder]);

  const handleOpenClaimModal = () => {
    setClaimType('Damage');
    setClaimAmount(null);
    setClaimReason('');
    setClaimContactName(order?.customer || '');
    setClaimContactPhone('');
    setClaimFileList([]);
    setIsClaimModalOpen(true);
  };

  const handleSubmitGuestClaim = async () => {
    if (!claimReason.trim()) {
      message.warning('Vui lòng nhập mô tả thiệt hại / lý do khiếu nại.');
      return;
    }
    try {
      setSubmittingClaim(true);
      const evidencePhotos = claimFileList
        .map((f) => f.url || f.response?.url)
        .filter(Boolean);
      const res = await orderApi.submitGuestClaim(token, {
        claim_type: claimType,
        amount: claimAmount !== null && claimAmount !== undefined ? Number(claimAmount) : 0,
        reason: claimReason.trim(),
        submitted_by_name: claimContactName.trim() || undefined,
        submitted_by_phone: claimContactPhone.trim() || undefined,
        evidence_photos: evidencePhotos,
      });
      message.success(res?.message || 'Đã gửi yêu cầu bồi thường thành công!');
      setIsClaimModalOpen(false);
      await loadOrder();
    } catch (err) {
      message.error(err?.message || 'Không thể gửi yêu cầu bồi thường');
    } finally {
      setSubmittingClaim(false);
    }
  };

  const handleConfirmMoneyReceived = (claim) => {
    if (!token || !claim?.id) return;
    Modal.confirm({
      title: `Xác nhận đã nhận tiền bồi thường (${claim.claim_code})`,
      content: `Quý khách xác nhận đã nhận đủ số tiền ${Number(claim.approved_amount || claim.amount || 0).toLocaleString('vi-VN')} đ (Mã GD: ${claim.transaction_code || 'Chưa cập nhật'}) và đồng ý đóng hồ sơ bồi thường?`,
      okText: 'Xác nhận đã nhận tiền',
      cancelText: 'Hủy',
      okButtonProps: { className: 'bg-emerald-600 hover:bg-emerald-700' },
      onOk: async () => {
        try {
          setConfirmingClaimId(claim.id);
          const res = await orderApi.confirmGuestClaimPayment(token, claim.id);
          message.success(res?.message || 'Cảm ơn Quý khách! Hồ sơ bồi thường đã được đóng.');
          await loadOrder();
        } catch (err) {
          message.error(err?.message || 'Không thể xác nhận đã nhận tiền');
        } finally {
          setConfirmingClaimId(null);
        }
      }
    });
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-12 text-sm text-slate-500 shadow-sm">
        <Spin size="large" />
        <span>Đang tải thông tin đơn hàng...</span>
      </div>
    );
  }

  if (notFoundError || !order) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <Result
          status="404"
          title="Không tìm thấy thông tin đơn hàng"
          subTitle={notFoundError || 'Không tìm thấy thông tin đơn hàng hoặc đường link đã hết hạn.'}
          extra={
            <Link href="/">
              <Button type="primary">Quay lại Trang chủ NEXLOG</Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <TrackingHeader order={order}>
        <TrackingNotices order={order} token={token} />
      </TrackingHeader>

      <TrackingInfoCards order={order} />

      <TrackingClaimsSection
        order={order}
        token={token}
        confirmingClaimId={confirmingClaimId}
        onOpenClaimModal={handleOpenClaimModal}
        onConfirmMoneyReceived={handleConfirmMoneyReceived}
      />

      <Modal
        open={isClaimModalOpen}
        onCancel={() => setIsClaimModalOpen(false)}
        onOk={handleSubmitGuestClaim}
        confirmLoading={submittingClaim}
        okText="Gửi yêu cầu bồi thường"
        cancelText="Hủy"
        title={`Gửi yêu cầu bồi thường — Đơn ${order.id}`}
        width={600}
      >
        <div className="space-y-3 py-2 text-xs">
          <div>
            <label className="font-bold text-gray-700 block mb-1">Loại khiếu nại *</label>
            <Select className="w-full" value={claimType} onChange={setClaimType}>
              <Select.Option value="Damage">Hư hỏng hàng hóa</Select.Option>
              <Select.Option value="Shortage">Thiếu hụt số lượng</Select.Option>
              <Select.Option value="Loss">Thất lạc / Mất hàng</Select.Option>
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-bold text-gray-700 block mb-1">Người liên hệ</label>
              <Input
                value={claimContactName}
                onChange={(e) => setClaimContactName(e.target.value)}
                placeholder="Họ tên người gửi khiếu nại"
              />
            </div>
            <div>
              <label className="font-bold text-gray-700 block mb-1">Số điện thoại liên hệ</label>
              <Input
                value={claimContactPhone}
                onChange={(e) => setClaimContactPhone(e.target.value)}
                placeholder="Số điện thoại nhận thông báo"
              />
            </div>
          </div>
          <Alert
            type="info"
            showIcon
            className="rounded-lg text-xs"
            title="Mức bồi thường tối đa theo chính sách"
            description={
              <div className="text-xs space-y-0.5">
                {order.claimDeclaredValue ? (
                  <p className="m-0">
                    Không vượt quá giá trị hàng Quý khách đã khai báo cho đơn này:{' '}
                    <b className="font-mono">{order.claimDeclaredValue.toLocaleString('vi-VN')} đ</b>.
                  </p>
                ) : (
                  <p className="m-0">Đơn này chưa khai báo giá trị hàng; mức bồi thường xác định theo thiệt hại thực tế được giám định.</p>
                )}
                <p className="m-0">
                  Đồng thời không vượt hạn mức trách nhiệm theo hợp đồng vận chuyển (tối đa 500.000.000 đ/khiếu nại nếu không có hợp đồng).
                  Số tiền Quý khách đề nghị dùng để tham khảo; mức bồi thường cuối cùng do NEXLOG xác định sau giám định.
                </p>
              </div>
            }
          />
          <div>
            <label className="font-bold text-gray-700 block mb-1">Số tiền đề nghị bồi thường (VNĐ)</label>
            <InputNumber
              className="w-full"
              style={{ width: '100%' }}
              min={0}
              step={100000}
              value={claimAmount}
              onChange={setClaimAmount}
              formatter={(v) => (v ? `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '')}
              parser={(v) => (v ? v.replace(/,/g, '') : '')}
              placeholder="Nhập số tiền ước tính (nếu có)"
            />
            {order.claimDeclaredValue && Number(claimAmount) > order.claimDeclaredValue && (
              <p className="text-amber-700 mt-1 mb-0">
                Số tiền đề nghị cao hơn giá trị hàng đã khai báo ({order.claimDeclaredValue.toLocaleString('vi-VN')} đ); phần vượt sẽ không được bồi thường.
              </p>
            )}
          </div>
          <div>
            <label className="font-bold text-gray-700 block mb-1">Mô tả thiệt hại &amp; Lý do *</label>
            <Input.TextArea
              rows={3}
              value={claimReason}
              onChange={(e) => setClaimReason(e.target.value)}
              placeholder="Mô tả chi tiết tình trạng hàng hóa bị hư hỏng, thiếu hụt hoặc thất lạc..."
            />
          </div>
          <div>
            <label className="font-bold text-gray-700 block mb-1">Ảnh minh chứng (Tối đa 5 ảnh)</label>
            <Upload
              listType="picture-card"
              maxCount={5}
              multiple
              accept="image/*"
              fileList={claimFileList}
              onChange={({ fileList }) => setClaimFileList(fileList)}
              customRequest={async ({ file, onSuccess, onError }) => {
                try {
                  const uploaded = await uploadApi.uploadToCloudinary(file, 'nexlog/claims', { requireAuthCookie: false, trackingToken: token });
                  onSuccess?.({ url: uploaded.url });
                  message.success('Đã tải ảnh minh chứng lên thành công.');
                } catch (err) {
                  message.error(err?.message || 'Lỗi tải ảnh minh chứng');
                  onError?.(err);
                }
              }}
            >
              <div className="flex flex-col items-center text-gray-500">
                <LucideUpload size={16} />
                <span className="text-[11px] mt-1">Tải ảnh</span>
              </div>
            </Upload>
          </div>
        </div>
      </Modal>
    </div>
  );
}
