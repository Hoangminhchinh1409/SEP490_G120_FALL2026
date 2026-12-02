"use client";
import React from 'react';
import { Image } from 'antd';
import { FileText, AlertTriangle, Clock, CheckCircle2, Image as ImageIcon, Inbox, CircleX, Banknote } from 'lucide-react';
import { formatDate, formatDateTime, formatVnd, daysLeft } from './trackingFormat';

const CLAIM_STATUS = {
  PENDING: { label: 'Chờ thẩm định', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  NEED_INFO: { label: 'Cần bổ sung hồ sơ', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  APPROVED: { label: 'Đã duyệt · chờ chi trả', cls: 'bg-blue-50 text-blue-700 ring-blue-200' },
  REJECTED: { label: 'Từ chối bồi thường', cls: 'bg-red-50 text-red-700 ring-red-200' },
  PAID: { label: 'Đã chuyển tiền · chờ xác nhận', cls: 'bg-cyan-50 text-cyan-700 ring-cyan-200' },
  CLOSED_COMPENSATED: { label: 'Đã bồi thường', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  CLOSED_REJECTED: { label: 'Đã đóng (từ chối)', cls: 'bg-red-50 text-red-700 ring-red-200' },
  CLOSED: { label: 'Đã đóng', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
};

const CLAIM_TYPE = {
  Damage: 'Hư hỏng hàng hóa',
  Shortage: 'Thiếu hụt hàng hóa',
  Loss: 'Thất lạc / Mất hàng',
};

const Stat = ({ label, value, cls = 'text-slate-900' }) => (
  <div className="min-w-0">
    <div className="text-xs text-slate-500">{label}</div>
    <div className={`truncate text-sm font-semibold ${cls}`}>{value}</div>
  </div>
);

function ClaimCard({ claim, token, confirming, onConfirmMoneyReceived }) {
  const stKey = String(claim.status || 'PENDING').toUpperCase();
  const st = CLAIM_STATUS[stKey] || { label: claim.status, cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
  const approved = Number(claim.approved_amount || 0);
  const showApproved = approved > 0 && !['PENDING', 'NEED_INFO', 'REJECTED', 'CLOSED_REJECTED'].includes(stKey);
  const photos = Array.isArray(claim.evidence_photos) ? claim.evidence_photos : [];

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-slate-200 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-bold text-[#0056a0]">{claim.claim_code}</span>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
            {CLAIM_TYPE[claim.claim_type] || claim.claim_type || 'Hư hỏng hàng hóa'}
          </span>
          <span className="text-xs text-slate-400">
            {claim.source === 'CUSTOMER_CLAIM' ? 'Quý khách gửi' : 'Từ sự cố vận chuyển'}
          </span>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${st.cls}`}>{st.label}</span>
      </header>

      <div className="grid grid-cols-2 gap-4 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
        <Stat label="Số tiền đề nghị" value={Number(claim.amount) > 0 ? formatVnd(claim.amount) : 'Không nêu'} />
        <Stat
          label="Số tiền được duyệt"
          value={showApproved ? formatVnd(approved) : '—'}
          cls={showApproved ? 'text-emerald-700' : 'text-slate-400'}
        />
        <Stat label="Ngày gửi" value={claim.created_time ? formatDateTime(claim.created_time) : '—'} />
      </div>

      {claim.reason && (
        <div className="text-sm text-slate-700">
          <div className="text-xs text-slate-500">Mô tả thiệt hại</div>
          <p className="m-0 mt-0.5 leading-relaxed">{claim.reason}</p>
        </div>
      )}

      {photos.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs text-slate-500">Ảnh minh chứng ({photos.length})</div>
          <Image.PreviewGroup>
            <div className="flex flex-wrap gap-2">
              {photos.map((url, idx) => (
                <Image
                  key={url || idx}
                  src={url}
                  alt={`Ảnh minh chứng ${idx + 1}`}
                  width={64}
                  height={64}
                  className="rounded-lg border border-slate-200 object-cover"
                />
              ))}
            </div>
          </Image.PreviewGroup>
        </div>
      )}

      {claim.rejection_reason && (
        <div className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <CircleX size={16} className="mt-0.5 shrink-0 text-red-500" />
          <div>
            <span className="font-semibold">Lý do từ chối:</span> {claim.rejection_reason}
            {claim.contract_clause_ref ? <span className="text-red-700"> ({claim.contract_clause_ref})</span> : null}
          </div>
        </div>
      )}

      {stKey === 'PAID' && (
        <div className="flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">
          <div className="flex items-start gap-2">
            <Banknote size={18} className="mt-0.5 shrink-0 text-emerald-600" />
            <div>
              <div className="font-bold">ALS đã chuyển khoản {formatVnd(claim.approved_amount || claim.amount)}</div>
              <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-emerald-800">
                {claim.payment_date && <span>Ngày chuyển: <b>{formatDate(claim.payment_date)}</b></span>}
                {claim.transaction_code && <span>Mã GD: <b className="font-mono">{claim.transaction_code}</b></span>}
                {claim.auto_close_deadline && (
                  <span>Tự đóng hồ sơ nếu không phản hồi: <b>{formatDate(claim.auto_close_deadline)}</b></span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {token && (
              <button
                type="button"
                disabled={confirming}
                onClick={() => onConfirmMoneyReceived(claim)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <CheckCircle2 size={16} /> {confirming ? 'Đang xác nhận...' : 'Xác nhận đã nhận tiền'}
              </button>
            )}
            {claim.payment_proof_url && (
              <a
                href={claim.payment_proof_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-4 py-2 text-sm font-bold text-emerald-700 hover:bg-emerald-50"
              >
                <ImageIcon size={16} /> Xem biên lai
              </a>
            )}
          </div>
        </div>
      )}

      {stKey !== 'PAID' && claim.payment_proof_url && (
        <a
          href={claim.payment_proof_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-emerald-700 hover:underline"
        >
          <ImageIcon size={16} /> Xem chứng từ chuyển khoản {claim.transaction_code ? `(Mã GD ${claim.transaction_code})` : ''}
        </a>
      )}

      {(stKey === 'CLOSED_COMPENSATED' || stKey === 'CLOSED_REJECTED') && (
        <div
          className={`rounded-lg border p-3 text-xs ${
            stKey === 'CLOSED_COMPENSATED' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          <span className="font-bold">Hồ sơ đã kết thúc: </span>
          {claim.close_method === 'CUSTOMER_CONFIRMED'
            ? 'Quý khách đã xác nhận nhận đủ tiền bồi thường.'
            : claim.close_method === 'AUTO_7_DAYS'
              ? 'Hệ thống tự đóng sau 7 ngày không có phản hồi.'
              : 'Điều phối viên đã gọi điện thông báo kết quả cho Quý khách.'}
          {claim.closed_at ? ` (${formatDateTime(claim.closed_at)})` : ''}
        </div>
      )}
    </article>
  );
}

export default function TrackingClaimsSection({ order, token, confirmingClaimId, onOpenClaimModal, onConfirmMoneyReceived }) {
  const remaining = daysLeft(order.claimWindowDeadline);
  const claims = order.claims || [];

  return (
    <section id="khieu-nai" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
            <FileText size={16} />
          </span>
          <h2 className="m-0 text-base font-bold text-slate-900">Khiếu nại &amp; Yêu cầu Bồi thường</h2>
        </div>
        {order.canSubmitClaim && token && (
          <button
            type="button"
            onClick={onOpenClaimModal}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
          >
            <AlertTriangle size={16} /> Gửi yêu cầu bồi thường
          </button>
        )}
      </header>

      <div className="flex flex-col gap-4 p-5">
        {order.canSubmitClaim && (
          <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
            <Clock size={18} className="mt-0.5 shrink-0 text-blue-600" />
            <div>
              Quý khách có thể gửi yêu cầu bồi thường trong <b>{order.claimWindowDays} ngày</b> kể từ khi nhận hàng
              {order.claimWindowDeadline ? (
                <>
                  {' '}— hạn cuối <b>{formatDate(order.claimWindowDeadline)}</b>
                  {remaining !== null ? <span className="text-blue-700"> (còn {remaining} ngày)</span> : null}
                </>
              ) : null}
              .
            </div>
          </div>
        )}

        {order.claimWindowExpired && (
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            <Clock size={18} className="mt-0.5 shrink-0 text-slate-400" />
            <div>
              Đã quá {order.claimWindowDays} ngày kể từ khi giao hàng nên không thể gửi khiếu nại mới (theo hợp đồng và Điều
              237 Luật Thương mại).
            </div>
          </div>
        )}

        {claims.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
            <Inbox size={28} className="text-slate-300" />
            Chưa có yêu cầu bồi thường nào cho đơn hàng này.
          </div>
        ) : (
          claims.map((cl) => (
            <ClaimCard
              key={cl.id}
              claim={cl}
              token={token}
              confirming={confirmingClaimId === cl.id}
              onConfirmMoneyReceived={onConfirmMoneyReceived}
            />
          ))
        )}
      </div>
    </section>
  );
}
