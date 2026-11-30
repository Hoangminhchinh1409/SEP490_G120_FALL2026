"use client";
import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { Tag, Tooltip } from 'antd';

const Chart = dynamic(() => import('react-apexcharts'), { ssr: false });

// Màu trạng thái dùng chung cho đồng hồ + tag (một nguồn ngưỡng duy nhất)
const STATUS_STYLES = {
  good: { hex: '#10B981', tag: 'green' },
  warn: { hex: '#F59E0B', tag: 'gold' },
  bad: { hex: '#EF4444', tag: 'red' }
};

// Ngưỡng đánh giá 3 chỉ số đội xe. Mỗi hàm trả về { level, label }.
export const FLEET_THRESHOLDS = {
  truckUse: (v) => {
    if (v > 85) return { level: 'bad', label: 'Quá tải' };
    if (v >= 40) return { level: 'good', label: 'Tối ưu' };
    return { level: 'warn', label: 'Dư xe' };
  },
  vehicleFill: (v) => {
    if (v >= 60) return { level: 'good', label: 'Hiệu quả cao' };
    return { level: 'warn', label: 'Nên ghép thêm' };
  },
  emptyRunning: (v) => {
    if (v > 25) return { level: 'bad', label: 'Lãng phí cao' };
    if (v > 18) return { level: 'warn', label: 'Cần theo dõi' };
    return { level: 'good', label: 'Tiết kiệm' };
  }
};

// Component hiệu ứng số đếm mượt mà (Animated Counter)
function AnimatedCounter({ value, suffix = '', prefix = '', duration = 750 }) {
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    const end = Number(value) || 0;
    const startTime = performance.now();
    let animationFrame;

    const animate = (currentTime) => {
      const progress = Math.min((currentTime - startTime) / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 4); // easeOutQuart
      setDisplayValue(Math.round(end * ease));
      if (progress < 1) {
        animationFrame = requestAnimationFrame(animate);
      } else {
        setDisplayValue(end);
      }
    };

    animationFrame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animationFrame);
  }, [value, duration]);

  return <span>{prefix}{displayValue.toLocaleString('vi-VN')}{suffix}</span>;
}

/**
 * Dòng so sánh với kỳ trước.
 * - mode 'percent': chênh lệch tương đối (%)
 * - mode 'points' : chênh lệch điểm phần trăm (dùng cho chỉ số đã là %)
 * - higherIsBetter quyết định màu xanh/đỏ.
 */
function DeltaLine({ current, previous, previousLabel, higherIsBetter = true, mode = 'percent' }) {
  const cur = Number(current);
  const prev = Number(previous);

  if (previous == null || !Number.isFinite(prev) || !previousLabel) {
    return <div className="text-[11px] text-on-surface-variant font-medium">Chưa có dữ liệu kỳ trước</div>;
  }
  if (prev === 0 && mode === 'percent') {
    return (
      <div className="text-[11px] text-on-surface-variant font-medium">
        {previousLabel}: chưa phát sinh
      </div>
    );
  }

  const diff = mode === 'points' ? cur - prev : ((cur - prev) / prev) * 100;
  const rounded = Math.round(diff * 10) / 10;

  if (rounded === 0) {
    return (
      <div className="text-[11px] text-on-surface-variant font-semibold">
        = Không đổi so với {previousLabel}
      </div>
    );
  }

  const isUp = rounded > 0;
  const isGood = isUp === higherIsBetter;
  const unit = mode === 'points' ? ' điểm' : '%';
  return (
    <div className={`text-[11px] font-bold flex items-center gap-0.5 ${isGood ? 'text-emerald-600' : 'text-error'}`}>
      <span className="material-symbols-outlined text-[14px]">{isUp ? 'arrow_upward' : 'arrow_downward'}</span>
      <span>
        {Math.abs(rounded).toLocaleString('vi-VN')}{unit} so với {previousLabel}
      </span>
    </div>
  );
}

