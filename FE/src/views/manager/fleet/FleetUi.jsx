import React from 'react';
import { Tooltip } from 'antd';
import { TONE_CLASSES, TONE_DOT, formatDate, getExpiryInfo } from './fleetUtils';

/** Thẻ số liệu, bấm vào để lọc danh sách */
export function StatCard({ icon, label, value, hint, tone = 'slate', active = false, onClick }) {
  const iconTone = {
    blue: 'bg-blue-50 text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    red: 'bg-red-50 text-red-600',
    violet: 'bg-violet-50 text-violet-600',
    slate: 'bg-slate-100 text-slate-600'
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group text-left w-full rounded-2xl border bg-white p-4 transition-all cursor-pointer ${
        active
          ? 'border-blue-500 ring-2 ring-blue-100 shadow-sm'
          : 'border-slate-200 hover:border-slate-300 hover:shadow-sm'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-500 truncate">{label}</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{value}</div>
        </div>
        <span className={`shrink-0 w-9 h-9 rounded-xl flex items-center justify-center ${iconTone}`}>
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </span>
      </div>
      {hint && <div className="mt-1 text-[11px] text-slate-400 truncate">{hint}</div>}
    </button>
  );
}

export function Pill({ tone = 'slate', children, dot = false, className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ring-1 ring-inset whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${TONE_DOT[tone]}`} />}
      {children}
    </span>
  );
}

/** Một dòng giấy tờ: tên — ngày hết hạn — số ngày còn lại */
export function ExpiryLine({ label, date }) {
  const info = getExpiryInfo(date);
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[11px] text-slate-400 leading-tight">{label}</div>
        <div className={`text-xs font-mono ${info.level === 'EXPIRED' ? 'text-red-600 font-semibold' : 'text-slate-700'}`}>
          {formatDate(date)}
        </div>
      </div>
      <Pill tone={info.tone}>{info.level === 'MISSING' ? 'Thiếu' : info.label}</Pill>
    </div>
  );
}

/** Biểu tượng cảnh báo khi hồ sơ còn thiếu thông tin */
export function MissingHint({ fields }) {
  if (!fields?.length) return null;
  return (
    <Tooltip title={`Hồ sơ còn thiếu: ${fields.join(', ')}`}>
      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-700 cursor-help">
        <span className="material-symbols-outlined text-[14px]">error</span>
        Thiếu {fields.length} mục
      </span>
    </Tooltip>
  );
}

/** Ô tìm kiếm dùng chung */
export function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="relative w-full sm:w-80">
      <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">search</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
          aria-label="Xóa tìm kiếm"
        >
          <span className="material-symbols-outlined text-[16px]">close</span>
        </button>
      )}
    </div>
  );
}

/** Nhóm nút lọc dạng chip */
export function FilterChips({ value, onChange, options }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
              active
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            {opt.label}
            <span className={`tabular-nums ${active ? 'text-white/70' : 'text-slate-400'}`}>{opt.count}</span>
          </button>
        );
      })}
    </div>
  );
}

export function EmptyState({ icon, title, hint, onReset }) {
  return (
    <div className="py-14 flex flex-col items-center text-center">
      <span className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
        <span className="material-symbols-outlined">{icon}</span>
      </span>
      <div className="mt-3 text-sm font-semibold text-slate-700">{title}</div>
      {hint && <div className="mt-1 text-xs text-slate-400">{hint}</div>}
      {onReset && (
        <button type="button" onClick={onReset} className="mt-3 text-xs font-semibold text-blue-600 hover:underline cursor-pointer">
          Xóa bộ lọc
        </button>
      )}
    </div>
  );
}
