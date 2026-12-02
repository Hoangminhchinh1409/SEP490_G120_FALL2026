"use client";
import React from 'react';
import { Image } from 'antd';
import {
  FileText,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Image as ImageIcon,
  Inbox,
  CircleX,
  Banknote,
  FilePlus2,
  MessageSquareWarning,
  BadgeCheck,
  Lock,
} from 'lucide-react';
import { formatDate, formatDateTime, formatVnd, daysLeft } from './trackingFormat';

const CLAIM_STATUS = {
  PENDING: { label: 'Chờ thẩm định', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  NEED_INFO: { label: 'Cần bổ sung hồ sơ', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  APPROVED: { label: 'Đã duyệt · chờ xác nhận nhận tiền', cls: 'bg-blue-50 text-blue-700 ring-blue-200' },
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

const SUPPLEMENTABLE = ['PENDING', 'NEED_INFO'];

function ClaimCard({ claim, token, confirming, onConfirmMoneyReceived, onOpenSupplement }) {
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
        <Stat label="Số tiền đề nghị" value={Number(claim.amount) > 0 ? formatVnd(claim.amount) : 'Chưa ghi nhận số tiền'} />
        <Stat
          label="Số tiền được duyệt"
          value={showApproved ? formatVnd(approved) : '—'}
          cls={showApproved ? 'text-emerald-700' : 'text-slate-400'}
        />
        <Stat label="Ngày gửi" value={claim.created_time ? formatDateTime(claim.created_time) : '—'} />
      </div>

      {stKey === 'NEED_INFO' && claim.review_comment && (
        <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <MessageSquareWarning size={16} className="mt-0.5 shrink-0 text-amber-600" />
          <div>
            <span className="font-semibold">NEXLOG cần Quý khách bổ sung:</span> {claim.review_comment}
          </div>
        </div>
      )}

      {claim.reason && (
        <div className="text-sm text-slate-700">
          <div className="text-xs text-slate-500">Mô tả thiệt hại</div>
          <p className="m-0 mt-0.5 whitespace-pre-line leading-relaxed">{claim.reason}</p>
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

      {SUPPLEMENTABLE.includes(stKey) && token && (
        <button
          type="button"
          onClick={() => onOpenSupplement(claim)}
          className="inline-flex cursor-pointer items-center gap-1.5 self-start rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-sm font-semibold text-[#0056a0] hover:bg-blue-50"
        >
          <FilePlus2 size={16} /> Bổ sung hồ sơ
        </button>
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

      {(stKey === 'APPROVED' || stKey === 'PAID') && (
        <div className="flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">
          <div className="flex items-start gap-2">
            <Banknote size={18} className="mt-0.5 shrink-0 text-emerald-600" />
            <div>
              <div className="font-bold">
                {stKey === 'PAID'
                  ? `NEXLOG đã chuyển khoản ${formatVnd(claim.approved_amount || claim.amount)}`
                  : `NEXLOG đã duyệt bồi thường ${formatVnd(claim.approved_amount || claim.amount)}`}
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-emerald-800">
                {claim.payment_date && <span>Ngày chuyển: <b>{formatDate(claim.payment_date)}</b></span>}
                {claim.transaction_code && <span>Mã GD: <b className="font-mono">{claim.transaction_code}</b></span>}
                {claim.auto_close_deadline && (
                  <span>Tự đóng hồ sơ nếu không phản hồi: <b>{formatDate(claim.auto_close_deadline)}</b></span>
                )}
                {stKey === 'APPROVED' && !claim.payment_date && (
                  <span>Sau khi nhận được tiền bồi thường, Quý khách vui lòng bấm xác nhận bên dưới để hoàn tất hồ sơ.</span>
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

      {!['APPROVED', 'PAID'].includes(stKey) && claim.payment_proof_url && (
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
              : claim.close_method === 'MANAGER_REJECTED'
                ? 'Yêu cầu bồi thường đã bị từ chối và hồ sơ đã được đóng.'
                : 'Điều phối viên đã gọi điện thông báo kết quả cho Quý khách.'}
          {claim.closed_at ? ` (${formatDateTime(claim.closed_at)})` : ''}
        </div>
      )}
    </article>
  );
}

// Trạng thái tổng của mục khiếu nại theo hồ sơ chính của đơn → nút ở đầu mục + dòng thông báo
const sectionState = (order, active) => {
  const st = String(active?.status || '').toUpperCase();
  if (st === 'NEED_INFO') return 'NEED_INFO';
  if (st === 'PENDING') return 'PENDING';
  if (st === 'APPROVED') return 'APPROVED';
  if (st === 'PAID') return 'PAID';
  if (st === 'REJECTED') return 'REJECTED';
  if (order.canSubmitClaim) return 'CAN_SUBMIT';
  if (order.claimBlockReason === 'CLAIM_CLOSED') return 'CLOSED';
  if (order.claimBlockReason === 'EXPIRED') return 'EXPIRED';
  return 'NONE';
};

const Banner = ({ tone, Icon, children }) => {
  const tones = {
    blue: 'border-blue-200 bg-blue-50 text-blue-900 [&_svg]:text-blue-600',
    amber: 'border-amber-200 bg-amber-50 text-amber-950 [&_svg]:text-amber-600',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-950 [&_svg]:text-emerald-600',
    cyan: 'border-cyan-200 bg-cyan-50 text-cyan-950 [&_svg]:text-cyan-600',
    slate: 'border-slate-200 bg-slate-50 text-slate-700 [&_svg]:text-slate-400',
  };
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-3 text-sm leading-relaxed ${tones[tone]}`}>
      <Icon size={18} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
};

const btnBase = 'inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-60';

export default function TrackingClaimsSection({
  order,
  token,
  confirmingClaimId,
  onOpenClaimModal,
  onOpenSupplement,
  onConfirmMoneyReceived,
}) {
  const remaining = daysLeft(order.claimWindowDeadline);
  const claims = order.claims || [];
  const active = claims.find((c) => c.id === order.activeClaimId) || null;
  const state = sectionState(order, active);

  const headerAction = (() => {
    if (!token) return null;
    if (state === 'CAN_SUBMIT') {
      return (
        <button type="button" onClick={onOpenClaimModal} className={`${btnBase} bg-red-600 hover:bg-red-700`}>
          <AlertTriangle size={16} /> Gửi yêu cầu bồi thường
        </button>
      );
    }
    if (state === 'PENDING' || state === 'NEED_INFO') {
      return (
        <button type="button" onClick={() => onOpenSupplement(active)} className={`${btnBase} bg-[#0056a0] hover:bg-[#004785]`}>
          <FilePlus2 size={16} /> Bổ sung hồ sơ
        </button>
      );
    }
    if (state === 'APPROVED' || state === 'PAID') {
      return (
        <button
          type="button"
          disabled={confirmingClaimId === active.id}
          onClick={() => onConfirmMoneyReceived(active)}
          className={`${btnBase} bg-emerald-600 hover:bg-emerald-700`}
        >
          <CheckCircle2 size={16} /> {confirmingClaimId === active.id ? 'Đang xác nhận...' : 'Xác nhận đã nhận tiền'}
        </button>
      );
    }
    const chips = {
      APPROVED: ['Đã duyệt · chờ chuyển khoản', 'bg-blue-50 text-blue-700 ring-blue-200'],
      REJECTED: ['Không được chấp thuận', 'bg-red-50 text-red-700 ring-red-200'],
      CLOSED: ['Hồ sơ đã kết thúc', 'bg-slate-100 text-slate-600 ring-slate-200'],
    };
    const chip = chips[state];
    return chip ? (
      <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${chip[1]}`}>
        {state === 'CLOSED' ? <Lock size={13} /> : null}
        {chip[0]}
      </span>
    ) : null;
  })();

  const banner = (() => {
    const code = active?.claim_code;
    switch (state) {
      case 'CAN_SUBMIT':
        return (
          <Banner tone="blue" Icon={Clock}>
            Quý khách có thể gửi yêu cầu bồi thường trong <b>{order.claimWindowDays} ngày</b> kể từ khi nhận hàng
            {order.claimWindowDeadline ? (
              <>
                {' '}— hạn cuối <b>{formatDate(order.claimWindowDeadline)}</b>
                {remaining !== null ? <span className="opacity-80"> (còn {remaining} ngày)</span> : null}
              </>
            ) : null}
            . Mỗi đơn hàng gửi một hồ sơ; sau khi gửi, Quý khách vẫn có thể bổ sung thông tin.
          </Banner>
        );
      case 'PENDING':
        return (
          <Banner tone="blue" Icon={Clock}>
            Hồ sơ <b>{code}</b> đang được NEXLOG thẩm định. Trong lúc chờ, Quý khách có thể bấm <b>Bổ sung hồ sơ</b> để gửi
            thêm thông tin hoặc ảnh.
          </Banner>
        );
      case 'NEED_INFO':
        return (
          <Banner tone="amber" Icon={MessageSquareWarning}>
            NEXLOG cần Quý khách bổ sung hồ sơ <b>{code}</b>
            {active?.review_comment ? <>: <b>{String(active.review_comment).replace(/[.\s]+$/, '')}</b>.</> : '.'} Vui lòng
            bấm <b>Bổ sung hồ sơ</b>.
          </Banner>
        );
      case 'APPROVED':
        return (
          <Banner tone="green" Icon={BadgeCheck}>
            Hồ sơ <b>{code}</b> đã được duyệt bồi thường <b>{formatVnd(active?.approved_amount)}</b>. Sau khi nhận được tiền bồi
            thường, Quý khách vui lòng bấm <b>Xác nhận đã nhận tiền</b> để kết thúc hồ sơ.
          </Banner>
        );
      case 'PAID':
        return (
          <Banner tone="cyan" Icon={Banknote}>
            NEXLOG đã chuyển khoản <b>{formatVnd(active?.approved_amount || active?.amount)}</b> cho hồ sơ <b>{code}</b>. Sau
            khi kiểm tra tài khoản, vui lòng bấm <b>Xác nhận đã nhận tiền</b> để kết thúc hồ sơ
            {active?.auto_close_deadline ? <> (hồ sơ tự đóng ngày {formatDate(active.auto_close_deadline)} nếu không phản hồi)</> : null}.
          </Banner>
        );
      case 'REJECTED':
        return (
          <Banner tone="slate" Icon={CircleX}>
            Hồ sơ <b>{code}</b> không được chấp thuận bồi thường. Điều phối viên sẽ gọi điện giải thích chi tiết cho Quý khách.
          </Banner>
        );
      case 'CLOSED':
        return (
          <Banner tone="slate" Icon={Lock}>
            Hồ sơ bồi thường của đơn hàng đã kết thúc. Mỗi đơn hàng chỉ có một hồ sơ bồi thường; nếu cần hỗ trợ thêm, vui lòng
            gọi Hotline <b>1900 3133</b>.
          </Banner>
        );
      case 'EXPIRED':
        return (
          <Banner tone="slate" Icon={Clock}>
            Đã quá {order.claimWindowDays} ngày kể từ khi giao hàng nên không thể gửi khiếu nại mới (theo hợp đồng và Điều 237
            Luật Thương mại).
          </Banner>
        );
      default:
        return null;
    }
  })();

  return (
    <section id="khieu-nai" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
            <FileText size={16} />
          </span>
          <h2 className="m-0 text-base font-bold text-slate-900">Khiếu nại &amp; Yêu cầu Bồi thường</h2>
        </div>
        {headerAction}
      </header>

      <div className="flex flex-col gap-4 p-5">
        {banner}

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
              onOpenSupplement={onOpenSupplement}
            />
          ))
        )}
      </div>
    </section>
  );
}