function KpiCard({ title, icon, hint, value, delta }) {
  return (
    <div className="p-4 bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col justify-between gap-2 hover:border-primary/40 transition-all">
      <div className="flex items-center justify-between text-[11px] font-bold text-on-surface-variant uppercase tracking-wide">
        <span>{title}</span>
        <span className="material-symbols-outlined text-primary text-[18px]">{icon}</span>
      </div>
      <div>
        <div className="text-2xl font-black text-primary tracking-tight">{value}</div>
        <div className="text-[11px] text-on-surface-variant mt-0.5 font-medium">{hint}</div>
      </div>
      <div className="pt-2 border-t border-surface-container">{delta}</div>
    </div>
  );
}

const getGaugeOptions = (label, color, subLabel) => ({
  chart: {
    type: 'radialBar',
    offsetY: -5,
    sparkline: { enabled: true },
    animations: {
      enabled: true,
      easing: 'easeinout',
      speed: 1000,
      dynamicAnimation: { enabled: true, speed: 450 }
    }
  },
  plotOptions: {
    radialBar: {
      startAngle: -90,
      endAngle: 90,
      track: { background: '#E2E8F0', strokeWidth: '97%', margin: 5 },
      dataLabels: {
        name: { show: true, fontSize: '12px', fontWeight: 700, color: '#64748B', offsetY: -35 },
        value: {
          offsetY: -10,
          fontSize: '22px',
          fontWeight: 900,
          color: '#0F172A',
          formatter: (val) => `${val}%`
        }
      }
    }
  },
  fill: { colors: [color] },
  labels: [label],
  tooltip: {
    enabled: true,
    y: { formatter: (val) => `${val}% (${subLabel})` }
  }
});

function FleetGauge({ title, chartLabel, value, status, formula, note, chartKey }) {
  const style = STATUS_STYLES[status.level];
  return (
    <div className="p-5 bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col items-center justify-between text-center">
      <div className="w-full flex items-center justify-between text-xs font-bold text-on-surface-variant uppercase">
        <Tooltip title={formula}>
          <span className="cursor-help">{title}</span>
        </Tooltip>
        <Tag color={style.tag}>{status.label}</Tag>
      </div>

      <div className="my-2 w-full flex justify-center">
        <Chart
          key={chartKey}
          options={getGaugeOptions(chartLabel, style.hex, formula)}
          series={[value]}
          type="radialBar"
          height={180}
          width="100%"
        />
      </div>

      <div className="text-xs text-on-surface-variant font-medium">{note}</div>
    </div>
  );
}

