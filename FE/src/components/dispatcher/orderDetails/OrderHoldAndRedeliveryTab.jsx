'use client';
import React, { useState } from 'react';
import { Button, Input, InputNumber, Checkbox, Select, Tag, Divider, message } from 'antd';
import { orderApi } from '../../../api/orderApi';

const { Option } = Select;

export default function OrderHoldAndRedeliveryTab({ order, readOnly = false, onOrderUpdated }) {
  const [holdReason, setHoldReason] = useState(
    'Chứng từ thông quan chưa hợp lệ, chờ khách hàng bổ sung giấy tờ cho đội Ops'
  );
  const [storedInWarehouse, setStoredInWarehouse] = useState(false);
  const [returnDriver, setReturnDriver] = useState(false);
  const [warehouseName, setWarehouseName] = useState(
    order?.warehouse_name || ''
  );
  const [warehouseAddress, setWarehouseAddress] = useState(
    order?.warehouse_address || order?.warehouse_name || ''
  );
  const [waitingFee, setWaitingFee] = useState(0);
  const [storageFee, setStorageFee] = useState(0);
  const [zaloPacket, setZaloPacket] = useState('');

  // State cho luồng Mở lại đơn / Giao lại từ Kho ALS
  const [resumeMode, setResumeMode] = useState(
    order?.status === 'CUSTOMS_HOLD' ? 'CUSTOMS_CLEARED' : 'REDELIVERY'
  );
  const [redeliveryDate, setRedeliveryDate] = useState('');
  const [resumeStorageFee, setResumeStorageFee] = useState(0);
  const [newSealFee, setNewSealFee] = useState(0);
  const [redeliveryFee, setRedeliveryFee] = useState(0);
  const [resumeNote, setResumeNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const orderId = order?.raw_id || order?.id || order?.order_id;
  const isHoldOrStored = ['CUSTOMS_HOLD', 'STORED_IN_WAREHOUSE', 'DELIVERED_EXCEPTION'].includes(
    String(order?.status || '').toUpperCase()
  );

  const handlePutOnCustomsHold = async () => {
    if (!holdReason.trim()) {
      message.error('Vui lòng nhập lý do trục trặc thông quan / lưu kho.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await orderApi.putOrderOnCustomsHold(orderId, {
        reason: holdReason.trim(),
        stored_in_warehouse: storedInWarehouse,
        warehouse_name: warehouseName.trim(),
        return_driver: returnDriver,
        waiting_fee: Number(waitingFee || 0),
        storage_fee: Number(storageFee || 0)
      });
      if (res?.zalo_ops_message) setZaloPacket(res.zalo_ops_message);
      message.success(res?.message || 'Đã cập nhật trạng thái tắc thông quan / lưu kho!');
      onOrderUpdated?.();
    } catch (err) {
      message.error(err.message || 'Lỗi khi cập nhật trạng thái đơn hàng');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResumeOrder = async () => {
    setSubmitting(true);
    try {
      const res = await orderApi.resumeOrderFromHold(orderId, {
        mode: resumeMode,
        warehouse_name: warehouseName.trim() || warehouseAddress.trim(),
        warehouse_address: warehouseAddress.trim() || warehouseName.trim(),
        scheduled_redelivery_date: redeliveryDate.trim(),
        storage_fee: Number(resumeStorageFee || 0),
        new_seal_fee: Number(newSealFee || 0),
        redelivery_fee: Number(redeliveryFee || 0),
        note: resumeNote.trim()
      });
      message.success(res?.message || 'Đã mở lại đơn hàng thành công!');
      onOrderUpdated?.();
    } catch (err) {
      message.error(err.message || 'Lỗi khi mở lại đơn hàng');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyZalo = () => {
    if (!zaloPacket) return;
    navigator.clipboard?.writeText(zaloPacket);
    message.success('Đã sao chép nội dung tin nhắn để gửi nhanh sang nhóm Zalo đội Ops!');
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-bold text-slate-900 uppercase">
            1. Tắc thông quan / Chờ bổ sung chứng từ / Lưu kho tạm
          </span>
          <Tag color={isHoldOrStored ? 'orange' : 'blue'} className="m-0 font-semibold">
            Trạng thái hiện tại: {order?.status || '—'}
          </Tag>
        </div>

        <div className="space-y-2">
          <div>
            <span className="text-slate-600 font-semibold block mb-1">Lý do trục trặc thông quan:</span>
            <Input.TextArea
              rows={2}
              value={holdReason}
              disabled={readOnly}
              onChange={(e) => setHoldReason(e.target.value)}
              placeholder="Mô tả lỗi chứng từ / lý do chưa thông quan được..."
              className="text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <Checkbox checked={storedInWarehouse} disabled={readOnly} onChange={(e) => setStoredInWarehouse(e.target.checked)}>
              <span className="text-xs font-semibold">Chuyển hàng vào kho lưu giữ</span>
            </Checkbox>
            <Checkbox checked={returnDriver} disabled={readOnly} onChange={(e) => setReturnDriver(e.target.checked)}>
              <span className="text-xs font-semibold text-red-700">
                Rút xe &amp; tài xế về bãi giải phóng phương tiện
              </span>
            </Checkbox>
          </div>

          {storedInWarehouse && (
            <div>
              <span className="text-slate-600 font-semibold block mb-1">Kho lưu giữ hàng:</span>
              <Input value={warehouseName} disabled={readOnly} onChange={(e) => setWarehouseName(e.target.value)} className="text-xs" />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className="text-slate-600 font-semibold block mb-1">Phí chờ xe xác nhận với khách, VNĐ:</span>
              <InputNumber
                min={0}
                step={100000}
                value={waitingFee}
                disabled={readOnly}
                onChange={(v) => setWaitingFee(v || 0)}
                className="w-full text-xs"
              />
            </div>
            <div>
              <span className="text-slate-600 font-semibold block mb-1">Phí lưu kho tạm xác nhận với khách, VNĐ:</span>
              <InputNumber
                min={0}
                step={100000}
                value={storageFee}
                disabled={readOnly}
                onChange={(v) => setStorageFee(v || 0)}
                className="w-full text-xs"
              />
            </div>
          </div>

          {!readOnly && (
            <div className="flex justify-end pt-1">
              <Button type="primary" danger loading={submitting} onClick={handlePutOnCustomsHold}>
                Chuyển Tắc thông quan / Lưu kho
              </Button>
            </div>
          )}
        </div>

        {zaloPacket && (
          <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-lg space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-blue-900">Tin nhắn chuyển tiếp nhanh cho nhóm Zalo đội Ops:</span>
              <Button size="small" onClick={handleCopyZalo}>
                Sao chép gửi Zalo Ops
              </Button>
            </div>
            <div className="font-mono text-[11px] text-blue-950 break-all">{zaloPacket}</div>
          </div>
        )}
      </div>

      <Divider className="my-2" />

      <div className="p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl space-y-3">
        <div className="font-bold text-emerald-950 uppercase">
          2. Thông quan hoàn tất hoặc Lên chuyến giao lại từ Kho lưu giữ
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <span className="text-slate-700 font-semibold block mb-1">Luồng xử lý tiếp theo:</span>
            <Select value={resumeMode} disabled={readOnly} onChange={setResumeMode} className="w-full text-xs">
              <Option value="CUSTOMS_CLEARED">Khách đã nộp đủ chứng từ &amp; Ops thông quan xong</Option>
              <Option value="REDELIVERY">Giao lại từ kho lưu giữ — xe mới, tài xế mới, chì mới</Option>
            </Select>
          </div>
          <div>
            <span className="text-slate-700 font-semibold block mb-1">Lịch hẹn giao lại mong muốn:</span>
            <Input
              value={redeliveryDate}
              disabled={readOnly}
              onChange={(e) => setRedeliveryDate(e.target.value)}
              placeholder="VD: 01/12/2026 08:30"
              className="text-xs"
            />
          </div>
        </div>

        {resumeMode === 'REDELIVERY' && (
          <div>
            <span className="text-slate-700 font-semibold block mb-1">
              Địa chỉ kho lưu giữ:
            </span>
            <Input
              value={warehouseAddress}
              disabled={readOnly}
              onChange={(e) => {
                setWarehouseAddress(e.target.value);
                setWarehouseName(e.target.value);
              }}
              placeholder="Nhập địa chỉ kho khách hàng cung cấp"
              className="text-xs"
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <span className="text-slate-700 font-semibold block mb-1">Phí lưu kho, VNĐ:</span>
            <InputNumber
              min={0}
              step={100000}
              value={resumeStorageFee}
              disabled={readOnly}
              onChange={(v) => setResumeStorageFee(v || 0)}
              className="w-full text-xs"
            />
          </div>
          <div>
            <span className="text-slate-700 font-semibold block mb-1">Phí kẹp chì mới, VNĐ:</span>
            <InputNumber
              min={0}
              step={50000}
              value={newSealFee}
              disabled={readOnly}
              onChange={(v) => setNewSealFee(v || 0)}
              className="w-full text-xs"
            />
          </div>
          <div>
            <span className="text-slate-700 font-semibold block mb-1">Phí điều xe &amp; công giao lại, VNĐ:</span>
            <InputNumber
              min={0}
              step={100000}
              value={redeliveryFee}
              disabled={readOnly}
              onChange={(v) => setRedeliveryFee(v || 0)}
              className="w-full text-xs"
            />
          </div>
        </div>

        <div>
          <span className="text-slate-700 font-semibold block mb-1">Ghi chú xác nhận với khách hàng:</span>
          <Input
            value={resumeNote}
            disabled={readOnly}
            onChange={(e) => setResumeNote(e.target.value)}
            placeholder="VD: Khách đã xác nhận lịch giao lại và các khoản phụ phí qua điện thoại..."
            className="text-xs"
          />
        </div>

        {!readOnly && (
          <div className="flex justify-end">
            <Button type="primary" className="bg-emerald-600 hover:bg-emerald-700" loading={submitting} onClick={handleResumeOrder}>
              Xác nhận mở lại đơn &amp; Gửi Gmail thông báo phụ phí
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
