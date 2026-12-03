"use client";
import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const Chart = dynamic(() => import('react-apexcharts'), { ssr: false });

// Donut dùng cùng điều kiện "sự cố lớn" với tab Sự cố của Quản lý (BE: utils/incidentTypeHelper.js).
// Mã nhóm (DAMAGED_LOST_CARGO / TRAFFIC_ACCIDENT / CARGO_HELD) trùng với bộ lọc "Loại sự cố" của tab,
// và truyền kèm kỳ báo cáo để danh sách mở ra khớp đúng con số trên biểu đồ.
const buildIncidentListUrl = (period, incidentType) => {
  const params = new URLSearchParams({ status: 'ALL' });
  if (period) params.set('period', period);
  if (incidentType) params.set('type', incidentType);
  return `/manager/incidents?${params.toString()}`;
};

export default function ManagerAnalyticsChartsSection({
  dashboardData,
  period,
  displayPeriod
}) {
  const router = useRouter();

  // Tầng 3: Biểu đồ Sự cố theo loại (Donut Chart)
  const incidentsDonutOptions = useMemo(() => {
    const list = dashboardData.incidentsByTypeChart;
    return {
      chart: {
        type: 'donut',
        fontFamily: 'inherit',
        animations: {
          enabled: true,
          easing: 'easeinout',
          speed: 950,
          animateGradually: {
            enabled: true,
            delay: 150
          },
          dynamicAnimation: {
            enabled: true,
            speed: 400
          }
        },
        events: {
          dataPointSelection: (_event, _ctx, config) => {
            const item = list[config?.dataPointIndex];
            router.push(buildIncidentListUrl(period, item?.type));
          }
        }
      },
      labels: list.map((item) => item.label),
      colors: list.map((item) => item.color),
      legend: {
        position: 'bottom',
        fontSize: '11px',
        fontWeight: 600
      },
      plotOptions: {
        pie: {
          donut: {
            size: '68%',
            labels: {
              show: true,
              total: {
                show: true,
                label: 'Sự cố lớn',
                fontSize: '12px',
                fontWeight: 600,
                color: '#64748B',
                formatter: () => `${list.reduce((sum, item) => sum + item.count, 0)}`
              }
            }
          }
        }
      },
      tooltip: {
        y: {
          formatter: (val) => `${val} vụ (bấm để mở danh sách)`
        }
      }
    };
  }, [dashboardData.incidentsByTypeChart, router, period]);

  const incidentsDonutSeries = useMemo(() => {
    return dashboardData.incidentsByTypeChart.map((item) => item.count);
  }, [dashboardData.incidentsByTypeChart]);

  // Tầng 3: Xu hướng Doanh thu & Đơn hàng (Composed Area & Column Chart)
  const trendOptions = useMemo(() => {
    const list = dashboardData.revenueTrendChart;
    return {
      chart: {
        type: 'line',
        toolbar: { show: false },
        fontFamily: 'inherit',
        animations: {
          enabled: true,
          easing: 'easeinout',
          speed: 1000,
          animateGradually: {
            enabled: true,
            delay: 150
          },
          dynamicAnimation: {
            enabled: true,
            speed: 400
          }
        }
      },
      stroke: {
        width: [0, 3],
        curve: 'smooth'
      },
      plotOptions: {
        bar: {
          columnWidth: '35%',
          borderRadius: 4
        }
      },
      colors: ['#2563EB', '#10B981'],
      xaxis: {
        categories: list.map((item) => item.date),
        // Dữ liệu theo ngày (tới 31 mốc): giảm số nhãn để trục X không bị chồng chữ
        tickAmount: Math.min(list.length, 10),
        labels: { rotate: 0, hideOverlappingLabels: true, style: { fontSize: '11px', fontWeight: 600 } }
      },
      yaxis: [
        {
          title: { text: 'Doanh thu', style: { color: '#2563EB', fontSize: '11px' } },
          labels: {
            formatter: (val) => `${(val / 1000000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`,
            style: { fontSize: '10px' }
          }
        },
        {
          opposite: true,
          title: { text: 'Số đơn hoàn thành', style: { color: '#10B981', fontSize: '11px' } },
          labels: {
            formatter: (val) => `${val}`,
            style: { fontSize: '10px' }
          }
        }
      ],
      legend: {
        position: 'top',
        horizontalAlign: 'right',
        fontSize: '11px',
        fontWeight: 600
      }
    };
  }, [dashboardData.revenueTrendChart]);

  const trendSeries = useMemo(() => {
    const list = dashboardData.revenueTrendChart;
    return [
      {
        name: 'Doanh thu (VNĐ)',
        type: 'column',
        data: list.map((item) => item.revenue)
      },
      {
        name: 'Đơn giao thành công',
        type: 'line',
        data: list.map((item) => item.orders)
      }
    ];
  }, [dashboardData.revenueTrendChart]);

  return (
    <>
      {/* TẦNG 3: GIÁM SÁT RỦI RO & XU HƯỚNG (DONUT & COMPOSED CHART) */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-extrabold uppercase tracking-wider text-on-surface-variant flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-error"></span>
            Giám sát Rủi ro Sự cố &amp; Nhịp điệu Vận hành
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Donut Chart: Sự cố lớn theo loại (1 cột) — khớp tab Sự cố của Quản lý */}
          <div className="p-5 bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-1">
              <h4 className="text-sm font-extrabold text-primary">
                Sự cố lớn theo loại
              </h4>
              <Link
                href={buildIncidentListUrl(period)}
                className="text-xs text-secondary font-bold hover:underline flex items-center gap-0.5"
              >
                <span>Chi tiết</span>
                <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
              </Link>
            </div>
            <p className="text-[11px] text-on-surface-variant mb-2">
              Sự cố cần Quản lý duyệt bồi thường, phát sinh trong {displayPeriod}. Bấm lát cắt để mở danh sách tương ứng.
            </p>

            {dashboardData.incidentsByTypeChart && dashboardData.incidentsByTypeChart.some((i) => i.count > 0) ? (
              <div className="w-full flex justify-center my-1">
                <Chart
                  key={`incidents-${period}`}
                  options={incidentsDonutOptions}
                  series={incidentsDonutSeries}
                  type="donut"
                  height={240}
                  width="100%"
                />
              </div>
            ) : (
              <div className="py-14 text-center text-on-surface-variant text-xs italic bg-surface-container-low/40 rounded-xl my-2">
                <span className="material-symbols-outlined text-[32px] text-emerald-500 mb-1 block">verified_user</span>
                Không có sự cố lớn nào trong {displayPeriod}
              </div>
            )}

            <div className="text-[11px] text-center text-on-surface-variant font-medium pt-2 border-t border-surface-container">
              Dữ liệu báo cáo hiện trường &amp; biên bản giám định
            </div>
          </div>

          {/* Composed Chart: Xu hướng Doanh thu & Đơn hàng trong kỳ (2 cột) */}
          <div className="lg:col-span-2 p-5 bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-1">
              <div>
                <h4 className="text-sm font-extrabold text-primary">
                  Xu hướng Doanh thu &amp; Đơn hàng Hoàn thành
                </h4>
                <p className="text-[11px] text-on-surface-variant mt-0.5">
                  Doanh thu và số đơn giao thành công theo ngày tạo đơn trong {displayPeriod} (giờ Việt Nam).
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-xs font-bold">
                <span className="material-symbols-outlined text-[14px]">insights</span>
                Doanh thu &amp; Sản lượng
              </span>
            </div>

            <div className="w-full">
              <Chart key={`trend-${period}`} options={trendOptions} series={trendSeries} type="line" height={240} width="100%" />
            </div>

            <div className="flex items-center justify-between text-[11px] text-on-surface-variant pt-2 border-t border-surface-container">
              <span>Cột xanh: Doanh thu thực tế (VNĐ)</span>
              <span>Đường xanh lá: Số lượng đơn giao hoàn tất</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
