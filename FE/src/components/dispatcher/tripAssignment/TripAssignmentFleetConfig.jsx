import React from 'react';
import { Tag, Select, Radio } from 'antd';
import { Truck, AlertTriangle } from 'lucide-react';
import { getVehicleSpecByKey } from '../../../data/dispatcherPresets';

const { Option } = Select;

export default function TripAssignmentFleetConfig({
  order,
  orderCode,
  customerName,
  actualWeight,
  chargeableWeight,
  cargoVolume,
  plannedStart,
  routeSummary,
  vehicleAnalysis,
  transportMode,
  setTransportMode,
  multiDropMode,
  handleChangeMultiDropMode,
  stops,
  selectedTruckPlate,
  setSelectedTruckPlate,
  selectedTruckSpec,
  INTERNAL_FLEET_OPTIONS,
  trucks,
  driverCount,
  setDriverCount,
  totalTripHours,
  selectedDriver1,
  setSelectedDriver1,
  selectedDriver2,
  setSelectedDriver2,
  drivers
}) {
  const [mountNowMs] = React.useState(() => Date.now());
  return (
    <div className="space-y-3.5">
      {/* Cấu hình điểm trả hàng */}
      <div className="p-3 bg-white border border-gray-300 rounded text-xs space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-gray-700">
            Cấu hình điểm trả hàng: <span className="text-gray-500 font-normal">Mặc định 1 điểm trả chuẩn theo đơn</span>
          </span>
          <Tag color={multiDropMode === 'MULTI_POINTS' ? 'blue': 'green'} className="m-0 text-[10px] font-semibold">
            {multiDropMode === 'MULTI_POINTS' ? `${stops.filter(s => s.type === 'DROPOFF').length} điểm trả`: '1 điểm trả duy nhất'}
          </Tag>
        </div>
        
        <Radio.Group 
          value={multiDropMode} 
          onChange={e => handleChangeMultiDropMode(e.target.value)}
          className="space-y-1.5 block"
        >
          <Radio value="STANDALONE" className="text-xs text-gray-700 block">
            <b>Chuyến thẳng 1 điểm trả (Mặc định):</b> Xe chạy tuyến ngắn nhất trả toàn bộ hàng tại 1 điểm giao duy nhất của đơn
          </Radio>
          <Radio value="MULTI_POINTS" className="text-xs text-gray-700 block">
            <b>Ghép chuyến nhiều điểm trả theo yêu cầu:</b> Khi khách yêu cầu chia hàng trả tại nhiều kho/điểm nhận khác nhau (bổ sung vào thứ tự điểm dừng bên dưới)
          </Radio>
        </Radio.Group>
      </div>

      {/* Chọn Xe và Số tài xế */}
      <div className="grid grid-cols-12 gap-3 items-end">
        <div className="col-span-8 space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-gray-700">
              Xe (Cùng tải trọng đã chốt {selectedTruckSpec.label}) *
            </label>
            <span className="text-[11px] text-indigo-600 font-medium">
              Thùng: {selectedTruckSpec.boxDimText || selectedTruckSpec.boxText} · Tối đa {selectedTruckSpec.maxPayloadKg.toLocaleString()} kg
            </span>
          </div>
          <Select
            className="w-full text-xs"
            value={selectedTruckPlate}
            onChange={setSelectedTruckPlate}
            optionLabelProp="label"
            popupMatchSelectWidth={false}
            styles={{ popup: { root: { minWidth: 340 } } }}
          >
            {INTERNAL_FLEET_OPTIONS.map(opt => {
              const badgeCls =
                opt.badgeType === 'CONFLICT'
                  ? 'bg-red-50 text-red-600'
                  : opt.badgeType === 'ON_TRIP_FREE'
                  ? 'bg-emerald-50 text-emerald-700'
                  : opt.badgeType === 'MAINTENANCE' || opt.badgeType === 'OTHER'
                  ? 'bg-gray-100 text-gray-500'
                  : 'bg-emerald-50 text-emerald-700';

              return (
                <Option
                  key={opt.value}
                  value={opt.value}
                  label={opt.shortLabel || opt.label}
                  disabled={opt.disabled}
                >
                  <div className="py-0.5 leading-tight">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-mono font-bold text-xs ${opt.disabled ? 'text-gray-400' : 'text-gray-900'}`}>
                        {opt.plate}
                      </span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${badgeCls}`}>
                        {opt.statusLabel || 'Sẵn sàng'}
                      </span>
                    </div>
                    <div className="text-[11px] text-gray-500 mt-0.5">
                      {opt.modelText || 'Xe tải'} · Tải trọng {opt.payloadText || '—'}
                    </div>
                  </div>
                </Option>
              );
            })}
            {trucks
              .filter(t => !INTERNAL_FLEET_OPTIONS.some(o => o.plate === (t.plate || t.plate_number)))
              .map(t => {
                const rawSt = String(t.status || '').toUpperCase();
                const isAvail = rawSt === 'AVAILABLE' || rawSt === 'ACTIVE';
                const p = t.plate || t.plate_number;
                return (
                  <Option
                    key={p}
                    value={`${p} - ${t.payload_kg} kg - ${t.status}`}
                    label={`${p} (${t.payload_kg} kg)`}
                    disabled={!isAvail}
                  >
                    <div className="py-0.5 leading-tight flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-xs">{p}</span>
                      <span className="text-[11px] text-gray-500">{t.payload_kg} kg · {t.status}</span>
                    </div>
                  </Option>
                );
              })}
          </Select>
        </div>

        <div className="col-span-4 space-y-1">
          <label className="text-xs font-semibold text-gray-700 block">
            Số tài xế *
          </label>
          <div className="inline-flex rounded border border-gray-300 overflow-hidden w-full">
            <button
              type="button"
              onClick={() => setDriverCount(1)}
              className={`flex-1 py-1 text-xs font-semibold transition ${
                driverCount === 1 
                  ? 'bg-blue-100 text-blue-900 border-r border-blue-200' 
                  : 'bg-white text-gray-700 hover:bg-gray-50 border-r border-gray-300'
              }`}
            >
              1 tài xế
            </button>
            <button
              type="button"
              onClick={() => setDriverCount(2)}
              className={`flex-1 py-1 text-xs font-semibold transition ${
                driverCount === 2 
                  ? 'bg-blue-100 text-blue-900' 
                  : 'bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              2 tài xế
            </button>
          </div>
        </div>
      </div>

      {/* Cảnh báo quá tải hoặc ca chạy dài */}
      {(Number(actualWeight) || 0) > selectedTruckSpec.maxPayloadKg && (
        <div className="p-2.5 bg-red-50 border border-red-300 rounded text-[11px] text-red-900 flex items-center gap-1.5">
          <AlertTriangle size={14} className="text-red-600 shrink-0" />
          <span>
            Cảnh báo quá tải (BR-12 / MSG34): Khối lượng thực tế (<b>{(Number(actualWeight) || 0).toLocaleString()} kg</b>) vượt tải trọng xe đang chọn (<b>{selectedTruckSpec.maxPayloadKg.toLocaleString()} kg</b>).
            {vehicleAnalysis?.recommendedSpec?.label ? (
              <> Đề xuất chọn <b>{vehicleAnalysis.recommendedSpec.label}</b>!</>
            ) : null}
          </span>
        </div>
      )}

      {totalTripHours > 8 && (
        <div className="p-2.5 bg-amber-50 border border-amber-300 rounded text-[11px] text-amber-900 flex items-center gap-1.5">
          <AlertTriangle size={14} className="text-amber-600 shrink-0" />
          <span>
            <b>MSG43:</b> Thời gian chạy dự kiến <b>{totalTripHours.toFixed(1)} giờ</b> (&gt; 8 giờ) – đề xuất bố trí 2 tài xế.
          </span>
        </div>
      )}

      {/* Chọn Tài xế 1 & Tài xế 2 */}
      {(() => {
        const parseStartMs = (raw) => {
          if (!raw) return mountNowMs;
          const str = String(raw).trim();
          const vn = str.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/);
          if (vn) {
            const dt = new Date(`${vn[3]}-${vn[2]}-${vn[1]}T${vn[4]}:${vn[5]}:00+07:00`);
            if (!Number.isNaN(dt.getTime())) return dt.getTime();
          }
          const parsed = new Date(str).getTime();
          return Number.isNaN(parsed) ? mountNowMs : parsed;
        };
        const newStartMs = parseStartMs(plannedStart);
        const newDurMs = (Number(totalTripHours) > 0 ? Number(totalTripHours) : 1) * 3600000;
        const newEndMs = newStartMs + newDurMs;
        const REST_BUFFER_MS = 30 * 60000;
        const nowMs = mountNowMs;

        const findConflictingWindow = (d) => {
          const windows = Array.isArray(d.active_trip_windows) ? d.active_trip_windows : [];
          for (const w of windows) {
            if (!w?.planned_start) continue;
            const exStartMs = new Date(w.planned_start).getTime();
            const rawExEndMs = w.planned_end ? new Date(w.planned_end).getTime() : exStartMs + 3600000;
            const isRunningNow = ['In Progress', 'In Transit', 'Loading Started', 'Loading Done'].includes(w.status);
            const effectiveExEndMs = isRunningNow ? Math.max(rawExEndMs, nowMs) : rawExEndMs;
            if (newStartMs < effectiveExEndMs + REST_BUFFER_MS && newEndMs > exStartMs - REST_BUFFER_MS) {
              return w;
            }
          }
          return null;
        };

        const sortedDrivers = [...drivers].sort((a, b) => {
          const score = (d) => {
            const rawSt = String(d.status || '').toUpperCase();
            const isLeave = rawSt === 'LEAVE' || rawSt === 'RESTING' || rawSt === 'INACTIVE' || d.is_on_leave_today;
            const isSuspended = rawSt === 'SUSPENDED' || d.status === 'Chờ khám';
            const conflictWin = findConflictingWindow(d);
            const dailyH = Number(d.daily_hours ?? d.shift_hours_today ?? d.hours_driven ?? 0);
            const weeklyH = Number(d.weekly_hours ?? 0);
            const isLimit = d.hour_limit_status === 'LIMIT_REACHED' || dailyH >= 10 || weeklyH >= 48;
            if (isLeave || isSuspended || conflictWin || isLimit) return 3;
            if (rawSt === 'ON_TRIP' || rawSt === 'ON_DUTY' || rawSt === 'ON TRIP') return 1;
            if (d.hour_limit_status === 'WARNING' || dailyH >= 6.5 || weeklyH >= 38.5) return 2;
            return 0;
          };
          return score(a) - score(b);
        });

        const buildDriverOptions = (isSecond) =>
          sortedDrivers.map((d) => {
            const dailyHours = Number(d.daily_hours ?? d.shift_hours_today ?? d.hours_driven ?? 0);
            const weeklyHours = Number(d.weekly_hours ?? 0);
            const limitStatus =
              d.hour_limit_status ||
              (dailyHours >= 10 || weeklyHours >= 48
                ? 'LIMIT_REACHED'
                : dailyHours >= 6.5 || weeklyHours >= 38.5
                ? 'WARNING'
                : 'OK');
            const rawSt = String(d.status || '').toUpperCase();
            const isOnTrip = rawSt === 'ON_TRIP' || rawSt === 'ON_DUTY' || rawSt === 'ON TRIP';
            const isLeave = rawSt === 'LEAVE' || rawSt === 'RESTING' || rawSt === 'INACTIVE' || d.is_on_leave_today;
            const isSuspended = rawSt === 'SUSPENDED' || d.status === 'Chờ khám';
            const conflictWin = findConflictingWindow(d);
            const isLimitReached = limitStatus === 'LIMIT_REACHED';
            const isBlocked =
              isLeave ||
              isSuspended ||
              Boolean(conflictWin) ||
              (isSecond && d.name === selectedDriver1) ||
              isLimitReached;

            const statusLabel = isLeave
              ? 'Nghỉ phép'
              : conflictWin
              ? `Trùng giờ (${conflictWin.trip_code})`
              : isOnTrip
              ? `Đang chạy (${d.current_trip || 'chuyến'}) · Trống giờ này`
              : isSuspended
              ? d.status || 'Không khả dụng'
              : 'Sẵn sàng';

            const shortLabel = `${d.name} (${dailyHours}/10h · ${weeklyHours}/48h)`;

            return (
              <Option key={d.id} value={d.name} label={shortLabel} disabled={isBlocked}>
                <div className="py-0.5 leading-tight">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`font-semibold text-xs ${isBlocked ? 'text-gray-400' : 'text-gray-900'}`}>
                      {d.name}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                        isLimitReached || conflictWin
                          ? 'bg-red-50 text-red-600'
                          : isOnTrip
                          ? 'bg-emerald-50 text-emerald-700'
                          : isLeave
                          ? 'bg-gray-100 text-gray-500'
                          : limitStatus === 'WARNING'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {isLimitReached ? '🚫 Chạm trần' : statusLabel}
                    </span>
                  </div>
                  <div className="text-[11px] text-gray-500 font-mono mt-0.5 flex items-center justify-between gap-2">
                    <span>Ngày: {dailyHours}/10h · Tuần: {weeklyHours}/48h</span>
                    {limitStatus === 'WARNING' && !isBlocked && (
                      <span className="text-amber-600 font-sans font-semibold">⚠️ Sắp chạm trần</span>
                    )}
                  </div>
                </div>
              </Option>
            );
          });

        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-700 block">
                Tài xế 1 *
              </label>
              <Select
                className="w-full text-xs"
                value={selectedDriver1}
                onChange={setSelectedDriver1}
                placeholder="Chọn tài xế 1"
                optionLabelProp="label"
                popupMatchSelectWidth={false}
                styles={{ popup: { root: { minWidth: 320 } } }}
              >
                {buildDriverOptions(false)}
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-700 block">
                Tài xế 2 {driverCount === 2 ? '*' : '(chỉ khi chọn 2 tài xế)'}
              </label>
              <Select
                className="w-full text-xs"
                value={selectedDriver2}
                onChange={setSelectedDriver2}
                placeholder={driverCount === 2 ? 'Chọn tài xế 2' : 'Không áp dụng'}
                disabled={driverCount === 1}
                optionLabelProp="label"
                popupMatchSelectWidth={false}
                styles={{ popup: { root: { minWidth: 320 } } }}
              >
                {buildDriverOptions(true)}
              </Select>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

