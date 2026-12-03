"use client";
import React from 'react';
import { Package, ClipboardCheck, Truck, PackageCheck, Route, CircleCheckBig, CircleX, Check } from 'lucide-react';

// 4 mốc công khai theo SRS 5.1 + "Đang giao hàng" (bổ sung 02/12/2026):
// Đã nhận đơn, Đã gán xe, Đã lấy hàng, Đang giao hàng, Đã giao / Không nhận được
const buildSteps = (order) => [
  { title: 'Đã nhận đơn', desc: 'Đơn đã được tiếp nhận', Icon: ClipboardCheck },
  {
    title: 'Đã gán xe',
    desc: order.isVendor ? `Giao nhà xe ${order.vendorName || 'đối tác'}` : 'Đã sắp xếp xe & tài xế',
    Icon: Truck,
  },
  { title: 'Đã lấy hàng', desc: 'Hàng đã lên xe', Icon: PackageCheck },
  { title: 'Đang giao hàng', desc: 'Xe đang trên đường tới điểm giao', Icon: Route },
  order.isRefused
    ? { title: 'Không nhận được', desc: order.warehouseName || 'Hàng hoàn về Kho ALS', Icon: CircleX, danger: true }
    : { title: 'Đã giao hàng', desc: 'Đã giao tới điểm nhận', Icon: CircleCheckBig },
];

const statusBadge = (order) => {
  if (order.rawStatus === 'CANCELLED') return { label: 'Đã hủy', cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
  if (order.isRefused) return { label: 'Không nhận được hàng', cls: 'bg-red-50 text-red-700 ring-red-200' };
  return [
    { label: 'Đang xử lý đơn', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
    { label: 'Đã gán xe', cls: 'bg-blue-50 text-blue-700 ring-blue-200' },
    { label: 'Đã lấy hàng', cls: 'bg-blue-50 text-blue-700 ring-blue-200' },
    { label: 'Đang giao hàng', cls: 'bg-blue-50 text-blue-700 ring-blue-200' },
    { label: 'Đã giao hàng', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  ][order.status];
};

export default function TrackingHeader({ order, children }) {
  const steps = buildSteps(order);
  const badge = statusBadge(order);
  const isCancelled = order.rawStatus === 'CANCELLED';
  // order.status = chỉ số mốc đã đạt (0..4); mốc kế tiếp được làm nổi bật là "Bước tiếp theo"
  const current = order.status;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-[#0b1f3a] to-[#0056a0] px-6 py-5 text-white">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
            <Package className="text-[#f5b342]" size={22} />
          </span>
          <div>
            <div className="text-xs uppercase tracking-wider text-blue-100">Theo dõi đơn hàng</div>
            <h1 className="m-0 font-mono text-2xl font-bold leading-tight text-white">{order.id}</h1>
            <div className="mt-0.5 text-sm text-blue-100">
              {order.customer ? <>Khách hàng <strong className="text-white">{order.customer}</strong> · </> : null}
              {order.orderType === 'Export' ? 'Hàng xuất' : 'Hàng nhập'}
            </div>
          </div>
        </div>
        {badge && (
          <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ring-1 ${badge.cls}`}>
            {badge.label}
          </span>
        )}
      </div>

      {!isCancelled && (
        <ol className="m-0 grid list-none grid-cols-1 gap-4 px-6 py-6 sm:grid-cols-5 sm:gap-0">
          {steps.map((step, idx) => {
            const done = idx <= current;
            const active = idx === current + 1;
            const isLast = idx === steps.length - 1;
            const tone = step.danger && done
              ? 'border-red-500 bg-red-500 text-white'
              : done
                ? 'border-emerald-500 bg-emerald-500 text-white'
                : active
                  ? 'border-[#0056a0] bg-white text-[#0056a0] shadow-[0_0_0_4px_rgba(0,86,160,0.12)]'
                  : 'border-slate-200 bg-white text-slate-300';
            const StepIcon = done && !step.danger ? Check : step.Icon;
            return (
              <li key={step.title} className="relative m-0 flex gap-3 sm:flex-col sm:items-center sm:gap-2 sm:text-center">
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-[19px] top-10 h-[calc(100%-1.5rem)] w-0.5 sm:left-[calc(50%+24px)] sm:top-5 sm:h-0.5 sm:w-[calc(100%-48px)] ${
                      idx + 1 <= current ? 'bg-emerald-500' : 'bg-slate-200'
                    }`}
                  />
                )}
                <span className={`relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 ${tone}`}>
                  <StepIcon size={18} />
                </span>
                <div className="min-w-0 pt-1 sm:pt-0">
                  <div className={`text-sm font-semibold ${done ? (step.danger ? 'text-red-700' : 'text-slate-900') : active ? 'text-[#0056a0]' : 'text-slate-400'}`}>
                    {step.title}
                  </div>
                  <div className={`text-xs leading-snug ${done ? 'text-slate-500' : active ? 'text-[#0056a0]/80' : 'text-slate-300'}`}>
                    {active ? 'Bước tiếp theo' : step.desc}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {children}
    </section>
  );
}
