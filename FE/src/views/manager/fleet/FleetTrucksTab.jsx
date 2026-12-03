import React, { useMemo, useState } from 'react';
import { Select, Spin, Popconfirm, Tooltip } from 'antd';
import FleetMaintenanceModal from './FleetMaintenanceModal';
import { StatCard, Pill, ExpiryLine, MissingHint, SearchBox, FilterChips, EmptyState } from './FleetUi';
import {
  getExpiryInfo,
  isAlertLevel,
  getTruckStatusMeta,
  normalizeStatus,
  truckPayload,
  truckBox,
  fmtNumber,
  getTruckMissingFields,
  LICENSE_CLASS_LABEL,
  WARN_DAYS,
  getMaintenanceMeta,
  isMaintenanceDue,
  formatDowntime
} from './fleetUtils';

const SEVERITY = { EXPIRED: 0, MISSING: 1, URGENT: 2, WARNING: 3, OK: 4 };

function enrichTruck(truck) {
  const status = normalizeStatus(truck.status, 'AVAILABLE');
  const inspection = getExpiryInfo(truck.inspection_expiry);
  const insurance = getExpiryInfo(truck.insurance_expiry);
  const worst = SEVERITY[inspection.level] <= SEVERITY[insurance.level] ? inspection : insurance;
  return {
    ...truck,
    _status: status,
    _inspection: inspection,
    _insurance: insurance,
    _docAlert: isAlertLevel(inspection.level) || isAlertLevel(insurance.level),
    _maintDue: isMaintenanceDue(truck),
    // Quá kỳ bảo dưỡng xếp ngay sau giấy tờ quá hạn; sắp đến kỳ ngang mức giấy tờ sắp hết hạn
    _severity: Math.min(
      SEVERITY[worst.level],
      truck.maintenance_status === 'OVERDUE' ? 1 : truck.maintenance_status === 'DUE_SOON' ? 3 : 4
    ),
    _missing: getTruckMissingFields(truck)
  };
}

