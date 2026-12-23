import React from 'react';
import { Tooltip } from 'antd';
import { TONE_CLASSES, TONE_DOT, formatDate, getExpiryInfo } from './fleetUtils';

export function Pill({ tone = 'slate', children, dot = false, className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs leading-5 font-semibold ring-1 ring-inset whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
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
    <div>
      <div className="text-xs text-slate-500 leading-5 whitespace-nowrap">{label}</div>
      <div className="mt-0.5 flex items-center gap-2 whitespace-nowrap">
        <span className={`text-[13px] leading-5 font-mono ${info.level === 'EXPIRED' ? 'text-red-600 font-semibold' : 'text-slate-700'}`}>
          {formatDate(date)}
        </span>
        <Pill tone={info.tone}>{info.level === 'MISSING' ? 'Thiếu' : info.label}</Pill>
      </div>
    </div>
  );
}

/** Biểu tượng cảnh báo khi hồ sơ còn thiếu thông tin */
export function MissingHint({ fields }) {
  if (!fields?.length) return null;
  return (
    <Tooltip title={`Hồ sơ còn thiếu: ${fields.join(', ')}`}>
      <span className="inline-flex items-center gap-1 text-xs leading-5 font-semibold text-amber-700 cursor-help">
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

/** Thanh tỉ lệ trạng thái kèm chú thích, bấm chú thích để mở danh sách đã lọc */
export function StatusBar({ segments, total, onSelect }) {
  return (
    <div>
      <div className="flex h-2.5 w-full gap-0.5 rounded-full bg-slate-100 overflow-hidden">
        {total > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((s) => (
              <div
                key={s.key}
                className={`h-full ${TONE_DOT[s.tone]}`}
                style={{ width: `${(s.value / total) * 100}%` }}
                title={`${s.label}: ${s.value}`}
              />
            ))}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1">
        {segments.map((s) => {
          const pct = total > 0 ? Math.round((s.value / total) * 100) : 0;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => onSelect(s.key)}
              className="group flex items-center justify-between gap-3 px-2.5 py-2 -mx-2.5 rounded-lg text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5 min-w-0 text-sm leading-6 text-slate-600 group-hover:text-slate-900">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${TONE_DOT[s.tone]}`} />
                <span className="truncate">{s.label}</span>
              </span>
              <span className="flex items-baseline gap-1.5 shrink-0">
                <span className="text-[15px] font-semibold leading-6 text-slate-900 tabular-nums">{s.value}</span>
                <span className="w-9 text-right text-xs leading-5 text-slate-400 tabular-nums">{pct}%</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Ô cảnh báo ở màn tổng quan; giá trị 0 hiển thị màu trung tính */
export function AlertTile({ icon, label, value, hint, tone = 'amber', onClick }) {
  const calm = !value;
  const t = calm ? 'slate' : tone;
  const iconTone = { red: 'bg-red-50 text-red-600', amber: 'bg-amber-50 text-amber-600', slate: 'bg-slate-100 text-slate-400' }[t];
  const valueTone = { red: 'text-red-600', amber: 'text-slate-900', slate: 'text-slate-400' }[t];
  const border = { red: 'border-red-200/80 hover:border-red-300', amber: 'border-amber-200/80 hover:border-amber-300', slate: 'border-slate-200 hover:border-slate-300' }[t];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group w-full flex items-start gap-3.5 rounded-xl border bg-white p-4 text-left transition-all hover:shadow-sm cursor-pointer ${border}`}
    >
      <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${iconTone}`}>
        <span className="material-symbols-outlined text-[20px]">{icon}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium leading-5 text-slate-600">{label}</span>
        <span className={`block mt-1 text-2xl font-bold leading-8 tabular-nums ${valueTone}`}>{value}</span>
        <span className="block mt-1 text-xs leading-5 text-slate-500">{calm ? 'Mọi hồ sơ đều ổn' : hint}</span>
      </span>
    </button>
  );
}

/** Khung xương khi đang tải màn tổng quan */
export function OverviewSkeleton() {
  const head = (
    <div className="flex items-center gap-3.5 px-6 pt-5 pb-4 border-b border-slate-100">
      <div className="w-11 h-11 rounded-xl bg-slate-100" />
      <div className="space-y-2">
        <div className="h-3.5 w-28 rounded bg-slate-200" />
        <div className="h-3 w-20 rounded bg-slate-100" />
      </div>
    </div>
  );
  const block = (
    <div className="rounded-2xl border border-slate-200/80 bg-white">
      {head}
      <div className="px-6 py-5 space-y-6">
        <div className="h-2.5 w-full rounded-full bg-slate-100" />
        <div className="grid grid-cols-2 gap-x-6 gap-y-4">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-4 rounded bg-slate-100" />)}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="h-28 rounded-xl bg-slate-100" />
          <div className="h-28 rounded-xl bg-slate-100" />
        </div>
      </div>
    </div>
  );
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true">
      <div className="grid gap-6 lg:grid-cols-2">{block}{block}</div>
      <div className="rounded-2xl border border-slate-200/80 bg-white">
        {head}
        <div className="divide-y divide-slate-100">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-4 px-6 py-3.5">
              <div className="w-10 h-10 rounded-xl bg-slate-100" />
              <div className="space-y-2 flex-1">
                <div className="h-3.5 w-32 rounded bg-slate-200" />
                <div className="h-3 w-48 rounded bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, hint, onReset }) {
  return (
    <div className="py-14 flex flex-col items-center text-center">
      <span className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
        <span className="material-symbols-outlined">{icon}</span>
      </span>
      <div className="mt-4 text-sm font-semibold leading-6 text-slate-700">{title}</div>
      {hint && <div className="mt-1 text-[13px] leading-5 text-slate-500">{hint}</div>}
      {onReset && (
        <button type="button" onClick={onReset} className="mt-3 text-xs font-semibold text-blue-600 hover:underline cursor-pointer">
          Xóa bộ lọc
        </button>
      )}
    </div>
  );
}
