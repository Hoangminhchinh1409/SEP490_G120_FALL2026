"use client";
import React from 'react';
import { FLAG_META } from './workloadUi';

export default function FlagChips({ order, compact = false }) {
  const types = order?.flag_types || [];
  if (types.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
        <span className="material-symbols-outlined text-[14px]">check_circle</span>
        Đúng tiến độ
      </span>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5" title={order?.flag_reason || ''}>
      {types.map((t) => {
        const meta = FLAG_META[t] || { label: t, icon: 'flag', className: 'bg-error/10 text-error border-error/20' };
        return (
          <span
            key={t}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold whitespace-nowrap ${meta.className}`}
          >
            <span className="material-symbols-outlined text-[14px]">{meta.icon}</span>
            {!compact && meta.label}
          </span>
        );
      })}
    </div>
  );
}
