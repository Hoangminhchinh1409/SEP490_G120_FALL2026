'use client';
import React, { useEffect, useState } from 'react';
import { Button, Input, InputNumber, Select, Tag, Spin, message } from 'antd';
import { orderApi } from '../../../api/orderApi';

const { Option } = Select;

const STATUS_LABELS_VI = {
  CUSTOMS_HOLD: { label: 'Chờ thông quan tại điểm lấy', color: 'gold' },
  DELIVERY_WAITING: { label: 'Chờ giao tại kho khách', color: 'orange' }
};

const formatVndDots = (val) => {
  if (val === undefined || val === null || val === '') return '';
  const digits = String(val).replace(/[^\d]/g, '');
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseVndDots = (val) => {
  const digits = String(val || '').replace(/\./g, '').replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
};

const formatVnTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

export default function OrderHoldAndRedeliveryTab({ order, readOnly = false, onOrderUpdated }) {
  const statusUpper = String(order?.status || '').trim().toUpperCase();
  const isCustomsHold = statusUpper === 'CUSTOMS_HOLD';
  const isDeliveryWaiting = statusUpper === 'DELIVERY_WAITING';
  const statusBadge = STATUS_LABELS_VI[statusUpper] || { label: 'Đang chờ xử lý', color: 'blue' };

  const defaultMode = isDeliveryWaiting ? 'DELIVERY_READY' : 'CUSTOMS_CLEARED';
  const [selectedActionMode, setSelectedActionMode] = useState(null);
  const validModes = isDeliveryWaiting
    ? ['DELIVERY_READY', 'RECORD_WAITING_FEES']
    : ['CUSTOMS_CLEARED', 'RECORD_WAITING_FEES'];
  const actionMode = validModes.includes(selectedActionMode) ? selectedActionMode : defaultMode;

  // Phí chờ xe sau 17:00 (gợi ý theo hợp đồng) & Phụ cấp tài xế (Điều phối tự nhập)
  const [waitingFee, setWaitingFee] = useState(0);
  const [driverAllowanceFee, setDriverAllowanceFee] = useState(0);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [estimate, setEstimate] = useState(null);
  const [loadingEstimate, setLoadingEstimate] = useState(false);

  const orderId = order?.raw_id || order?.id || order?.order_id;

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    const loadEstimate = async () => {
      setLoadingEstimate(true);
      try {
        const res = await orderApi.getWaitingFeeEstimate(orderId);
        if (!cancelled && res?.estimate) {
          setEstimate(res.estimate);
          if (res.estimate.suggested_waiting_fee > 0) {
            setWaitingFee(res.estimate.suggested_waiting_fee);
          }
        }
      } catch (err) {
        console.warn('getWaitingFeeEstimate warning:', err?.message);
      } finally {
        if (!cancelled) setLoadingEstimate(false);
      }
    };
    loadEstimate();
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  const reportedReason = isDeliveryWaiting
    ? order?.delivery_waiting_reason ||
      order?.refusal_reason ||
      'Khách chưa nhận được hàng — xe đang chờ tại kho khách.'
    : order?.customs_hold_reason ||
      'Hàng chưa hoàn tất thủ tục thông quan — xe & tài xế đang chờ tại điểm lấy hàng.';

  const totalFeePreview = Number(waitingFee || 0) + Number(driverAllowanceFee || 0);
  const isRecordOnly = actionMode === 'RECORD_WAITING_FEES';

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const res = await orderApi.resumeOrderFromHold(orderId, {
        mode: actionMode,
        waiting_fee: Number(waitingFee || 0),
        driver_allowance_fee: Number(driverAllowanceFee || 0),
        note: note.trim()
      });
      message.success(res?.message || 'Đã cập nhật xử lý đơn hàng thành công!');
      if (isRecordOnly) {
        setWaitingFee(0);
        setDriverAllowanceFee(0);
        setNote('');
      }
      onOrderUpdated?.();
    } catch (err) {
      message.error(err.message || 'Lỗi khi cập nhật xử lý đơn hàng');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyZalo = () => {
    const content = isDeliveryWaiting
      ? `[NEXLOG OPS] Đơn #${order?.order_code || order?.order_id} đang chờ giao tại kho khách. Lý do: ${reportedReason}`
      : `[NEXLOG OPS] Đơn #${order?.order_code || order?.order_id} đang chờ thông quan tại điểm lấy hàng. Lý do: ${reportedReason}`;
    navigator.clipboard?.writeText(content);
    message.success('Đã sao chép tin nhắn để gửi nhanh sang nhóm Zalo đội Ops!');
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Tóm tắt trạng thái hiện tại từ báo cáo Tài xế */}
      <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-900 uppercase">
              {isDeliveryWaiting
                ? 'Xe đang chờ giao tại kho khách'
                : 'Xe & tài xế đang chờ thông quan tại điểm lấy hàng'}
            </span>
            <Tag color={statusBadge.color} className="m-0 font-bold">
              {statusBadge.label}
            </Tag>
          </div>
          <Button size="small" onClick={handleCopyZalo} className="text-xs">
            Sao chép gửi Zalo Ops
          </Button>
        </div>
        <div className="text-slate-700">
          <b>Ghi nhận từ hiện trường:</b> {reportedReason}
        </div>
        <div className="text-[11px] text-amber-900 bg-amber-100/70 px-2.5 py-1.5 rounded-lg">
          {isDeliveryWaiting
            ? 'Quy định: Để xe chờ tại kho của khách cho đến khi khách nhận hàng xong. Miễn phí thời gian chờ đến hết 17:00 cùng ngày; sau 17:00 tính phí chờ theo hợp đồng và phụ cấp tài xế nghỉ gần đó cho khách.'
            : 'Quy định: Xe và tài xế chờ tại điểm lấy hàng cho đến khi lấy được hàng. Miễn phí thời gian chờ đến hết 17:00 cùng ngày; sau 17:00 tính phí chờ theo hợp đồng và các khoản phụ cấp tài xế chờ cho khách.'}
        </div>
      </div>

      {/* Gợi ý phí chờ sau 17:00 theo hợp đồng khách hàng */}
      <div className="p-3.5 bg-indigo-50/60 border border-indigo-200 rounded-xl space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-indigo-950">
            Gợi ý phí chờ ngoài giờ (sau 17:00) theo hợp đồng khách hàng
          </span>
          {estimate && !readOnly && estimate.suggested_waiting_fee > 0 && (
            <Button
              size="small"
              type="link"
              onClick={() => setWaitingFee(estimate.suggested_waiting_fee)}
              className="p-0 text-xs font-bold"
            >
              Áp dụng mức gợi ý ({formatVndDots(estimate.suggested_waiting_fee)} VNĐ)
            </Button>
          )}
        </div>

        {loadingEstimate ? (
          <div className="py-2 flex items-center gap-2 text-slate-500">
            <Spin size="small" /> Đang tính thời gian chờ theo hợp đồng...
          </div>
        ) : estimate ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
            <div className="bg-white rounded-lg p-2 border border-indigo-100">
              <div className="text-slate-500">Giờ xe đến nơi</div>
              <div className="font-bold text-slate-800">{formatVnTime(estimate.arrival_time)}</div>
            </div>
            <div className="bg-white rounded-lg p-2 border border-indigo-100">
              <div className="text-slate-500">Thời gian chờ sau 17:00</div>
              <div className="font-bold text-indigo-700">
                {estimate.billable_minutes > 0
                  ? `${estimate.billable_minutes} phút (${estimate.billable_hours} giờ)`
                  : '0 phút (đang trong khung free đến 17:00)'}
              </div>
            </div>
            <div className="bg-white rounded-lg p-2 border border-indigo-100">
              <div className="text-slate-500">
                Đơn giá hợp đồng{estimate.contract_number ? ` (${estimate.contract_number})` : ''}
              </div>
              <div className="font-bold text-slate-800 font-mono">
                {formatVndDots(estimate.rate_per_hour)} VNĐ / giờ
              </div>
            </div>
            <div className="bg-white rounded-lg p-2 border border-indigo-100">
              <div className="text-slate-500">Gợi ý phí chờ sau 17:00</div>
              <div className="font-bold text-emerald-700 font-mono">
                {formatVndDots(estimate.suggested_waiting_fee) || '0'} VNĐ
              </div>
            </div>
          </div>
        ) : (
          <div className="text-slate-500 italic">
            Chưa có mốc giờ đến điểm dừng để tự động tính gợi ý.
          </div>
        )}

        {estimate?.is_overnight && (
          <div className="text-[11px] font-semibold text-orange-800 bg-orange-100/80 border border-orange-200 px-2.5 py-1.5 rounded-lg">
            Lưu ý: Xe đã chờ qua đêm ({estimate.overnight_nights} đêm). Vui lòng nhập thêm khoản <b>Phụ cấp tài xế</b> (ăn ở, nghỉ ngơi gần đó) ở ô bên dưới.
          </div>
        )}
      </div>

      {/* Khối xử lý thống nhất */}
      <div className="p-4 bg-emerald-50/40 border border-emerald-200 rounded-xl space-y-3.5">
        <div>
          <span className="text-slate-700 font-semibold block mb-1">
            Phương án xử lý:
          </span>
          <Select
            value={actionMode}
            disabled={readOnly}
            onChange={setSelectedActionMode}
            className="w-full text-xs"
          >
            {isCustomsHold && (
              <Option value="CUSTOMS_CLEARED">
                Thông quan xong — Mở khóa cho tài xế bốc hàng &amp; tiếp tục chuyến
              </Option>
            )}
            {isDeliveryWaiting && (
              <Option value="DELIVERY_READY">
                Khách đã sẵn sàng nhận hàng — Báo tài xế dỡ hàng tại kho khách
              </Option>
            )}
            <Option value="RECORD_WAITING_FEES">
              Chỉ ghi nhận phụ phí chờ &amp; phụ cấp tài xế (xe vẫn tiếp tục chờ)
            </Option>
          </Select>
        </div>

        {/* Phụ phí chờ & Phụ cấp tài xế */}
        <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800">
              Phụ phí phát sinh tính cho khách hàng (VNĐ)
            </span>
            <span className="font-mono font-bold text-indigo-700">
              Tổng cộng: {formatVndDots(totalFeePreview) || '0'} VNĐ
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className="text-slate-600 font-semibold block mb-1">
                Phí chờ xe ngoài giờ sau 17:00 (Gợi ý theo hợp đồng):
              </span>
              <InputNumber
                min={0}
                step={50000}
                value={waitingFee}
                disabled={readOnly}
                formatter={formatVndDots}
                parser={parseVndDots}
                onChange={(v) => setWaitingFee(v || 0)}
                className="w-full text-xs font-mono"
              />
            </div>

            <div>
              <span className="text-slate-600 font-semibold block mb-1">
                {isDeliveryWaiting
                  ? 'Phụ cấp tài xế nghỉ gần kho khách (Điều phối tự nhập):'
                  : 'Phụ cấp tài xế chờ thông quan / lưu đêm (Điều phối tự nhập):'}
              </span>
              <InputNumber
                min={0}
                step={50000}
                value={driverAllowanceFee}
                disabled={readOnly}
                formatter={formatVndDots}
                parser={parseVndDots}
                onChange={(v) => setDriverAllowanceFee(v || 0)}
                className="w-full text-xs font-mono"
              />
            </div>
          </div>
        </div>

        <div>
          <span className="text-slate-700 font-semibold block mb-1">
            Ghi chú xác nhận với khách hàng:
          </span>
          <Input
            value={note}
            disabled={readOnly}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              isDeliveryWaiting
                ? 'VD: Khách hẹn 8h sáng mai mở kho nhận hàng, đã thống nhất phí chờ sau 17h và phụ cấp nhà nghỉ tài xế...'
                : 'VD: Hàng đã thông quan lúc 19h30, tính 2.5h chờ sau 17h theo hợp đồng + phụ cấp ăn tối tài xế...'
            }
            className="text-xs"
          />
        </div>

        {!readOnly && (
          <div className="flex justify-end pt-1">
            <Button
              type="primary"
              loading={submitting}
              onClick={handleSubmit}
              className="font-semibold text-xs"
            >
              {isRecordOnly
                ? 'Lưu phụ phí chờ / phụ cấp & Gửi Gmail khách'
                : isDeliveryWaiting
                  ? 'Xác nhận khách sẵn sàng nhận hàng & Báo tài xế dỡ hàng'
                  : 'Xác nhận thông quan xong & Mở khóa tài xế'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
