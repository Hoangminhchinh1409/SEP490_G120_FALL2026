import React, { useMemo, useState } from 'react';
import { Spin, Tooltip } from 'antd';
import { Pill, MissingHint, SearchBox, FilterChips, EmptyState } from './FleetUi';
import {
  getExpiryInfo,
  isAlertLevel,
  getDriverStatusMeta,
  normalizeStatus,
  formatDate,
  getDriverMissingFields,
  LICENSE_CLASS_LABEL
} from './fleetUtils';

const SEVERITY = { EXPIRED: 0, MISSING: 1, URGENT: 2, WARNING: 3, OK: 4 };
const DRIVABLE = { B2: ['B2'], C: ['B2', 'C'], FC: ['B2', 'C', 'FC'] };

const initials = (name) =>
  String(name || 'T')
    .trim()
    .split(/\s+/)
    // Bỏ các phần không bắt đầu bằng chữ cái, ví dụ "(511)"
    .filter((w) => /^\p{L}/u.test(w))
    .slice(-2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('') || 'T';

function enrichDriver(d) {
  const license = getExpiryInfo(d.expiry || d.license_expiry);
  return {
    ...d,
    _name: d.full_name || d.name || 'Tài xế',
    _class: normalizeStatus(d.license_class || d.license, '') || null,
    _status: normalizeStatus(d.status),
    _license: license,
    _licenseAlert: isAlertLevel(license.level),
    _severity: SEVERITY[license.level],
    _missing: getDriverMissingFields(d)
  };
}

export default function FleetDriversTab({ drivers, loading, filter, setFilter, handleOpenEditDriver, isReadOnly = false }) {
  const [search, setSearch] = useState('');

  const enriched = useMemo(() => drivers.map(enrichDriver), [drivers]);

  const counts = useMemo(() => {
    const c = { ALL: enriched.length, ACTIVE: 0, ON_TRIP: 0, RESTING: 0, INACTIVE: 0, LICENSE_ALERT: 0, EXPIRED: 0 };
    enriched.forEach((d) => {
      if (c[d._status] !== undefined) c[d._status] += 1;
      if (d._licenseAlert) c.LICENSE_ALERT += 1;
      if (d._license.level === 'EXPIRED') c.EXPIRED += 1;
    });
    return c;
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched
      .filter((d) => {
        const matchSearch =
          !q ||
          d._name.toLowerCase().includes(q) ||
          String(d.phone || '').includes(q) ||
          String(d.license_number || '').toLowerCase().includes(q) ||
          String(d.email || '').toLowerCase().includes(q);
        const matchFilter =
          filter === 'ALL' || (filter === 'LICENSE_ALERT' ? d._licenseAlert : d._status === filter);
        return matchSearch && matchFilter;
      })
      .sort((a, b) => a._severity - b._severity || a._name.localeCompare(b._name, 'vi'));
  }, [enriched, search, filter]);

  const hasFilter = Boolean(search) || filter !== 'ALL';

  return (
    <div className="space-y-4">

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
          <SearchBox value={search} onChange={setSearch} placeholder="Tìm tên, số điện thoại, số GPLX..." />
          <FilterChips
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'ALL', label: 'Tất cả', count: counts.ALL },
              { value: 'ACTIVE', label: 'Hoạt động', count: counts.ACTIVE },
              { value: 'ON_TRIP', label: 'Đang chạy', count: counts.ON_TRIP },
              { value: 'RESTING', label: 'Đang nghỉ', count: counts.RESTING },
              { value: 'INACTIVE', label: 'Tạm dừng', count: counts.INACTIVE },
              { value: 'LICENSE_ALERT', label: 'Cần xử lý GPLX', count: counts.LICENSE_ALERT }
            ]}
          />
        </div>

        {loading ? (
          <div className="py-16 flex justify-center"><Spin size="large" /></div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="badge"
            title={drivers.length === 0 ? 'Chưa có hồ sơ tài xế' : 'Không có tài xế phù hợp'}
            hint={drivers.length === 0 ? 'Bấm "Thêm tài xế" để tạo hồ sơ và tài khoản đăng nhập cho tài xế.' : 'Thử đổi từ khóa hoặc bộ lọc.'}
            onReset={hasFilter ? () => { setSearch(''); setFilter('ALL'); } : undefined}
          />
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full text-left text-sm leading-6 text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 text-[11px] leading-4 uppercase tracking-[0.08em] shadow-[inset_0_-1px_0_#f1f5f9]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Tài xế</th>
                  <th className="py-3 px-4 font-semibold">Liên hệ</th>
                  <th className="py-3 px-4 font-semibold">Giấy phép lái xe</th>
                  <th className="py-3 px-4 font-semibold">Hạn GPLX</th>
                  <th className="py-3 px-4 font-semibold">Trạng thái</th>
                  <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((d) => (
                  <DriverRow key={d.id} driver={d} isReadOnly={isReadOnly} onOpen={handleOpenEditDriver} />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && filtered.length > 0 && (
          <div className="px-5 py-3 border-t border-slate-100 text-xs leading-5 text-slate-500">
            Hiển thị {filtered.length}/{drivers.length} tài xế · Tài xế có GPLX quá hạn hoặc sắp hết hạn được xếp lên đầu.
          </div>
        )}
      </div>
    </div>
  );
}

function DriverRow({ driver: d, isReadOnly, onOpen }) {
  const status = getDriverStatusMeta(d._status);
  const expired = d._license.level === 'EXPIRED';
  const avatarTone = {
    emerald: 'bg-emerald-100 text-emerald-700',
    blue: 'bg-blue-100 text-blue-700',
    violet: 'bg-violet-100 text-violet-700',
    slate: 'bg-slate-100 text-slate-500'
  }[status.tone];

  return (
    <tr className={`hover:bg-slate-50/80 transition-colors align-top ${expired ? 'bg-red-50/30' : ''}`}>
      <td className="py-4 px-4">
        <div className="flex items-start gap-3">
          <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${avatarTone}`}>
            {initials(d._name)}
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-slate-900">{d._name}</div>
            <div className="text-xs leading-5 text-slate-400">{d.username ? `Tài khoản: ${d.username}` : 'Chưa có tên đăng nhập'}</div>
            <div className="mt-1"><MissingHint fields={d._missing} /></div>
          </div>
        </div>
      </td>

      <td className="py-4 px-4">
        {d.phone ? (
          <a href={`tel:${d.phone}`} className="inline-flex items-center gap-1 text-sm font-mono text-slate-800 hover:text-blue-600">
            <span className="material-symbols-outlined text-[15px] text-slate-400">call</span>
            {d.phone}
          </a>
        ) : (
          <span className="text-xs italic text-slate-400">Chưa có số điện thoại</span>
        )}
        <div className="text-xs leading-5 text-slate-400 truncate max-w-[200px]">{d.email || 'Chưa có email'}</div>
      </td>

      <td className="py-4 px-4">
        <div className="font-mono font-semibold text-slate-900">
          {d.license_number || <span className="font-sans text-xs italic font-normal text-slate-400">Chưa có số GPLX</span>}
        </div>
        {d._class ? (
          <Tooltip title={`Lái được xe yêu cầu hạng: ${(DRIVABLE[d._class] || [d._class]).join(', ')}`}>
            <span className="mt-1 inline-flex items-center gap-1.5 whitespace-nowrap text-xs leading-5 text-slate-600 cursor-help">
              <span className="px-1.5 py-px rounded-md bg-slate-900 text-white font-bold">{d._class}</span>
              {LICENSE_CLASS_LABEL[d._class] || ''}
            </span>
          </Tooltip>
        ) : (
          <div className="text-xs leading-5 italic text-slate-400">Chưa có hạng bằng</div>
        )}
      </td>

      <td className="py-4 px-4">
        <div className={`text-xs font-mono ${expired ? 'text-red-600 font-semibold' : 'text-slate-700'}`}>
          {formatDate(d.expiry || d.license_expiry)}
        </div>
        <div className="mt-1">
          <Pill tone={d._license.tone}>{d._license.level === 'MISSING' ? 'Thiếu' : d._license.label}</Pill>
        </div>
      </td>

      <td className="py-4 px-4">
        <Pill tone={status.tone} dot>{status.label}</Pill>
        {expired && (d._status === 'ACTIVE' || d._status === 'ON_TRIP') && (
          <div className="mt-2 text-xs leading-5 text-red-600 flex items-center gap-1 max-w-[180px]">
            <span className="material-symbols-outlined text-[13px]">warning</span>
            GPLX hết hạn nhưng vẫn đang hoạt động
          </div>
        )}
      </td>

      <td className="py-4 px-4 text-right">
        <button
          type="button"
          onClick={() => onOpen(d)}
          className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 cursor-pointer transition-colors"
        >
          <span className="material-symbols-outlined text-[16px]">{isReadOnly ? 'visibility' : 'edit'}</span>
          {isReadOnly ? 'Xem hồ sơ' : 'Sửa hồ sơ'}
        </button>
      </td>
    </tr>
  );
}
