"use client";
import React from 'react';
import { ACCOUNTING_STATE_META, REVIEW_RESULT_LABELS, formatVnd, formatDay, formatDateTime } from '../../../utils/accountingStatus';

function Row({ label, children }) {
  return (
    <div className="flex justify-between gap-3 py-1.5 border-b border-dashed border-outline-variant/30 last:border-0">
      <span className="text-on-surface-variant shrink-0">{label}</span>
      <span className="text-right font-medium text-on-surface break-words min-w-0">{children}</span>
    </div>
  );
}

/**
 * Khối "Kế toán xác nhận" trong chi tiết đơn (quản lý và điều phối).
 * accounting: kết quả describeAccounting từ BE; null = đơn chưa giao thành công / chưa có dữ liệu.
 */
export default function AccountingStatusCard({ accounting, className = '' }) {
  if (!accounting) return null;
  const meta = ACCOUNTING_STATE_META[accounting.state] || ACCOUNTING_STATE_META.UNCONFIRMED;
  const confirmed = accounting.state !== 'UNCONFIRMED';
  const showMoney = ['PAID', 'AWAITING_PAYMENT', 'PARTIAL'].includes(accounting.state);
  const paidPercent = accounting.revenue > 0 ? Math.min(100, Math.round(((Number(accounting.paid_amount) || 0) / accounting.revenue) * 100)) : 0;

  return (
    <section className={`rounded-2xl border border-outline-variant/40 bg-surface-container-lowest overflow-hidden ${className}`}>
      <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-outline-variant/30">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px] text-primary">receipt_long</span>
          <span className="text-sm font-bold text-primary">Kế toán xác nhận</span>
        </div>
        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold ${meta.tone}`}>
          <span className="material-symbols-outlined text-[14px]">{meta.icon}</span>
          {meta.label}
        </span>
      </header>

      <div className="px-4 py-3 text-xs">
        {!confirmed ? (
          <p className="text-on-surface-variant">
            Kế toán chưa xác nhận đơn này. Kết quả được cập nhật khi quản lý tải file Excel kế toán gửi lại.
          </p>
        ) : (
          <>
            {showMoney && (
              <div className="mb-3">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-on-surface-variant">Đã thu</div>
                    <div className="text-lg font-black text-emerald-700 leading-tight">{formatVnd(accounting.paid_amount ?? 0)}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-on-surface-variant">Tổng doanh thu</div>
                    <div className="text-sm font-bold text-on-surface">{formatVnd(accounting.revenue)}</div>
                  </div>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-surface-container overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${paidPercent}%` }} />
                </div>
                {accounting.outstanding > 0 && (
                  <div className="mt-1 text-[11px] font-semibold text-red-700">Còn phải thu {formatVnd(accounting.outstanding)}</div>
                )}
              </div>
            )}
            <div>
              {accounting.review_result && <Row label="Kết quả kiểm tra">{REVIEW_RESULT_LABELS[accounting.review_result]}</Row>}
              {accounting.paid_date && <Row label="Ngày thu">{formatDay(accounting.paid_date)}</Row>}
              {accounting.payment_ref && <Row label="Mã giao dịch ngân hàng"><span className="font-mono">{accounting.payment_ref}</span></Row>}
              {accounting.accepted_at && (
                <Row label="Nghiệm thu">
                  {formatDateTime(accounting.accepted_at)}
                  {accounting.accepted_by_name ? ` · ${accounting.accepted_by_name}` : ''}
                </Row>
              )}
              {accounting.paid_confirmed_at && (
                <Row label="Xác nhận thu đủ">
                  {formatDateTime(accounting.paid_confirmed_at)}
                  {accounting.paid_confirmed_by_name ? ` · ${accounting.paid_confirmed_by_name}` : ''}
                </Row>
              )}
              {accounting.source_file_name && (
                <Row label="Theo file">
                  {accounting.source_file_url ? (
                    <a href={accounting.source_file_url} target="_blank" rel="noreferrer" className="text-primary underline">
                      {accounting.source_file_name}
                    </a>
                  ) : (
                    accounting.source_file_name
                  )}
                </Row>
              )}
            </div>
            {accounting.accountant_note && (
              <div className={`mt-3 rounded-xl p-2.5 ${accounting.state === 'ISSUE' ? 'bg-red-50 text-red-800' : 'bg-surface-container-low text-on-surface'}`}>
                <div className="text-[11px] font-bold mb-0.5">Ghi chú kế toán</div>
                <div>{accounting.accountant_note}</div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
