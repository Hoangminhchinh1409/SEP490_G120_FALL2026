'use client';
import React, { useState } from 'react';
import { Button, Input, InputNumber, Select, Tag, DatePicker, message } from 'antd';
import dayjs from 'dayjs';
import { orderApi } from '../../../api/orderApi';

const { Option } = Select;

const STATUS_LABELS_VI = {
  CUSTOMS_HOLD: { label: 'Chờ thông quan', color: 'gold' },
  STORED_IN_WAREHOUSE: { label: 'Đang lưu kho ALS', color: 'orange' },
  DELIVERED_EXCEPTION: { label: 'Từ chối nhận hàng', color: 'red' }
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

export default function OrderHoldAndRedeliveryTab({ order, readOnly = false, onOrderUpdated }) {
  const statusUpper = String(order?.status || '').trim().toUpperCase();
  const isCustomsHold = statusUpper === 'CUSTOMS_HOLD';
  const statusBadge = STATUS_LABELS_VI[statusUpper] || { label: 'Chờ xử lý', color: 'blue' };

  const [actionMode, setActionMode] = useState(
    isCustomsHold ? 'CUSTOMS_CLEARED' : 'REDELIVERY'
  );
  const [warehouseAddress, setWarehouseAddress] = useState(
    order?.warehouse_address || order?.warehouse_name || 'Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)'
  );
  const [redeliveryDateTime, setRedeliveryDateTime] = useState(null);

  // Phụ phí dùng chung cho đơn hàng (tự định dạng dấu chấm hàng nghìn: 200.000)
  const [waitingFee, setWaitingFee] = useState(0);
  const [storageFee, setStorageFee] = useState(0);
  const [newSealFee, setNewSealFee] = useState(0);
  const [redeliveryFee, setRedeliveryFee] = useState(0);
  const [note, setNote] = useState('');
  const [zaloPacket, setZaloPacket] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const orderId = order?.raw_id || order?.id || order?.order_id;
  const reportedReason =
    order?.customs_hold_reason ||
    order?.refusal_reason ||
    'Tài xế đã báo sự cố ngoại lệ tại hiện trường.';

  const isRedelivery = actionMode === 'REDELIVERY';
  const isReleaseDriver = actionMode === 'HOLD_AND_RELEASE_DRIVER';
  const totalFeePreview =
    Number(waitingFee || 0) +
    Number(storageFee || 0) +
    (isRedelivery ? Number(newSealFee || 0) + Number(redeliveryFee || 0) : 0);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      if (isReleaseDriver) {
        const res = await orderApi.putOrderOnCustomsHold(orderId, {
          reason: note.trim() || reportedReason,
          stored_in_warehouse: true,
          warehouse_name: warehouseAddress.trim() || 'Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)',
          return_driver: true,
          waiting_fee: Number(waitingFee || 0),
          storage_fee: Number(storageFee || 0)
        });
        if (res?.zalo_ops_message) setZaloPacket(res.zalo_ops_message);
        message.success(res?.message || 'Đã chuyển hàng lưu kho tạm và rút xe/tài xế về bãi!');
      } else {
        const formattedSchedule = redeliveryDateTime
          ? dayjs(redeliveryDateTime).format('DD/MM/YYYY HH:mm')
          : '';
        const res = await orderApi.resumeOrderFromHold(orderId, {
          mode: actionMode,
          warehouse_name: warehouseAddress.trim(),
          warehouse_address: warehouseAddress.trim(),
          scheduled_redelivery_date: formattedSchedule,
          waiting_fee: Number(waitingFee || 0),
          storage_fee: Number(storageFee || 0),
          new_seal_fee: isRedelivery ? Number(newSealFee || 0) : 0,
          redelivery_fee: isRedelivery ? Number(redeliveryFee || 0) : 0,
          note: note.trim()
        });
        message.success(res?.message || 'Đã cập nhật xử lý đơn hàng thành công!');
      }
      onOrderUpdated?.();
    } catch (err) {
      message.error(err.message || 'Lỗi khi cập nhật xử lý đơn hàng');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyZalo = () => {
    const content =
      zaloPacket ||
      `[NEXLOG OPS] Đơn #${order?.order_code || order?.order_id} đang Chờ thông quan. Lý do: ${reportedReason}`;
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
              Xử lý ngoại lệ Thông quan / Lưu kho &amp; Giao lại
            </span>
            <Tag color={statusBadge.color} className="m-0 font-bold">
              {statusBadge.label}
            </Tag>
          </div>
          {isCustomsHold && (
            <Button size="small" onClick={handleCopyZalo} className="text-xs">
              Sao chép gửi Zalo Ops
            </Button>
          )}
        </div>
        <div className="text-slate-700">
          <b>Ghi nhận từ hiện trường:</b> {reportedReason}
        </div>
      </div>

      {/* Khối xử lý thống nhất duy nhất */}
      <div className="p-4 bg-emerald-50/40 border border-emerald-200 rounded-xl space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <span className="text-slate-700 font-semibold block mb-1">
              Phương án xử lý tiếp theo:
            </span>
            <Select
              value={actionMode}
              disabled={readOnly}
              onChange={setActionMode}
              className="w-full text-xs"
            >
              {isCustomsHold && (
                <Option value="CUSTOMS_CLEARED">
                  Khách đã nộp đủ chứng từ &amp; Ops thông quan xong (Mở khóa tài xế)
                </Option>
              )}
              {isCustomsHold && (
                <Option value="HOLD_AND_RELEASE_DRIVER">
                  Chưa thông quan kịp — Lưu kho tạm &amp; Rút xe/tài xế về bãi
                </Option>
              )}
              <Option value="REDELIVERY">
                Lên lịch giao lại từ kho lưu giữ — xe mới, tài xế mới, chì mới
              </Option>
            </Select>
          </div>

          {isRedelivery && (
            <div>
              <span className="text-slate-700 font-semibold block mb-1">
                Lịch hẹn giao lại mong muốn:
              </span>
              <DatePicker
                showTime={{ format: 'HH:mm' }}
                format="DD/MM/YYYY HH:mm"
                value={redeliveryDateTime}
                disabled={readOnly}
                onChange={setRedeliveryDateTime}
                placeholder="Chọn ngày & giờ giao lại..."
                className="w-full text-xs"
              />
            </div>
          )}
        </div>

        {(isRedelivery || isReleaseDriver) && (
          <div>
            <span className="text-slate-700 font-semibold block mb-1">
              Kho lưu giữ hàng:
            </span>
            <Input
              value={warehouseAddress}
              disabled={readOnly}
              onChange={(e) => setWarehouseAddress(e.target.value)}
              placeholder="Nhập tên hoặc địa chỉ kho lưu giữ (Kho ALS hoặc kho khách cung cấp)..."
              className="text-xs"
            />
          </div>
        )}

        {/* Phụ phí dùng chung cho đơn hàng */}
        <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800">
              Phụ phí phát sinh xác nhận với khách hàng (VNĐ)
            </span>
            <span className="font-mono font-bold text-indigo-700">
              Tổng cộng: {formatVndDots(totalFeePreview) || '0'} VNĐ
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <span className="text-slate-600 font-semibold block mb-1">Phí chờ xe:</span>
              <InputNumber
                min={0}
                step={100000}
                value={waitingFee}
                disabled={readOnly}
                formatter={formatVndDots}
                parser={parseVndDots}
                onChange={(v) => setWaitingFee(v || 0)}
                className="w-full text-xs font-mono"
              />
            </div>

            <div>
              <span className="text-slate-600 font-semibold block mb-1">Phí lưu kho:</span>
              <InputNumber
                min={0}
                step={100000}
                value={storageFee}
                disabled={readOnly}
                formatter={formatVndDots}
                parser={parseVndDots}
                onChange={(v) => setStorageFee(v || 0)}
                className="w-full text-xs font-mono"
              />
            </div>

            {isRedelivery && (
              <>
                <div>
                  <span className="text-slate-600 font-semibold block mb-1">Phí kẹp chì mới:</span>
                  <InputNumber
                    min={0}
                    step={50000}
                    value={newSealFee}
                    disabled={readOnly}
                    formatter={formatVndDots}
                    parser={parseVndDots}
                    onChange={(v) => setNewSealFee(v || 0)}
                    className="w-full text-xs font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-600 font-semibold block mb-1">Phí điều xe &amp; giao lại:</span>
                  <InputNumber
                    min={0}
                    step={100000}
                    value={redeliveryFee}
                    disabled={readOnly}
                    formatter={formatVndDots}
                    parser={parseVndDots}
                    onChange={(v) => setRedeliveryFee(v || 0)}
                    className="w-full text-xs font-mono"
                  />
                </div>
              </>
            )}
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
            placeholder="VD: Khách đã xác nhận lịch giao lại và các khoản phụ phí qua điện thoại..."
            className="text-xs"
          />
        </div>

        {!readOnly && (
          <div className="flex justify-end pt-1">
            <Button
              type="primary"
              danger={isReleaseDriver}
              loading={submitting}
              onClick={handleSubmit}
              className="font-semibold text-xs"
            >
              {isReleaseDriver
                ? 'Xác nhận lưu kho & Rút xe về bãi'
                : isRedelivery
                  ? 'Xác nhận lên lịch giao lại & Gửi Gmail phụ phí'
                  : 'Xác nhận thông quan xong & Mở khóa tài xế'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
