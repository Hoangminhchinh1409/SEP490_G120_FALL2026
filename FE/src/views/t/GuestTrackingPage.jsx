"use client";
import React, { useState, useEffect, useCallback } from 'react';
import { Button, Modal, Result, Spin, message } from 'antd';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { fetchWithoutAuth } from '../../api/apiClient';
import { orderApi } from '../../api/orderApi';
import TrackingHeader from './tracking/TrackingHeader';
import TrackingNotices from './tracking/TrackingNotices';
import TrackingInfoCards from './tracking/TrackingInfoCards';
import TrackingClaimsSection from './tracking/TrackingClaimsSection';
import ClaimRequestModal from './tracking/ClaimRequestModal';
import ClaimSupplementModal from './tracking/ClaimSupplementModal';

function mapOrderStatusToStep(rawStatus) {
  if (typeof rawStatus === 'number' && Number.isFinite(rawStatus)) {
    return Math.max(0, Math.min(4, rawStatus));
  }
  // Chỉ số mốc đã đạt: 0 Đã nhận đơn · 1 Đã gán xe · 2 Đã lấy hàng · 3 Đang giao hàng · 4 Đã giao / Không nhận được
  const normalized = String(rawStatus || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  if (['DELIVERED', 'DELIVERED_EXCEPTION', 'CLOSED', 'COMPLETED'].includes(normalized)) return 4;
  if (['IN_TRANSIT', 'IN_PROGRESS'].includes(normalized)) return 3;
  if (['PICKED_UP', 'INCIDENT'].includes(normalized)) return 2;
  // Giao nhà xe đối tác mới là bước gán xe; nhà xe chưa lấy hàng
  if (['ASSIGNED', 'PLANNED', 'ACCEPTED', 'DISPATCHED', 'HANDED_OVER_VENDOR', 'HANDED_OVER_TO_VENDOR'].includes(normalized)) return 1;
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
    pickupCoords: apiOrder.pickup_coords || null,
    deliveryCoords: apiOrder.delivery_coords || null,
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
    activeClaimId: apiOrder.active_claim_id ?? null,
    hasOpenClaim: Boolean(apiOrder.has_open_claim),
    claimBlockReason: apiOrder.claim_block_reason || null,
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
  const [supplementClaim, setSupplementClaim] = useState(null);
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

  const handleOpenClaimModal = () => setIsClaimModalOpen(true);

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
        onOpenSupplement={setSupplementClaim}
        onConfirmMoneyReceived={handleConfirmMoneyReceived}
      />

      {supplementClaim && (
        <ClaimSupplementModal
          open
          onClose={() => setSupplementClaim(null)}
          claim={supplementClaim}
          token={token}
          onSubmitted={loadOrder}
        />
      )}

      {isClaimModalOpen && (
        <ClaimRequestModal
          open
          onClose={() => setIsClaimModalOpen(false)}
          order={order}
          token={token}
          onSubmitted={loadOrder}
        />
      )}
    </div>
  );
}
