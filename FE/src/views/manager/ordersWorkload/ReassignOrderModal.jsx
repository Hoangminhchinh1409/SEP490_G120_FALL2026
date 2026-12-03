"use client";
import React, { useMemo } from 'react';
import { Modal, Input, Tag } from 'antd';
import FlagChips from './FlagChips';
import {
  LOAD_LEVEL_META,
  REASSIGN_REASON_PRESETS,
  REASSIGN_REASON_MIN_LENGTH,
  rankReassignCandidates,
  resolveDispatcherLoadLevel
} from './workloadUi';
import { getOrderStatusLabel, getOrderStatusColor } from '../../../utils/orderStatusLabels';

export default function ReassignOrderModal({
  order,
  dispatchers,
  targetId,
  onTargetChange,
  reason,
  onReasonChange,
  submitting,
  onSubmit,
  onCancel
}) {
  const currentId = order?.responsible_dispatcher_id;
  const candidates = useMemo(() => rankReassignCandidates(dispatchers, currentId), [dispatchers, currentId]);
  const suggestedId = candidates[0]?.id ?? null;
  const currentDispatcher = (dispatchers || []).find((d) => Number(d.id) === Number(currentId));
  const target = candidates.find((d) => Number(d.id) === Number(targetId));
  const reasonValid = String(reason || '').trim().length >= REASSIGN_REASON_MIN_LENGTH;
  const canSubmit = Boolean(order && target && reasonValid);

  return (
    <Modal
      title={
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-secondary">swap_horiz</span>
          <span className="font-bold text-base text-primary">Điều chuyển đơn hàng</span>
        </div>
      }
      open={Boolean(order)}
      onCancel={onCancel}
      onOk={onSubmit}
      confirmLoading={submitting}
      okText="Xác nhận điều chuyển"
      cancelText="Hủy bỏ"
      okButtonProps={{ disabled: !canSubmit }}
      width={560}
      destroyOnHidden
    >
      {order && (
        <div className="space-y-4 pt-2 text-xs">
          {/* Đơn đang chuyển */}
          <div className="bg-surface-container-low p-3.5 rounded-xl space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold font-mono text-primary text-sm">{order.order_code || order.code}</span>
              <Tag color={getOrderStatusColor(order.status)} className="m-0 font-semibold">
                {getOrderStatusLabel(order.status)}
              </Tag>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-on-surface-variant">Đang phụ trách</span>
              <span className="font-bold text-primary">
                {order.dispatcher_name}
                {order.dispatcher_inactive && <span className="ml-1 text-error font-semibold">(đã khóa)</span>}
              </span>
            </div>
            {order.is_flagged && <FlagChips order={order} />}
          </div>

          {/* Chọn người nhận */}
          <div>
            <div className="font-bold text-primary mb-2">Chuyển cho điều phối viên</div>
            {candidates.length === 0 ? (
              <div className="p-3 rounded-xl border border-dashed border-outline-variant text-on-surface-variant text-center">
                Không còn điều phối viên đang hoạt động nào khác để nhận đơn.
              </div>
            ) : (
              <div role="radiogroup" className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {candidates.map((d) => {
                  const meta = LOAD_LEVEL_META[resolveDispatcherLoadLevel(d)];
                  const checked = Number(d.id) === Number(targetId);
                  const capacity = d.load_capacity || 8;
                  const activeOrders = d.active_orders || 0;
                  const percent = activeOrders > 0 ? Math.min(100, Math.round((activeOrders / capacity) * 100)) : 0;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      onClick={() => onTargetChange(d.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        checked
                          ? 'border-secondary ring-2 ring-secondary/20 bg-secondary/5'
                          : 'border-outline-variant/40 hover:border-secondary/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`material-symbols-outlined text-[18px] ${checked ? 'text-secondary' : 'text-outline'}`}
                          >
                            {checked ? 'radio_button_checked' : 'radio_button_unchecked'}
                          </span>
                          <span className="font-bold text-primary truncate">{d.full_name || d.username}</span>
                          {Number(d.id) === Number(suggestedId) && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              Đề xuất
                            </span>
                          )}
                        </div>
                        <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[10px] font-bold ${meta.chip}`}>
                          {d.active_orders || 0}/{capacity} đơn
                          {d.flagged_orders > 0 ? ` · ${d.flagged_orders} cờ` : ''}
                        </span>
                      </div>
                      <div className="mt-2 ml-7 h-1.5 rounded-full bg-surface-container overflow-hidden">
                        {percent > 0 && (
                          <div className={`h-full rounded-full ${meta.bar}`} style={{ width: `${Math.max(percent, 3)}%` }} />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {target && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-on-surface-variant">
                <span className="material-symbols-outlined text-[14px]">insights</span>
                {currentDispatcher && (
                  <span>
                    {currentDispatcher.full_name}: <b>{currentDispatcher.active_orders}</b> →{' '}
                    <b className="text-emerald-700">{Math.max(0, (currentDispatcher.active_orders || 0) - (order.is_active ? 1 : 0))}</b> đơn
                  </span>
                )}
                <span>
                  {target.full_name}: <b>{target.active_orders || 0}</b> →{' '}
                  <b className="text-secondary">{(target.active_orders || 0) + (order.is_active ? 1 : 0)}</b> đơn
                </span>
              </div>
            )}
          </div>

          {/* Lý do */}
          <div>
            <label htmlFor="reassign-reason" className="block font-bold text-primary mb-1.5">
              Lý do điều chuyển <span className="text-error">*</span>
              <span className="font-normal text-on-surface-variant"> (ghi vào nhật ký hệ thống)</span>
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {REASSIGN_REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onReasonChange(preset)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors cursor-pointer ${
                    reason === preset
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-container-low text-on-surface-variant border-outline-variant/40 hover:text-primary'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <Input.TextArea
              id="reassign-reason"
              rows={2}
              maxLength={255}
              value={reason}
              onChange={(e) => onReasonChange(e.target.value)}
              placeholder="Chọn lý do có sẵn ở trên hoặc nhập chi tiết..."
              className="rounded-xl text-xs"
              status={reason && !reasonValid ? 'error' : undefined}
            />
            {reason && !reasonValid && (
              <div className="text-[11px] text-error mt-1">Lý do cần tối thiểu {REASSIGN_REASON_MIN_LENGTH} ký tự.</div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