export default function ManagerKpiAndGaugesSection({ dashboardData, period }) {
  const { kpiCards, fleetGauges, previousKpiCards, previousPeriod } = dashboardData;
  const prev = previousKpiCards || null;
  const previousLabel = previousPeriod ? `T${previousPeriod.slice(5, 7)}/${previousPeriod.slice(0, 4)}` : null;

  // Chỉ so sánh khi kỳ trước thực sự có số liệu (giá trị > 0); 0 thường nghĩa là "chưa có dữ liệu".
  const prevValue = (key) => {
    if (!prev) return null;
    const v = Number(prev[key]);
    return Number.isFinite(v) && v > 0 ? v : null;
  };

  const perfectBase = Number(kpiCards.perfectOrderBase || 0);
  const perfectHint = perfectBase > 0
    ? `${kpiCards.perfectOrderCount || 0}/${perfectBase} đơn trong kỳ đạt chuẩn`
    : 'Chưa có đơn trong kỳ';

  return (
    <>
      {/* TẦNG 1: 6 THẺ KPI CỐT LÕI */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-extrabold uppercase tracking-wider text-on-surface-variant flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-primary"></span>
            Chỉ số vận hành &amp; doanh thu
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
          <KpiCard
            title="Doanh thu"
            icon="payments"
            value={kpiCards.revenueFormatted}
            hint="Chưa gồm tiền thu hộ"
            delta={<DeltaLine current={kpiCards.revenueVnd} previous={prevValue('revenueVnd')} previousLabel={previousLabel} />}
          />
          <KpiCard
            title="Doanh thu / km"
            icon="trending_up"
            value={kpiCards.revenuePerKmFormatted}
            hint="Doanh thu nội bộ ÷ tổng km"
            delta={<DeltaLine current={kpiCards.revenuePerKmVnd} previous={prevValue('revenuePerKmVnd')} previousLabel={previousLabel} />}
          />
          <KpiCard
            title="SLA điều phối (TB)"
            icon="timer"
            value={kpiCards.avgSlaDispatchText}
            hint="Sẵn sàng lập kế hoạch → gán xe"
            delta={
              <DeltaLine
                current={kpiCards.avgDispatcherSlaMinutes}
                previous={prevValue('avgDispatcherSlaMinutes')}
                previousLabel={previousLabel}
                higherIsBetter={false}
              />
            }
          />
          <KpiCard
            title="Giao thành công"
            icon="check_circle"
            value={<AnimatedCounter value={kpiCards.successfulDeliveries} suffix=" đơn" />}
            hint="Đơn nội bộ hoàn tất trong kỳ"
            delta={<DeltaLine current={kpiCards.successfulDeliveries} previous={prevValue('successfulDeliveries')} previousLabel={previousLabel} />}
          />
          <KpiCard
            title="Nhận đơn → giao"
            icon="schedule"
            value={kpiCards.orderCycleTime}
            hint="Từ tạo đơn đến đã giao (TB)"
            delta={
              <DeltaLine
                current={kpiCards.avgOrderCycleDays}
                previous={prevValue('avgOrderCycleDays')}
                previousLabel={previousLabel}
                higherIsBetter={false}
              />
            }
          />
          <KpiCard
            title="Đơn hoàn hảo"
            icon="task_alt"
            value={<AnimatedCounter value={kpiCards.perfectOrderRatePercent} suffix="%" />}
            hint={perfectHint}
            delta={
              <DeltaLine
                current={kpiCards.perfectOrderRatePercent}
                previous={prevValue('perfectOrderRatePercent')}
                previousLabel={previousLabel}
                mode="points"
              />
            }
          />
        </div>
      </div>

      {/* TẦNG 2: HIỆU SUẤT KHAI THÁC ĐỘI XE */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-extrabold uppercase tracking-wider text-on-surface-variant flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-secondary"></span>
            Hiệu suất khai thác đội xe
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FleetGauge
            chartKey={`gauge-truck-${period}`}
            title="Sử dụng xe"
            chartLabel="Sử dụng"
            value={fleetGauges.truckUsePercent}
            status={FLEET_THRESHOLDS.truckUse(fleetGauges.truckUsePercent)}
            formula="Giờ chạy ÷ giờ xe sẵn sàng"
            note="Ngưỡng: <40% dư xe · 40–85% tối ưu · >85% quá tải"
          />
          <FleetGauge
            chartKey={`gauge-fill-${period}`}
            title="Độ đầy xe"
            chartLabel="Độ đầy"
            value={fleetGauges.vehicleFillPercent}
            status={FLEET_THRESHOLDS.vehicleFill(fleetGauges.vehicleFillPercent)}
            formula="Khối lượng thực chở ÷ tải trọng cho phép"
            note="Ngưỡng: ≥60% hiệu quả · <60% nên ghép thêm hàng"
          />
          <FleetGauge
            chartKey={`gauge-empty-${period}`}
            title="Km chạy rỗng"
            chartLabel="Chạy rỗng"
            value={fleetGauges.emptyRunningPercent}
            status={FLEET_THRESHOLDS.emptyRunning(fleetGauges.emptyRunningPercent)}
            formula="Km không chở hàng ÷ tổng km"
            note="Ngưỡng: ≤18% tốt · 18–25% theo dõi · >25% lãng phí (càng thấp càng tốt)"
          />
        </div>
      </div>
    </>
  );
}
