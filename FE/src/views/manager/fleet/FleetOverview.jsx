import React, { useMemo } from 'react';
import { AlertTile, StatusBar, OverviewSkeleton } from './FleetUi';
import { summarizeTrucks, summarizeDrivers, buildAttentionItems } from './fleetOverviewData';
import { TONE_DOT, WARN_DAYS } from './fleetUtils';

const SOON_HINT = `Sắp hết hạn trong ${WARN_DAYS} ngày hoặc chưa nhập ngày`;

function SectionCard({ icon, iconTone, title, count, unit, children, onViewAll, viewAllLabel }) {
  return (
    <section className="flex flex-col rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <header className="flex items-center justify-between gap-4 px-6 pt-5 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3.5 min-w-0">
          <span className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${iconTone}`}>
            <span className="material-symbols-outlined text-[22px]">{icon}</span>
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-slate-900 leading-6">{title}</h2>
            <p className="text-[13px] text-slate-500 leading-5">
              <span className="font-semibold text-slate-800 tabular-nums">{count}</span> {unit}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onViewAll}
          className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 -mr-2 rounded-lg text-[13px] font-semibold leading-5 text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
        >
          {viewAllLabel}
          <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
        </button>
      </header>
      <div className="flex-1 flex flex-col gap-6 px-6 py-5">{children}</div>
    </section>
  );
}

function SubHeading({ children }) {
  return <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 leading-4 mb-3">{children}</h3>;
}

export default function FleetOverview({ trucks, drivers, loading, onOpenList, onOpenItem }) {
  const truckSum = useMemo(() => summarizeTrucks(trucks), [trucks]);
  const driverSum = useMemo(() => summarizeDrivers(drivers), [drivers]);
  const attention = useMemo(() => buildAttentionItems(trucks, drivers, 5), [trucks, drivers]);

  if (loading) return <OverviewSkeleton />;

  const openAllAttention = () => {
    if (attention.overflowTarget) onOpenList(attention.overflowTarget.kind, attention.overflowTarget.filter);
  };
  const isEmptyFleet = truckSum.total === 0 && driverSum.total === 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard
          icon="local_shipping"
          iconTone="bg-blue-50 text-blue-600"
          title="Xe tải"
          count={truckSum.total}
          unit="xe trong đội"
          viewAllLabel="Xem tất cả"
          onViewAll={() => onOpenList('TRUCKS', 'ALL')}
        >
          <div>
            <SubHeading>Trạng thái</SubHeading>
            <StatusBar
              total={truckSum.total}
              onSelect={(key) => onOpenList('TRUCKS', key)}
              segments={[
                { key: 'AVAILABLE', label: 'Sẵn sàng', value: truckSum.byStatus.AVAILABLE, tone: 'emerald' },
                { key: 'ON_TRIP', label: 'Đang chạy', value: truckSum.byStatus.ON_TRIP, tone: 'blue' },
                { key: 'MAINTENANCE', label: 'Bảo dưỡng', value: truckSum.byStatus.MAINTENANCE, tone: 'amber' },
                { key: 'INACTIVE', label: 'Ngưng hoạt động', value: truckSum.byStatus.INACTIVE, tone: 'slate' }
              ]}
            />
          </div>
          <div className="mt-auto">
            <SubHeading>Cần theo dõi</SubHeading>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <AlertTile
                icon="gpp_maybe"
                label="Giấy tờ cần xử lý"
                value={truckSum.docAlert}
                hint={truckSum.docExpired ? `${truckSum.docExpired} xe đã quá hạn` : SOON_HINT}
                tone={truckSum.docExpired ? 'red' : 'amber'}
                onClick={() => onOpenList('TRUCKS', 'DOC_ALERT')}
              />
              <AlertTile
                icon="build"
                label="Đến kỳ bảo dưỡng"
                value={truckSum.maintDue}
                hint={truckSum.maintOverdue ? `${truckSum.maintOverdue} xe đã quá kỳ` : 'Tính theo số km đã chạy'}
                tone={truckSum.maintOverdue ? 'red' : 'amber'}
                onClick={() => onOpenList('TRUCKS', 'MAINT_DUE')}
              />
            </div>
          </div>
        </SectionCard>

        <SectionCard
          icon="badge"
          iconTone="bg-violet-50 text-violet-600"
          title="Tài xế"
          count={driverSum.total}
          unit="hồ sơ tài xế"
          viewAllLabel="Xem tất cả"
          onViewAll={() => onOpenList('DRIVERS', 'ALL')}
        >
          <div>
            <SubHeading>Trạng thái</SubHeading>
            <StatusBar
              total={driverSum.total}
              onSelect={(key) => onOpenList('DRIVERS', key)}
              segments={[
                { key: 'ACTIVE', label: 'Hoạt động', value: driverSum.byStatus.ACTIVE, tone: 'emerald' },
                { key: 'ON_TRIP', label: 'Đang chạy', value: driverSum.byStatus.ON_TRIP, tone: 'blue' },
                { key: 'RESTING', label: 'Đang nghỉ', value: driverSum.byStatus.RESTING, tone: 'violet' },
                { key: 'INACTIVE', label: 'Tạm dừng', value: driverSum.byStatus.INACTIVE, tone: 'slate' }
              ]}
            />
          </div>
          <div className="mt-auto">
            <SubHeading>Cần theo dõi</SubHeading>
            <div className="grid grid-cols-1 gap-3">
              <AlertTile
                icon="id_card"
                label="GPLX cần xử lý"
                value={driverSum.licenseAlert}
                hint={driverSum.licenseExpired ? `${driverSum.licenseExpired} bằng đã quá hạn` : SOON_HINT}
                tone={driverSum.licenseExpired ? 'red' : 'amber'}
                onClick={() => onOpenList('DRIVERS', 'LICENSE_ALERT')}
              />
            </div>
          </div>
        </SectionCard>
      </div>

      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <header className="flex items-center justify-between gap-4 px-6 pt-5 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3.5">
            <span className="w-11 h-11 rounded-xl bg-red-50 text-red-500 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]">notification_important</span>
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900 leading-6">Cần xử lý ngay</h2>
              <p className="text-[13px] text-slate-500 leading-5">
                {attention.total > 0 ? (
                  <><span className="font-semibold text-slate-800 tabular-nums">{attention.total}</span> việc, xếp theo mức độ gấp</>
                ) : (
                  'Giấy tờ quá hạn, sắp hết hạn và xe đến kỳ bảo dưỡng'
                )}
              </p>
            </div>
          </div>
          {attention.overflowTarget && (
            <button
              type="button"
              onClick={openAllAttention}
              className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 -mr-2 rounded-lg text-[13px] font-semibold leading-5 text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
            >
              Xem tất cả
              <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
            </button>
          )}
        </header>

        {attention.total === 0 ? (
          <div className="flex items-center gap-4 px-6 py-7">
            <span className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]">task_alt</span>
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-800 leading-6">
                {isEmptyFleet ? 'Chưa có xe hoặc tài xế nào' : 'Không có việc cần xử lý'}
              </p>
              <p className="text-[13px] text-slate-500 leading-5">
                {isEmptyFleet ? 'Thêm xe và tài xế để bắt đầu theo dõi giấy tờ, bảo dưỡng.' : 'Giấy tờ và lịch bảo dưỡng đều ổn.'}
              </p>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {attention.items.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => onOpenItem(item)}
                  className="group w-full flex items-center gap-4 px-6 py-3.5 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
                >
                  <span className="relative w-10 h-10 rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200/70 text-slate-500 flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">{item.kind === 'TRUCK' ? 'local_shipping' : 'badge'}</span>
                    <span className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white ${TONE_DOT[item.tone]}`} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold text-slate-900 leading-6 truncate ${item.kind === 'TRUCK' ? 'font-mono tracking-wide' : ''}`}>
                      {item.title}
                    </span>
                    <span className={`block text-[13px] leading-5 truncate ${item.tone === 'red' ? 'text-red-600' : item.tone === 'orange' ? 'text-orange-600' : 'text-amber-700'}`}>
                      {item.message}
                    </span>
                  </span>
                  <span className="shrink-0 inline-flex items-center gap-0.5 text-[13px] font-semibold leading-5 text-slate-400 group-hover:text-blue-600 transition-colors">
                    {item.action === 'MAINTENANCE' ? 'Bảo dưỡng' : 'Mở hồ sơ'}
                    <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