export default function FleetTrucksTab({
  trucks,
  loading,
  searchText,
  setSearchText,
  selectedTruckStatus,
  setSelectedTruckStatus,
  handleOpenEditTruck,
  handleQuickStatusChange,
  handleDeleteTruck,
  onMaintenanceSaved,
  isReadOnly = false
}) {
  const [maintTruck, setMaintTruck] = useState(null);
  const enriched = useMemo(() => trucks.map(enrichTruck), [trucks]);

  const counts = useMemo(() => {
    const c = { ALL: enriched.length, AVAILABLE: 0, ON_TRIP: 0, MAINTENANCE: 0, INACTIVE: 0, DOC_ALERT: 0, EXPIRED: 0, MAINT_DUE: 0, MAINT_OVERDUE: 0 };
    enriched.forEach((t) => {
      if (c[t._status] !== undefined) c[t._status] += 1;
      if (t._docAlert) c.DOC_ALERT += 1;
      if (t._maintDue) c.MAINT_DUE += 1;
      if (t.maintenance_status === 'OVERDUE') c.MAINT_OVERDUE += 1;
      if (t._inspection.level === 'EXPIRED' || t._insurance.level === 'EXPIRED') c.EXPIRED += 1;
    });
    return c;
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return enriched
      .filter((t) => {
        const matchSearch =
          !q ||
          t.plate_number?.toLowerCase().includes(q) ||
          t.model?.toLowerCase().includes(q) ||
          t.gps_device_id?.toLowerCase().includes(q);
        const matchStatus =
          selectedTruckStatus === 'ALL' ||
          (selectedTruckStatus === 'DOC_ALERT'
            ? t._docAlert
            : selectedTruckStatus === 'MAINT_DUE'
              ? t._maintDue
              : t._status === selectedTruckStatus);
        return matchSearch && matchStatus;
      })
      .sort((a, b) => a._severity - b._severity || String(a.plate_number).localeCompare(String(b.plate_number)));
  }, [enriched, searchText, selectedTruckStatus]);

  const toggle = (val) => setSelectedTruckStatus(selectedTruckStatus === val ? 'ALL' : val);
  const hasFilter = Boolean(searchText) || selectedTruckStatus !== 'ALL';

  return (
    <div className="space-y-4">
      {/* Số liệu tổng quan */}
      <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">
        <StatCard icon="local_shipping" label="Tổng số xe" value={counts.ALL} hint={`${counts.INACTIVE} xe ngưng hoạt động`} tone="slate" active={selectedTruckStatus === 'ALL'} onClick={() => setSelectedTruckStatus('ALL')} />
        <StatCard icon="check_circle" label="Sẵn sàng nhận chuyến" value={counts.AVAILABLE} hint="Có thể điều phối ngay" tone="emerald" active={selectedTruckStatus === 'AVAILABLE'} onClick={() => toggle('AVAILABLE')} />
        <StatCard icon="route" label="Đang chạy chuyến" value={counts.ON_TRIP} hint={counts.ALL ? `${Math.round((counts.ON_TRIP / counts.ALL) * 100)}% đội xe đang hoạt động` : '—'} tone="blue" active={selectedTruckStatus === 'ON_TRIP'} onClick={() => toggle('ON_TRIP')} />
        <StatCard icon="build" label="Đang nằm xưởng" value={counts.MAINTENANCE} hint="Không nhận chuyến" tone="amber" active={selectedTruckStatus === 'MAINTENANCE'} onClick={() => toggle('MAINTENANCE')} />
        <StatCard icon="gpp_maybe" label="Giấy tờ cần xử lý" value={counts.DOC_ALERT} hint={counts.EXPIRED ? `${counts.EXPIRED} xe đã quá hạn` : `Hết hạn trong ${WARN_DAYS} ngày tới`} tone={counts.EXPIRED ? 'red' : 'amber'} active={selectedTruckStatus === 'DOC_ALERT'} onClick={() => toggle('DOC_ALERT')} />
        <StatCard icon="speed" label="Đến kỳ bảo dưỡng" value={counts.MAINT_DUE} hint={counts.MAINT_OVERDUE ? `${counts.MAINT_OVERDUE} xe đã quá kỳ` : 'Theo số km đã chạy'} tone={counts.MAINT_OVERDUE ? 'red' : 'amber'} active={selectedTruckStatus === 'MAINT_DUE'} onClick={() => toggle('MAINT_DUE')} />
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Thanh lọc */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 border-b border-slate-100">
          <SearchBox value={searchText} onChange={setSearchText} placeholder="Tìm biển số, dòng xe, mã GPS..." />
          <FilterChips
            value={selectedTruckStatus}
            onChange={setSelectedTruckStatus}
            options={[
              { value: 'ALL', label: 'Tất cả', count: counts.ALL },
              { value: 'AVAILABLE', label: 'Sẵn sàng', count: counts.AVAILABLE },
              { value: 'ON_TRIP', label: 'Đang chạy', count: counts.ON_TRIP },
              { value: 'MAINTENANCE', label: 'Bảo dưỡng', count: counts.MAINTENANCE },
              { value: 'INACTIVE', label: 'Ngưng hoạt động', count: counts.INACTIVE },
              { value: 'DOC_ALERT', label: 'Cần xử lý giấy tờ', count: counts.DOC_ALERT },
              { value: 'MAINT_DUE', label: 'Đến kỳ bảo dưỡng', count: counts.MAINT_DUE }
            ]}
          />
        </div>

        {loading ? (
          <div className="py-16 flex justify-center"><Spin size="large" /></div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="local_shipping"
            title={trucks.length === 0 ? 'Chưa có xe nào trong đội xe' : 'Không có xe phù hợp'}
            hint={trucks.length === 0 ? 'Bấm "Thêm xe mới" để khai báo chiếc xe đầu tiên.' : 'Thử đổi từ khóa hoặc bộ lọc trạng thái.'}
            onReset={hasFilter ? () => { setSearchText(''); setSelectedTruckStatus('ALL'); } : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-700">
              <thead className="bg-slate-50/70 text-slate-500 text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4 font-semibold">Xe</th>
                  <th className="py-3 px-4 font-semibold">Năng lực chở</th>
                  <th className="py-3 px-4 font-semibold min-w-[220px]">Giấy tờ xe</th>
                  <th className="py-3 px-4 font-semibold min-w-[200px]">Bảo dưỡng</th>
                  <th className="py-3 px-4 font-semibold">Trạng thái</th>
                  <th className="py-3 px-4 font-semibold text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((truck) => (
                  <TruckRow
                    key={truck.id}
                    truck={truck}
                    isReadOnly={isReadOnly}
                    onEdit={handleOpenEditTruck}
                    onStatusChange={handleQuickStatusChange}
                    onDeactivate={handleDeleteTruck}
                    onMaintenance={setMaintTruck}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && filtered.length > 0 && (
          <div className="px-4 py-2.5 border-t border-slate-100 text-xs text-slate-400">
            Hiển thị {filtered.length}/{trucks.length} xe · Xe có giấy tờ hoặc bảo dưỡng cần xử lý được xếp lên đầu.
          </div>
        )}
      </div>

      {maintTruck && (
        <FleetMaintenanceModal
          key={maintTruck.id}
          open
          truck={maintTruck}
          isReadOnly={isReadOnly}
          onClose={() => setMaintTruck(null)}
          onSaved={onMaintenanceSaved}
        />
      )}
    </div>
  );
}

function TruckRow({ truck, isReadOnly, onEdit, onStatusChange, onDeactivate, onMaintenance }) {
  const status = getTruckStatusMeta(truck._status);
  const payload = truckPayload(truck);
  const box = truckBox(truck);
  const inspectionExpired = truck._inspection.level === 'EXPIRED';
  const rowTint = truck._severity === 0 ? 'bg-red-50/30' : '';

  return (
    <tr className={`hover:bg-slate-50/80 transition-colors align-top ${rowTint}`}>
      {/* Xe */}
      <td className="py-3.5 px-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[20px]">local_shipping</span>
          </div>
          <div className="min-w-0">
            <div className="font-mono font-bold text-slate-900 tracking-wide whitespace-nowrap">{truck.plate_number}</div>
            <div className="text-xs text-slate-500">{truck.model || <span className="italic text-slate-400">Chưa có dòng xe</span>}</div>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              {truck.gps_device_id ? (
                <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-500 font-mono">
                  <span className="material-symbols-outlined text-[13px] text-emerald-600">satellite_alt</span>
                  {truck.gps_device_id}
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-400">
                  <span className="material-symbols-outlined text-[13px]">location_off</span>
                  Chưa gắn GPS
                </span>
              )}
              <MissingHint fields={truck._missing.filter((f) => f !== 'Thiết bị GPS')} />
            </div>
          </div>
        </div>
      </td>

      {/* Năng lực chở */}
      <td className="py-3.5 px-4">
        {payload != null ? (
          <div className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
            {fmtNumber(payload / 1000, 1)} tấn
            <span className="ml-1 text-xs font-normal text-slate-400">({fmtNumber(payload)} kg)</span>
          </div>
        ) : (
          <div className="text-xs italic text-slate-400">Chưa có tải trọng</div>
        )}
        <div className="text-xs text-slate-500 tabular-nums mt-0.5">
          {box ? (
            <>Thùng {fmtNumber(box.l)} × {fmtNumber(box.w)} × {fmtNumber(box.h)} cm · <b className="font-semibold text-slate-700">{fmtNumber(box.volume, 1)} m³</b></>
          ) : (
            <span className="italic text-slate-400">Chưa có kích thước thùng</span>
          )}
        </div>
        <div className="mt-1.5">
          {truck.required_license_class ? (
            <Tooltip title={LICENSE_CLASS_LABEL[truck.required_license_class]}>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                <span className="material-symbols-outlined text-[14px] text-slate-400">badge</span>
                Cần bằng hạng <b>{truck.required_license_class}</b>
              </span>
            </Tooltip>
          ) : (
            <span className="text-[11px] italic text-slate-400">Chưa đặt hạng bằng yêu cầu</span>
          )}
        </div>
      </td>

      {/* Giấy tờ xe */}
      <td className="py-3.5 px-4">
        <div className="space-y-2 max-w-[260px]">
          <ExpiryLine label="Đăng kiểm" date={truck.inspection_expiry} />
          <ExpiryLine label="Bảo hiểm trách nhiệm" date={truck.insurance_expiry} />
        </div>
      </td>

      {/* Bảo dưỡng */}
      <td className="py-3.5 px-4">
        <MaintenanceCell truck={truck} />
      </td>

      {/* Trạng thái */}
      <td className="py-3.5 px-4">
        {truck._status === 'ON_TRIP' || isReadOnly ? (
          <Tooltip title={truck._status === 'ON_TRIP' ? 'Trạng thái do hệ thống tự cập nhật khi xe nhận và kết thúc chuyến.' : undefined}>
            <span><Pill tone={status.tone} dot>{status.label}</Pill></span>
          </Tooltip>
        ) : (
          <Select
            value={truck._status}
            size="small"
            className="w-44"
            onChange={(val) => onStatusChange(truck.id, val)}
            options={[
              {
                value: 'AVAILABLE',
                disabled: inspectionExpired,
                label: inspectionExpired ? 'Sẵn sàng (đăng kiểm đã hết hạn)' : 'Sẵn sàng'
              },
              { value: 'MAINTENANCE', label: 'Bảo dưỡng / Sửa chữa' },
              { value: 'INACTIVE', label: 'Ngưng hoạt động' }
            ]}
            labelRender={() => <Pill tone={status.tone} dot>{status.label}</Pill>}
            variant="borderless"
          />
        )}
        {inspectionExpired && truck._status !== 'ON_TRIP' && (
          <div className="mt-1.5 text-[11px] text-red-600 flex items-center gap-1">
            <span className="material-symbols-outlined text-[13px]">lock</span>
            Không thể điều phối đến khi gia hạn đăng kiểm
          </div>
        )}
        {inspectionExpired && truck._status === 'ON_TRIP' && (
          <div className="mt-1.5 text-[11px] text-red-600 flex items-center gap-1">
            <span className="material-symbols-outlined text-[13px]">warning</span>
            Đang chạy khi đăng kiểm đã hết hạn
          </div>
        )}
      </td>

      {/* Thao tác */}
      <td className="py-3.5 px-4 text-right">
        <div className="inline-flex items-center gap-1">
          <Tooltip title={isReadOnly ? 'Xem bảo dưỡng' : 'Bảo dưỡng và số km'}>
            <button
              type="button"
              onClick={() => onMaintenance(truck)}
              className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[19px]">build</span>
            </button>
          </Tooltip>
          <Tooltip title={isReadOnly ? 'Xem chi tiết xe' : 'Sửa thông tin xe'}>
            <button
              type="button"
              onClick={() => onEdit(truck)}
              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[19px]">{isReadOnly ? 'visibility' : 'edit'}</span>
            </button>
          </Tooltip>
          {!isReadOnly && truck._status !== 'INACTIVE' && (
            truck._status === 'ON_TRIP' ? (
              <Tooltip title="Xe đang chạy chuyến, không thể ngưng hoạt động">
                <span className="p-1.5 text-slate-300 cursor-not-allowed inline-flex">
                  <span className="material-symbols-outlined text-[19px]">block</span>
                </span>
              </Tooltip>
            ) : (
              <Popconfirm
                title="Ngưng hoạt động xe này?"
                description={`Xe ${truck.plate_number} sẽ không còn được điều phối. Có thể bật lại sau.`}
                okText="Ngưng hoạt động"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                onConfirm={() => onDeactivate(truck.id)}
              >
                <Tooltip title="Ngưng hoạt động">
                  <button type="button" className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer">
                    <span className="material-symbols-outlined text-[19px]">block</span>
                  </button>
                </Tooltip>
              </Popconfirm>
            )
          )}
        </div>
      </td>
    </tr>
  );
}

function MaintenanceCell({ truck }) {
  const meta = getMaintenanceMeta(truck);
  const interval = truck.maintenance_interval_km || 10000;
  const hasPlan = truck.next_maintenance_km != null && truck.current_odometer_km != null;
  const used = hasPlan ? Math.min(100, Math.max(0, ((interval - truck.km_until_maintenance) / interval) * 100)) : 0;
  const barTone = { red: 'bg-red-500', orange: 'bg-orange-500', emerald: 'bg-emerald-500' }[meta.tone] || 'bg-slate-300';

  return (
    <div className="max-w-[220px]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
          {truck.current_odometer_km != null ? `${fmtNumber(truck.current_odometer_km)} km` : 'Số km: —'}
        </span>
        <Pill tone={meta.tone}>{meta.short}</Pill>
      </div>
      {hasPlan ? (
        <>
          <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className={`h-full rounded-full ${barTone}`} style={{ width: `${used}%` }} />
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {truck.km_until_maintenance > 0
              ? `Còn ${fmtNumber(truck.km_until_maintenance)} km đến kỳ ${fmtNumber(truck.next_maintenance_km)} km`
              : `Quá kỳ ${fmtNumber(Math.abs(truck.km_until_maintenance))} km`}
          </div>
        </>
      ) : (
        <div className="mt-1 text-[11px] text-slate-400">
          {truck.maintenance_status === 'NO_HISTORY' ? 'Chưa ghi nhận lần bảo dưỡng nào' : 'Nhập số km để theo dõi kỳ bảo dưỡng'}
        </div>
      )}
      {truck._status === 'MAINTENANCE' && truck.downtime_hours != null && (
        <div className="mt-1 text-[11px] font-semibold text-amber-700 flex items-center gap-1">
          <span className="material-symbols-outlined text-[13px]">schedule</span>
          Nằm xưởng {formatDowntime(truck.downtime_hours)}
        </div>
      )}
    </div>
  );
}
