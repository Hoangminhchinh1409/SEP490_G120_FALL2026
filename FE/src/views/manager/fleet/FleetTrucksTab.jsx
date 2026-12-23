import React, { useMemo } from 'react';
import { Select, Spin, Popconfirm, Tooltip } from 'antd';
import { Pill, ExpiryLine, MissingHint, SearchBox, FilterChips, EmptyState } from './FleetUi';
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
  onOpenMaintenance,
  isReadOnly = false
}) {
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

  const hasFilter = Boolean(searchText) || selectedTruckStatus !== 'ALL';

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Thanh lọc */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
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
            hint={trucks.length === 0 ? 'Bấm "Thêm xe" để khai báo chiếc xe đầu tiên.' : 'Thử đổi từ khóa hoặc bộ lọc trạng thái.'}
            onReset={hasFilter ? () => { setSearchText(''); setSelectedTruckStatus('ALL'); } : undefined}
          />
        ) : (
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full text-left text-sm leading-6 text-slate-700">
              <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500 text-[11px] leading-4 uppercase tracking-[0.08em] shadow-[inset_0_-1px_0_#f1f5f9]">
                <tr>
                  <th className="py-3 px-3.5 font-semibold">Xe</th>
                  <th className="py-3 px-3.5 font-semibold">Năng lực chở</th>
                  <th className="py-3 px-3.5 font-semibold">Giấy tờ xe</th>
                  <th className="py-3 px-3.5 font-semibold">Bảo dưỡng</th>
                  <th className="py-3 px-3.5 font-semibold w-[170px]">Trạng thái</th>
                  <th className="py-3 px-3.5 font-semibold text-right w-[120px]">Thao tác</th>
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
                    onMaintenance={onOpenMaintenance}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && filtered.length > 0 && (
          <div className="px-5 py-3 border-t border-slate-100 text-xs leading-5 text-slate-500">
            Hiển thị {filtered.length}/{trucks.length} xe · Xe có giấy tờ hoặc bảo dưỡng cần xử lý được xếp lên đầu.
          </div>
        )}
      </div>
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
      <td className="py-4 px-3.5">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[20px]">local_shipping</span>
          </div>
          <div className="min-w-0">
            <div className="font-mono font-bold text-slate-900 tracking-wide whitespace-nowrap">{truck.plate_number}</div>
            <div className="text-xs leading-5 text-slate-500 truncate max-w-[140px]" title={truck.model || undefined}>{truck.model || <span className="italic text-slate-400">Chưa có dòng xe</span>}</div>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              {truck.gps_device_id ? (
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs leading-5 text-slate-500 font-mono">
                  <span className="material-symbols-outlined text-[13px] text-emerald-600">satellite_alt</span>
                  {truck.gps_device_id}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs leading-5 text-slate-400">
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
      <td className="py-4 px-3.5">
        {payload != null ? (
          <div className="font-semibold text-slate-900 tabular-nums whitespace-nowrap">
            {fmtNumber(payload / 1000, 1)} tấn
            <span className="ml-1 text-xs font-normal text-slate-400">({fmtNumber(payload)} kg)</span>
          </div>
        ) : (
          <div className="text-xs italic text-slate-400">Chưa có tải trọng</div>
        )}
        {box ? (
          <div className="mt-1 text-xs leading-5 text-slate-500 tabular-nums whitespace-nowrap">
            <div>Thùng {fmtNumber(box.l)}×{fmtNumber(box.w)}×{fmtNumber(box.h)} cm</div>
            <div>Thể tích <b className="font-semibold text-slate-700">{fmtNumber(box.volume, 1)} m³</b></div>
          </div>
        ) : (
          <div className="mt-1 text-xs leading-5 italic text-slate-400">Chưa có kích thước thùng</div>
        )}
        <div className="mt-1.5">
          {truck.required_license_class ? (
            <Tooltip title={LICENSE_CLASS_LABEL[truck.required_license_class]}>
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs leading-5 text-slate-600">
                <span className="material-symbols-outlined text-[14px] text-slate-400">badge</span>
                Cần bằng hạng <b>{truck.required_license_class}</b>
              </span>
            </Tooltip>
          ) : (
            <span className="text-xs leading-5 italic text-slate-400">Chưa đặt hạng bằng yêu cầu</span>
          )}
        </div>
      </td>

      {/* Giấy tờ xe */}
      <td className="py-4 px-3.5">
        <div className="space-y-3 max-w-[260px]">
          <ExpiryLine label="Đăng kiểm" date={truck.inspection_expiry} />
          <ExpiryLine label="Bảo hiểm trách nhiệm" date={truck.insurance_expiry} />
        </div>
      </td>

      {/* Bảo dưỡng */}
      <td className="py-4 px-3.5">
        <MaintenanceCell truck={truck} />
      </td>

      {/* Trạng thái */}
      <td className="py-4 px-3.5">
        {truck._status === 'ON_TRIP' || isReadOnly ? (
          <Tooltip title={truck._status === 'ON_TRIP' ? 'Trạng thái do hệ thống tự cập nhật khi xe nhận và kết thúc chuyến.' : undefined}>
            <span><Pill tone={status.tone} dot>{status.label}</Pill></span>
          </Tooltip>
        ) : (
          <Select
            value={truck._status}
            size="small"
            className="w-[140px]"
            popupMatchSelectWidth={false}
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
            labelRender={() => <Pill tone={status.tone} dot>{truck._status === 'MAINTENANCE' ? 'Bảo dưỡng' : status.label}</Pill>}
            variant="borderless"
          />
        )}
        {inspectionExpired && truck._status !== 'ON_TRIP' && (
          <div className="mt-2 text-xs leading-5 text-red-600 flex items-center gap-1">
            <span className="material-symbols-outlined text-[13px]">lock</span>
            Không thể điều phối đến khi gia hạn đăng kiểm
          </div>
        )}
        {inspectionExpired && truck._status === 'ON_TRIP' && (
          <div className="mt-2 text-xs leading-5 text-red-600 flex items-center gap-1">
            <span className="material-symbols-outlined text-[13px]">warning</span>
            Đang chạy khi đăng kiểm đã hết hạn
          </div>
        )}
      </td>

      {/* Thao tác */}
      <td className="py-4 px-3.5 text-right">
        <div className="inline-flex items-center gap-1">
          <Tooltip title={isReadOnly ? 'Xem bảo dưỡng' : 'Bảo dưỡng và số km'}>
            <button
              type="button"
              onClick={() => onMaintenance(truck)}
              className="p-1 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[19px]">build</span>
            </button>
          </Tooltip>
          <Tooltip title={isReadOnly ? 'Xem chi tiết xe' : 'Sửa thông tin xe'}>
            <button
              type="button"
              onClick={() => onEdit(truck)}
              className="p-1 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[19px]">{isReadOnly ? 'visibility' : 'edit'}</span>
            </button>
          </Tooltip>
          {!isReadOnly && truck._status !== 'INACTIVE' && (
            truck._status === 'ON_TRIP' ? (
              <Tooltip title="Xe đang chạy chuyến, không thể ngưng hoạt động">
                <span className="p-1 text-slate-300 cursor-not-allowed inline-flex">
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
                  <button type="button" className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer">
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
    <div className="w-[176px]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap">
          {truck.current_odometer_km != null ? `${fmtNumber(truck.current_odometer_km)} km` : 'Số km: —'}
        </span>
        <Pill tone={meta.tone}>{meta.short}</Pill>
      </div>
      {hasPlan ? (
        <>
          <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className={`h-full rounded-full ${barTone}`} style={{ width: `${used}%` }} />
          </div>
          <div className="mt-1 text-xs leading-5 text-slate-500 tabular-nums">
            {truck.km_until_maintenance > 0
              ? `Còn ${fmtNumber(truck.km_until_maintenance)} km đến kỳ ${fmtNumber(truck.next_maintenance_km)} km`
              : `Quá kỳ ${fmtNumber(Math.abs(truck.km_until_maintenance))} km`}
          </div>
        </>
      ) : (
        <div className="mt-1 text-xs leading-5 text-slate-400">
          {truck.maintenance_status === 'NO_HISTORY' ? 'Chưa ghi nhận lần bảo dưỡng nào' : 'Nhập số km để theo dõi kỳ bảo dưỡng'}
        </div>
      )}
      {truck._status === 'MAINTENANCE' && truck.downtime_hours != null && (
        <div className="mt-1 text-xs leading-5 font-semibold text-amber-700 flex items-center gap-1">
          <span className="material-symbols-outlined text-[13px]">schedule</span>
          Nằm xưởng {formatDowntime(truck.downtime_hours)}
        </div>
      )}
    </div>
  );
}
