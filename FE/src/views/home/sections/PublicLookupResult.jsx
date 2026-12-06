"use client";
import React from "react";
import RouteMapPicker from "../../../components/common/maps/RouteMapPicker";

// Kết quả tra cứu nhanh trên Trang chủ: trạng thái + mốc hành trình (SRS 5.1) và lối gửi khiếu nại qua email (G39).
// Không hiện giá, MST, địa chỉ, chứng từ hay link tracking (SRS §3).

// 4 mốc công khai theo SRS 5.1 + mốc "Đang giao hàng" (bổ sung 02/12/2026, khi xe rời điểm lấy hàng);
// mốc cuối đổi thành "Không nhận được" khi BE trả nhãn đó
const PUBLIC_STEPS = [
  { label: "Đã nhận đơn", icon: "receipt_long" },
  { label: "Đã gán xe", icon: "local_shipping" },
  { label: "Đã lấy hàng", icon: "inventory_2" },
  { label: "Đang giao hàng", icon: "route" },
  { label: "Đã giao hàng", icon: "task_alt", altLabel: "Không nhận được" },
];

const STATUS_TONES = {
  DELIVERED: "bg-emerald-600 text-white",
  DELIVERED_EXCEPTION: "bg-amber-500 text-white",
  CANCELLED: "bg-slate-500 text-white",
  IN_TRANSIT: "bg-blue-600 text-white",
  PICKED_UP: "bg-blue-600 text-white",
};

const pad = (n) => String(n).padStart(2, "0");
// SRS V.3: dd/MM/yyyy HH:mm (giờ máy khách = UTC+7)
const formatDateTime = (value) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const formatDate = (value) => formatDateTime(value).slice(0, 10);

const daysLeft = (deadline) => {
  if (!deadline) return null;
  const ms = new Date(deadline).getTime() - Date.now();
  return ms > 0 ? Math.ceil(ms / 86400000) : 0;
};

