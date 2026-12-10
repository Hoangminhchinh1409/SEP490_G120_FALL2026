"use client";
import React from 'react';

// Thành phần giao diện dùng chung cho tab "Hiệu suất tài xế" và "Lương tài xế".

const TONES = {
  primary: { value: 'text-primary', icon: 'bg-primary/10 text-primary' },
  green: { value: 'text-emerald-700', icon: 'bg-emerald-500/10 text-emerald-700' },
  amber: { value: 'text-amber-700', icon: 'bg-amber-500/10 text-amber-700' },
  red: { value: 'text-error', icon: 'bg-error/10 text-error' },
  muted: { value: 'text-on-surface-variant', icon: 'bg-surface-container text-on-surface-variant' }
};

/** Thẻ số liệu — cùng phong cách thẻ KPI ở tab Tổng quan. `highlight` = thẻ nhấn (nền primary). */
export function StatCard({ icon, label, value, hint, tone = 'primary', highlight = false }) {
  const t = TONES[tone] || TONES.primary;
  if (highlight) {
    return (
      <div className="p-4 rounded-2xl shadow-sm bg-primary text-on-primary flex flex-col gap-3 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide opacity-80 leading-tight">{label}</span>
          <span className="material-symbols-outlined text-[18px] opacity-80">{icon}</span>
        </div>
        <div className="min-w-0">
          <div className="text-2xl font-black tracking-tight tabular-nums truncate">{value}</div>
          {hint && <div className="text-[11px] opacity-80 mt-0.5 leading-snug">{hint}</div>}
        </div>
      </div>
    );
  }
  return (
    <div className="p-4 bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col gap-3 min-w-0 hover:border-primary/40 transition-colors">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wide text-on-surface-variant leading-tight">{label}</span>
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${t.icon}`}>
          <span className="material-symbols-outlined text-[18px] leading-none">{icon}</span>
        </div>
      </div>
      <div className="min-w-0">
        <div className={`text-2xl font-black tracking-tight tabular-nums truncate ${t.value}`}>{value}</div>
        {hint && <div className="text-[11px] text-on-surface-variant mt-0.5 leading-snug">{hint}</div>}
      </div>
    </div>
  );
}

const PILL_TONES = {
  green: 'bg-emerald-500/10 text-emerald-700',
  amber: 'bg-amber-500/10 text-amber-800',
  red: 'bg-error/10 text-error',
  blue: 'bg-primary/10 text-primary',
  muted: 'bg-surface-container text-on-surface-variant'
};

/** Nhãn bo tròn nhỏ. */
export function Pill({ tone = 'muted', children, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${PILL_TONES[tone] || PILL_TONES.muted} ${className}`}>
      {children}
    </span>
  );
}

/** Số đếm vi phạm: 0 hiện mờ, > 0 hiện nhãn màu. */
export function CountBadge({ value, tone = 'red' }) {
  const n = Number(value) || 0;
  if (n === 0) return <span className="text-on-surface-variant/60 tabular-nums">0</span>;
  return <Pill tone={tone}>{n}</Pill>;
}

/** Ảnh đại diện chữ cái đầu. */
export function Avatar({ name }) {
  const initial = String(name || '').trim().split(/\s+/).pop()?.charAt(0) || 'T';
  return (
    <div className="w-9 h-9 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center font-black text-sm">
      {initial.toUpperCase()}
    </div>
  );
}

/** Khối "Cách tính" thu gọn được. */
export function HowItWorks({ title = 'Cách tính các chỉ số', items = [] }) {
  return (
    <details className="group rounded-xl border border-surface-container bg-surface-container-low/60 text-xs">
      <summary className="cursor-pointer select-none list-none px-4 py-2.5 flex items-center gap-2 font-semibold text-on-surface-variant">
        <span className="material-symbols-outlined text-[18px]">info</span>
        {title}
        <span className="material-symbols-outlined text-[18px] ml-auto transition-transform group-open:rotate-180">expand_more</span>
      </summary>
      <ul className="px-4 pb-3 pt-1 space-y-1.5 text-on-surface-variant leading-relaxed list-disc pl-9">
        {items.map((item, i) => <li key={i}>{item}</li>)}
      </ul>
    </details>
  );
}

/** Ô trạng thái tải / lỗi / trống dùng chung. */
export function TableState({ kind, message, onRetry }) {
  if (kind === 'error') {
    return (
      <div className="py-12 px-6 text-center space-y-3">
        <span className="material-symbols-outlined text-[32px] text-error">error</span>
        <div className="font-bold text-error text-sm">{message}</div>
        {onRetry && (
          <button type="button" onClick={onRetry} className="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold cursor-pointer">
            Thử tải lại
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="py-14 text-center space-y-2">
      <span className="material-symbols-outlined text-[32px] text-on-surface-variant/50">person_search</span>
      <div className="text-sm text-on-surface-variant">{message}</div>
    </div>
  );
}