function Timeline({ milestones = [], isCancelled }) {
  const byLabel = new Map(milestones.map((m) => [m.label, m.time]));

  // Đơn huỷ: chỉ hiện các mốc đã có thật, không vẽ mốc tương lai
  const steps = isCancelled
    ? milestones.map((m) => ({ label: m.label, icon: m.label === "Đã hủy" ? "block" : "check", time: m.time, done: true }))
    : PUBLIC_STEPS.map((s) => {
        const label = s.altLabel && byLabel.has(s.altLabel) ? s.altLabel : s.label;
        return { label, icon: s.icon, time: byLabel.get(label), done: byLabel.has(label) };
      });
  // Đơn cũ có thể thiếu một mốc trung gian trong lịch sử (VD có "Đang giao hàng" nhưng không có "Đã lấy hàng"):
  // mốc nằm trước mốc đã đạt xa nhất coi như đã qua, chỉ không có giờ.
  if (!isCancelled) {
    const furthest = steps.reduce((acc, s, i) => (s.done ? i : acc), -1);
    steps.forEach((s, i) => {
      if (i < furthest) s.done = true;
    });
  }
  const lastDoneIdx = steps.reduce((acc, s, i) => (s.done ? i : acc), -1);

  return (
    <ol className="relative m-0 p-0 list-none">
      {steps.map((step, idx) => {
        const isCurrent = idx === lastDoneIdx;
        const isLast = idx === steps.length - 1;
        return (
          <li key={step.label} className="relative flex gap-3 pb-4 last:pb-0">
            {!isLast && (
              <span
                aria-hidden="true"
                className={`absolute left-[15px] top-8 bottom-0 w-0.5 ${
                  idx < lastDoneIdx ? "bg-emerald-500" : "bg-slate-200"
                }`}
              />
            )}
            <span
              className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 ${
                step.done
                  ? isCurrent
                    ? "border-emerald-600 bg-emerald-600 text-white shadow-[0_0_0_4px_rgba(16,185,129,0.15)]"
                    : "border-emerald-500 bg-emerald-50 text-emerald-600"
                  : "border-slate-200 bg-white text-slate-300"
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">{step.done && !isCurrent ? "check" : step.icon}</span>
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 pt-1">
              <span className={`text-sm font-semibold ${step.done ? "text-slate-900" : "text-slate-400"}`}>
                {step.label}
              </span>
              <span className={`font-data-mono text-xs ${step.done ? "text-slate-500" : "text-slate-300"}`}>
                {step.done ? formatDateTime(step.time) : "Chưa tới"}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function ClaimLinkCard({ claimLink, linkSending, linkSentMessage, linkError, onSendLink }) {
  if (!claimLink.available) {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
        <div className="flex items-start gap-3">
          <span className="material-symbols-outlined text-amber-600">support_agent</span>
          <div className="space-y-1 text-sm text-amber-950">
            <h3 className="m-0 text-sm font-bold">Hàng hóa có vấn đề?</h3>
            <p className="m-0 leading-relaxed">
              Đơn hàng chưa có email liên hệ nên không gửi được link khiếu nại. Vui lòng gọi Hotline{" "}
              <a href="tel:19003133" className="font-bold text-amber-900 underline">1900 3133</a> để được hỗ trợ.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const remaining = daysLeft(claimLink.claim_window_deadline);

  return (
    <section className="overflow-hidden rounded-xl border border-amber-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-100 bg-amber-50 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-amber-600">report</span>
          <h3 className="m-0 text-sm font-bold text-amber-950">Hàng hóa bị hư hỏng, thiếu hoặc mất?</h3>
        </div>
        {claimLink.claim_window_deadline && (
          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
            <span className="material-symbols-outlined text-[15px]">schedule</span>
            Hạn khiếu nại: {formatDate(claimLink.claim_window_deadline)}
            {remaining !== null && <span className="text-amber-600">· còn {remaining} ngày</span>}
          </span>
        )}
      </header>

      <div className="flex flex-col gap-3 p-4">
        <ol className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-3">
          {[
            ["forward_to_inbox", "Nhận link qua email", "Link gửi tới email đã đăng ký của đơn"],
            ["photo_camera", "Chuẩn bị bằng chứng", "Mô tả thiệt hại, tối đa 5 ảnh hàng hóa"],
            ["send", "Gửi yêu cầu bồi thường", "Trên trang theo dõi đơn hàng"],
          ].map(([icon, title, desc], i) => (
            <li
              key={title}
              className="m-0 flex h-full items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
            >
              <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <span className="material-symbols-outlined text-[20px]">{icon}</span>
                <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-[10px] font-bold leading-none text-white">
                  {i + 1}
                </span>
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold leading-snug text-slate-800">{title}</div>
                <div className="mt-0.5 text-xs leading-snug text-slate-500">{desc}</div>
              </div>
            </li>
          ))}
        </ol>

        {linkSentMessage ? (
          <div role="status" className="m-0 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <span className="material-symbols-outlined text-[20px]">mark_email_read</span>
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold leading-snug text-emerald-900">Đã gửi link tới {claimLink.email_hint}</div>
              <div className="mt-0.5 text-xs leading-snug text-emerald-800">
                Vui lòng kiểm tra hộp thư đến (kể cả mục Thư rác / Quảng cáo). Link chỉ dùng cho đơn hàng này.
              </div>
            </div>
          </div>
        ) : (
          <div className="m-0 flex flex-col gap-3 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <span className="material-symbols-outlined text-[20px]">alternate_email</span>
              </span>
              <div className="min-w-0">
                <div className="text-xs leading-snug text-slate-500">Gửi tới email đã đăng ký</div>
                <div className="mt-0.5 font-data-mono text-sm font-semibold leading-snug text-slate-900">{claimLink.email_hint}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onSendLink}
              disabled={linkSending}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-on-primary transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">{linkSending ? "progress_activity" : "forward_to_inbox"}</span>
              {linkSending ? "Đang gửi..." : "Gửi link khiếu nại qua email"}
            </button>
          </div>
        )}

        {linkError && (
          <div role="alert" className="m-0 flex items-start gap-2 rounded-lg bg-error-container/30 p-3 text-xs font-semibold text-error">
            <span className="material-symbols-outlined text-base">error</span>
            <span>{linkError}</span>
          </div>
        )}

        <p className="m-0 flex items-center gap-1.5 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
          <span className="material-symbols-outlined text-[16px] text-slate-400">call</span>
          <span>
            Không còn truy cập được email trên? Gọi Hotline{" "}
            <a href="tel:19003133" className="font-semibold text-slate-700 underline">1900 3133</a> để được hỗ trợ.
          </span>
        </p>
      </div>
    </section>
  );
}

export default function PublicLookupResult({ order, linkSending, linkSentMessage, linkError, onSendLink }) {
  const statusKey = String(order.status || "").toUpperCase();
  const isCancelled = statusKey === "CANCELLED";
  const lastMilestone = (order.milestones || []).at(-1);

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500">Đơn hàng</div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-data-mono text-lg font-bold text-primary">{order.order_code}</span>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
              {order.order_type === "Export" ? "Hàng xuất" : "Hàng nhập"}
            </span>
          </div>
        </div>
        <div className="text-right">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
              STATUS_TONES[statusKey] || "bg-primary text-on-primary"
            }`}
          >
            {order.status_label || order.status}
          </span>
          {lastMilestone?.time && (
            <div className="mt-1 text-[11px] text-slate-500">Cập nhật {formatDateTime(lastMilestone.time)}</div>
          )}
        </div>
      </header>

      {order.is_vendor && (
        <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <span className="material-symbols-outlined text-[18px] text-slate-500">handshake</span>
          <span>
            Vận chuyển bởi <strong>{order.vendor_name || "Nhà xe đối tác ALS"}</strong>
            {order.vendor_tracking ? (
              <>
                {" "}· Mã vận đơn <span className="font-data-mono font-semibold">{order.vendor_tracking}</span>
              </>
            ) : null}
          </span>
        </div>
      )}

      <section>
        <h3 className="mb-3 mt-0 text-[11px] font-bold uppercase tracking-wider text-slate-500">Hành trình đơn hàng</h3>
        <Timeline milestones={order.milestones || []} isCancelled={isCancelled} />
      </section>

      {(order.pickup_address || order.delivery_address || order.pickup_coords || order.delivery_coords) && (
        <section className="space-y-2">
          <h3 className="mb-0 mt-0 text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[15px] text-primary">map</span>
            Bản đồ tuyến đường vận chuyển ({order.order_code})
          </h3>
          <RouteMapPicker
            pickupAddress={order.pickup_address}
            deliveryAddress={order.delivery_address}
            pickupCoords={order.pickup_coords}
            deliveryCoords={order.delivery_coords}
            height={230}
          />
        </section>
      )}

      {order.claim_link && (
        <ClaimLinkCard
          claimLink={order.claim_link}
          linkSending={linkSending}
          linkSentMessage={linkSentMessage}
          linkError={linkError}
          onSendLink={onSendLink}
        />
      )}
    </div>
  );
}
