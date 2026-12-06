import React, { useState } from 'react';
import { Row, Col, Card, Table, Tag, Space, Button, Tooltip, Input, Select, Progress, message } from 'antd';
import { 
  Route, 
  Search, 
  Eye, 
  Printer, 
  Box, 
  PlayCircle, 
  CheckCircle2, 
  AlertTriangle, 
  Clock, 
  MapPin, 
  ArrowRight, 
  User, 
  Truck,
  XCircle,
  Ban,
  Warehouse
} from 'lucide-react';
import { orderApi } from '../../../api/orderApi';

const { Option } = Select;

const RESOLVED_INCIDENT_STATUSES = ['RESOLVED', 'CLOSED', 'APPROVED', 'REJECTED', 'PAID'];

export default function TripMonitoringTab({
  trips,
  incidents,
  pendingIncidentsCount,
  searchText,
  setSearchText,
  filterStatus,
  setFilterStatus,
  setActiveMainTab,
  setActiveIncidentModal,
  setSelectedTripDetails,
  setSelectedTripWaybill,
  setSelectedTrip3D,
  setSelectedTripReplay,
  handleCompleteTrip,
  handleCancelTrip,
  leaveReassignments = [],
  onOpenReassignModal,
  isReadOnly = false
}) {
  const firstUnresolvedIncident = incidents.find(
    (i) => !RESOLVED_INCIDENT_STATUSES.includes(String(i.status || '').toUpperCase())
  );

  const filteredTrips = trips.filter(item => {
    const matchSearch = searchText === '' ||
      item.id?.toLowerCase().includes(searchText.toLowerCase()) ||
      item.plate?.toLowerCase().includes(searchText.toLowerCase()) ||
      item.driver_name?.toLowerCase().includes(searchText.toLowerCase()) ||
      item.customer?.toLowerCase().includes(searchText.toLowerCase());
    const matchStatus = filterStatus === 'ALL' ||
      (filterStatus === 'LATE_RISK' ? item.is_late_risk : filterStatus === 'INCIDENT' ? item.has_incident : item.status === filterStatus);
    return matchSearch && matchStatus;
  });

  const tripColumns = [
    {
      title: 'Mã chuyến & Đội xe',
      key: 'trip_truck',
      width: '24%',
      render: (_, r) => (
        <div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className="font-bold text-[#7367f0] text-xs font-mono cursor-pointer hover:underline"
              onClick={() => setSelectedTripDetails(r)}
            >
              {r.id}
            </span>
            {r.needs_driver_reassign && (
              <Tag color="orange" className="text-[10px] m-0 px-1.5 py-0 flex items-center gap-1 font-bold">
                <User size={10} /> Cần đổi tài xế
              </Tag>
            )}
            {r.has_incident && (
              <Tag color="error" className="text-[10px] m-0 px-1.5 py-0 flex items-center gap-1 font-bold animate-pulse">
                <AlertTriangle size={10} /> Sự cố hiện trường
              </Tag>
            )}
            {r.has_refusal_exception && (
              <Tag color="volcano" className="text-[10px] m-0 px-1.5 py-0 flex items-center gap-1 font-bold animate-pulse">
                <Ban size={10} /> Khách từ chối nhận
              </Tag>
            )}
            {(Array.isArray(r.orders_data) && r.orders_data.some((o) => String(o?.status || '').toUpperCase() === 'CUSTOMS_HOLD')) && (
              <Tag color="gold" className="text-[10px] m-0 px-1.5 py-0 flex items-center gap-1 font-bold animate-pulse">
                <Clock size={10} /> Tắc thông quan
              </Tag>
            )}
            {r.is_late_risk && !r.has_incident && (
              <Tag color="warning" className="text-[10px] m-0 px-1.5 py-0 flex items-center gap-1">
                <AlertTriangle size={10} /> Trễ hẹn
              </Tag>
            )}
            {r.gps_signal_lost && r.status !== 'COMPLETED' && r.status !== 'CANCELLED' && (
              <Tooltip
                title={`Đang giữ vị trí cuối cùng lúc ${
                  r.last_gps_at
                    ? new Date(r.last_gps_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
                    : '--:--'
                } (xe có thể đang đi qua hầm hoặc vùng mất sóng)`}
              >
                <Tag color="default" className="text-[10px] m-0 px-1.5 py-0 flex items-center gap-1 border-amber-400 bg-amber-50 text-amber-800 font-semibold">
                  <Clock size={10} /> Tạm mất sóng GPS
                  {r.last_gps_at
                    ? ` (${new Date(r.last_gps_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })})`
                    : ''}
                </Tag>
              </Tooltip>
            )}
            <Tag
              color={
                r.status === 'COMPLETED'
                  ? 'green'
                  : r.status === 'CANCELLED'
                    ? 'red'
                    : r.driver_status_code === 'WAITING_ACCEPT' ||
                        String(r.raw_status || r.status || '').toUpperCase() === 'ASSIGNED'
                      ? 'gold'
                      : 'blue'
              }
              className="text-[10px] m-0 px-1.5 py-0"
            >
              {r.status === 'COMPLETED'
                ? 'Hoàn thành'
                : r.status === 'CANCELLED'
                  ? 'Đã hủy chuyến'
                  : r.driver_status_code === 'WAITING_ACCEPT' ||
                      String(r.raw_status || r.status || '').toUpperCase() === 'ASSIGNED'
                    ? 'Đợi tài xế xác nhận'
                    : 'Đang vận chuyển'}
            </Tag>
            {r.waybill_version > 1 && (
              <Tag color="purple" className="text-[10px] m-0 px-1 py-0 font-mono">
                V{r.waybill_version}
              </Tag>
            )}
          </div>
          <div className="text-xs font-semibold text-gray-800 mt-1 flex items-center gap-1.5">
            <span className="font-mono bg-gray-100 px-1.5 py-0.5 rounded border text-[11px]">{r.plate}</span>
            <span className="text-gray-500 text-[11px]">({r.truck_model})</span>
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5 flex items-center gap-1">
            <User size={11} className={r.needs_driver_reassign ? "text-orange-500" : "text-gray-400"} />
            <span className={r.needs_driver_reassign ? "text-orange-600 font-bold" : ""}>
              {r.driver_name}{r.driver_phone ? ` - ${r.driver_phone}` : ""}
            </span>
          </div>
        </div>
      )
    },
    {
      title: 'Lộ trình & Khách hàng',
      key: 'route_customer',
      width: '26%',
      render: (_, r) => (
        <div className="text-xs">
          <div className="font-semibold text-gray-800">{r.customer}</div>
          <div className="text-gray-600 mt-1 flex items-center gap-1">
            <MapPin size={12} className="text-blue-500 shrink-0 mt-0.5" />
            <span className="truncate">{r.pickup}</span>
          </div>
          <div className="text-gray-600 mt-0.5 flex items-center gap-1">
            <ArrowRight size={12} className="text-emerald-500 shrink-0 mt-0.5" />
            <span className="truncate">{r.dropoff}</span>
          </div>
          <div className="text-[11px] text-indigo-600 font-mono mt-0.5">
            Đơn trên chuyến: {r.orders?.join(', ')}
          </div>
        </div>
      )
    },
    {
      title: 'Tiến độ & Thời gian',
      key: 'timeline',
      width: '24%',
      render: (_, r) => (
        <div className="text-xs space-y-1.5">
          <div className="flex justify-between items-center text-[11px]">
            <span className="text-gray-500 font-medium">Kế hoạch: {r.planned_start} - {r.planned_finish}</span>
            <span className="font-bold text-[#7367f0] text-xs font-mono">{r.progress}%</span>
          </div>
          <Progress 
            percent={r.progress} 
            size="small" 
            strokeColor={r.status === 'COMPLETED' ? '#10b981' : '#7367f0'}
            status={r.has_incident ? 'exception' : r.is_late_risk ? 'exception' : r.status === 'COMPLETED' ? 'success' : 'active'} 
          />
          {/* Trạng thái tài xế theo chuỗi sự kiện vận hành */}
          <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
            <span className="text-[10px] text-gray-500 font-semibold uppercase flex items-center gap-1 shrink-0">
              <Truck size={12} className="text-[#7367f0]" />
              Tài xế:
            </span>
            <Tag 
              color={r.driver_status_color || (r.status === 'COMPLETED' ? 'green' : 'blue')} 
              className="m-0 text-[11px] font-semibold px-2 py-0.5 rounded-md flex items-center gap-1 border-none shadow-2xs"
            >
              <span>{r.driver_status_label || (r.status === 'COMPLETED' ? 'Chuyến xe hoàn tất' : 'Đang vận hành')}</span>
              {r.driver_current_step && r.driver_current_step !== '0/4' && (
                <span className="font-mono text-[10px] opacity-80 font-normal">({r.driver_current_step})</span>
              )}
            </Tag>
          </div>
          {r.has_incident ? (
            <div className="text-[11px] text-red-600 font-bold flex items-center gap-1 pt-0.5">
              <AlertTriangle size={11} className="shrink-0" /> {r.late_reason || 'Đang phát sinh sự cố hiện trường'}
            </div>
          ) : r.is_late_risk && (
            <div className="text-[11px] text-amber-600 font-medium pt-0.5">
              Cảnh báo: {r.late_reason}
            </div>
          )}
        </div>
      )
    },
    {
      title: 'Hồ sơ & Công cụ Điều phối',
      key: 'actions',
      width: '26%',
      render: (_, record) => {
        const tripIncident = incidents.find(
          (i) =>
            i.trip_code === record.id &&
            !RESOLVED_INCIDENT_STATUSES.includes(String(i.status || '').toUpperCase())
        );
        return (
          <Space size="small" wrap>
            {!isReadOnly && record.needs_driver_reassign && onOpenReassignModal ? (
              <Tooltip title="Điều phối tài xế thay thế cho chuyến này">
                <Button
                  size="small"
                  type="primary"
                  icon={<User size={13} />}
                  className="bg-orange-500 hover:bg-orange-600 border-orange-500 font-bold text-xs"
                  onClick={() => onOpenReassignModal({
                    trip_id: record.raw_id || record.id,
                    trip_code: record.trip_code || record.id,
                    plate_number: record.plate,
                    route_summary: `${record.pickup} -> ${record.dropoff}`,
                    planned_start: record.planned_start_iso,
                    leaving_driver_name: record.previous_driver_name,
                    leave_reason: record.leave_reason,
                  })}
                >
                  Đổi tài xế
                </Button>
              </Tooltip>
            ) : null}
            {record.has_incident && tripIncident ? (
              isReadOnly ? (
                <Tooltip title="Xem chi tiết sự cố hiện trường">
                  <Button
                    size="small"
                    icon={<Eye size={13} className="text-red-500" />}
                    className="font-semibold text-xs text-red-600 border-red-200"
                    onClick={() => setActiveIncidentModal(tripIncident)}
                  >
                    Xem sự cố
                  </Button>
                </Tooltip>
              ) : (
                <Tooltip title="Mở cửa sổ xử lý sự cố hiện trường ngay lập tức">
                  <Button
                    size="small"
                    danger
                    type="primary"
                    icon={<AlertTriangle size={13} />}
                    className="font-bold text-xs"
                    onClick={() => setActiveIncidentModal(tripIncident)}
                  >
                    Xử lý Sự cố
                  </Button>
                </Tooltip>
              )
            ) : null}
            <Tooltip title="Chi tiết chuyến & Điểm dừng">
              <Button
                size="small"
                icon={<Eye size={13} className="text-[#7367f0]" />}
                onClick={() => setSelectedTripDetails(record)}
              >
                Chi tiết
              </Button>
            </Tooltip>
            <Tooltip title="Lệnh điều xe & Vận đơn">
              <Button
                size="small"
                icon={<Printer size={13} className="text-emerald-600" />}
                onClick={() => setSelectedTripWaybill(record)}
              >
                Vận đơn
              </Button>
            </Tooltip>
            <Tooltip title="Sơ đồ xếp thùng 3D">
              <Button
                size="small"
                icon={<Box size={13} className="text-indigo-600" />}
                onClick={() => setSelectedTrip3D(record)}
              />
            </Tooltip>
            <Tooltip title="Xem lại hành trình GPS">
              <Button
                size="small"
                icon={<PlayCircle size={13} className="text-amber-600" />}
                onClick={() => setSelectedTripReplay(record)}
              />
            </Tooltip>
            {!isReadOnly && record.status === 'IN_TRANSIT' && record.progress <= 50 && (
              <Tooltip title="Hủy chuyến">
                <Button
                  size="small"
                  danger
                  icon={<XCircle size={13} />}
                  onClick={() => handleCancelTrip(record)}
                />
              </Tooltip>
            )}
          </Space>
        );
      }
    }
  ];

  const [redirectingOrderId, setRedirectingOrderId] = useState(null);
  const [selectedWarehouseByOrder, setSelectedWarehouseByOrder] = useState({});
  const [processingHoldOrderId, setProcessingHoldOrderId] = useState(null);

  const customsHoldOrdersOnTrips = [];
  const seenHoldOrderCodes = new Set();
  trips.forEach((t) => {
    const candidateOrders = [
      ...(Array.isArray(t.orders_data) ? t.orders_data : []),
      ...(Array.isArray(t.stops) ? t.stops.map((s) => s?.order).filter(Boolean) : [])
    ];
    candidateOrders.forEach((ord) => {
      const code = ord?.order_code || ord?.order_id || ord?.id;
      if (
        String(ord?.status || '').trim().toUpperCase() === 'CUSTOMS_HOLD' &&
        code &&
        !seenHoldOrderCodes.has(String(code))
      ) {
        seenHoldOrderCodes.add(String(code));
        customsHoldOrdersOnTrips.push({
          id: ord.order_id || ord.id || code,
          order_code: ord.order_code || code,
          customer: ord.customer || t.customer || 'Khách hàng',
          trip_id: t.id,
          plate: t.plate,
          driver_name: t.driver_name
        });
      }
    });
  });

  const handleQuickCustomsCleared = async (co) => {
    const targetOrderId = co.id || co.order_code;
    try {
      setProcessingHoldOrderId(targetOrderId);
      const res = await orderApi.resumeOrderFromHold(targetOrderId, {
        mode: 'CUSTOMS_CLEARED',
        note: 'Điều phối viên xác nhận hàng đã hoàn tất thông quan — mở khóa cho tài xế bốc hàng.'
      });
      message.success(res?.message || `Đã xác nhận thông quan hoàn tất cho đơn ${co.order_code} và mở khóa tài xế!`);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexlog_orders_updated'));
      }
    } catch (err) {
      message.error(err.message || 'Không thể mở lại đơn từ trạng thái Tắc thông quan');
    } finally {
      setProcessingHoldOrderId(null);
    }
  };

  const handleQuickReleaseDriverFromHold = async (co) => {
    const targetOrderId = co.id || co.order_code;
    try {
      setProcessingHoldOrderId(targetOrderId);
      const res = await orderApi.putOrderOnCustomsHold(targetOrderId, {
        reason: 'Hàng chưa thông quan kịp — lưu kho tạm và rút xe/tài xế về bãi giải phóng phương tiện.',
        stored_in_warehouse: true,
        return_driver: true,
        warehouse_name: 'Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)'
      });
      message.success(res?.message || `Đã chuyển đơn ${co.order_code} sang Lưu kho tạm và rút xe về bãi!`);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexlog_orders_updated'));
      }
    } catch (err) {
      message.error(err.message || 'Không thể rút xe về bãi');
    } finally {
      setProcessingHoldOrderId(null);
    }
  };

  const refusedOrdersOnTrips = [];
  trips.forEach((t) => {
    if (Array.isArray(t.refused_orders)) {
      t.refused_orders.forEach((ro) => {
        if (!ro.is_closed) {
          refusedOrdersOnTrips.push({
            ...ro,
            trip_id: t.id,
            plate: t.plate,
            driver_name: t.driver_name,
            trip_record: t
          });
        }
      });
    }
  });

  const handleQuickRedirectWarehouse = async (ro, closeImmediately = false) => {
    const targetOrderId = ro.id || ro.order_code;
    const targetWh =
      selectedWarehouseByOrder[targetOrderId] ||
      ro.warehouse_name ||
      'Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)';
    try {
      setRedirectingOrderId(targetOrderId);
      const res = await orderApi.redirectToAlsWarehouse(targetOrderId, {
        warehouse_name: targetWh,
        close_immediately: closeImmediately
      });
      message.success(
        res?.message ||
          (closeImmediately
            ? `Đã xác nhận hạ hàng đơn ${ro.order_code} tại ${targetWh} và đóng đơn!`
            : `Đã điều chuyến ${ro.trip_id} chở hàng đơn ${ro.order_code} về ${targetWh}!`)
      );
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexlog_orders_updated'));
      }
    } catch (err) {
      message.error(err.message || 'Không thể điều hướng đơn hàng về Kho ALS');
    } finally {
      setRedirectingOrderId(null);
    }
  };

  return (
    <div className="space-y-5 pt-2">
      {/* Banner Cảnh báo Hàng chưa thông quan (BF-03: CUSTOMS_HOLD) */}
      {customsHoldOrdersOnTrips.length > 0 && (
        <div className="p-4 bg-gradient-to-r from-amber-50 via-yellow-50 to-orange-50 border-2 border-amber-300 rounded-xl space-y-3 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-amber-100 text-amber-700 rounded-lg shrink-0 mt-0.5">
              <Clock size={20} />
            </div>
            <div>
              <h4 className="font-bold text-amber-950 text-sm m-0">
                Có {customsHoldOrdersOnTrips.length} đơn hàng đang Tắc thông quan tại điểm lấy hàng!
              </h4>
              <p className="text-xs text-amber-800 mt-0.5 m-0">
                Liên hệ khách hàng bổ sung chứng từ gửi đội Ops. Khi thông quan xong, bấm mở khóa cho tài xế bốc hàng; nếu không kịp, rút xe về bãi và chuyển lưu kho.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {customsHoldOrdersOnTrips.map((co) => {
              const targetKey = co.id || co.order_code;
              return (
                <div
                  key={`${co.trip_id}-${co.order_code}`}
                  className="bg-white rounded-xl border border-amber-200 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-amber-800 text-sm">
                        Đơn: {co.order_code}
                      </span>
                      <Tag color="purple" className="m-0 text-[10px]">
                        Chuyến {co.trip_id} ({co.plate} • {co.driver_name})
                      </Tag>
                      <Tag color="gold" className="m-0 text-[10px] font-bold">
                        Chờ thông quan
                      </Tag>
                    </div>
                    <div className="text-gray-600">
                      Khách hàng: <b>{co.customer}</b> — Tài xế đang bị khóa bước bốc hàng chờ xác nhận thông quan.
                    </div>
                  </div>

                  {!isReadOnly && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        size="small"
                        type="primary"
                        loading={processingHoldOrderId === targetKey}
                        icon={<CheckCircle2 size={13} />}
                        onClick={() => handleQuickCustomsCleared(co)}
                        className="bg-emerald-600 hover:bg-emerald-700 border-none font-bold text-xs"
                      >
                        Thông quan xong — Mở khóa tài xế
                      </Button>
                      <Button
                        size="small"
                        danger
                        loading={processingHoldOrderId === targetKey}
                        icon={<Warehouse size={13} />}
                        onClick={() => handleQuickReleaseDriverFromHold(co)}
                        className="font-bold text-xs"
                      >
                        Lưu kho &amp; Rút xe về bãi
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Banner Cảnh báo Khách không nhận hàng — Điều tài xế về Kho ALS */}
      {refusedOrdersOnTrips.length > 0 && (
        <div className="p-4 bg-gradient-to-r from-red-50 via-orange-50 to-amber-50 border-2 border-red-300 rounded-xl space-y-3 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-red-100 text-red-600 rounded-lg shrink-0 mt-0.5">
              <Ban size={20} />
            </div>
            <div>
              <h4 className="font-bold text-red-950 text-sm m-0">
                Có {refusedOrdersOnTrips.length} đơn hàng bị khách từ chối nhận tại điểm giao — Hãy điều tài xế về Kho ALS!
              </h4>
              <p className="text-xs text-red-800 mt-0.5 m-0">
                Chọn Kho ALS để thêm điểm dừng hoàn hàng cho tài xế trên ứng dụng Tài xế, hoặc xác nhận đóng đơn sau khi hàng đã hạ xuống kho lưu giữ ALS.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {refusedOrdersOnTrips.map((ro) => {
              const targetKey = ro.id || ro.order_code;
              const currentWh =
                selectedWarehouseByOrder[targetKey] ||
                ro.warehouse_name ||
                'Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)';
              return (
                <div
                  key={`${ro.trip_id}-${ro.order_code}`}
                  className="bg-white rounded-xl border border-red-200 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-red-700 text-sm">
                        Đơn: {ro.order_code}
                      </span>
                      <Tag color="purple" className="m-0 text-[10px]">
                        Chuyến {ro.trip_id} ({ro.plate} • {ro.driver_name})
                      </Tag>
                      {ro.has_return_stop ? (
                        <Tag color="orange" className="m-0 text-[10px] font-bold">
                          Đã điều về: {ro.warehouse_name || 'Kho ALS'} (Chờ tài xế hạ hàng)
                        </Tag>
                      ) : (
                        <Tag color="error" className="m-0 text-[10px] font-bold">
                          Chờ chỉ định Kho ALS
                        </Tag>
                      )}
                    </div>
                    <div className="text-gray-700">
                      Lý do khách từ chối: <b className="text-red-700">{ro.refusal_reason || 'Người nhận từ chối nhận hàng'}</b>
                    </div>
                  </div>

                  {!isReadOnly && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Select
                        size="small"
                        value={currentWh}
                        onChange={(val) =>
                          setSelectedWarehouseByOrder((prev) => ({
                            ...prev,
                            [targetKey]: val
                          }))
                        }
                        className="w-64"
                        options={[
                          { value: 'Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)', label: 'Nhà Ga Hàng Hóa ALS Nội Bài (ALSC)' },
                          { value: 'Kho ALS Bắc Ninh (ALSB)', label: 'Kho ALS Bắc Ninh (ALSB)' },
                          { value: 'Kho ALS Đông Hà Nội (ALSE)', label: 'Kho ALS Đông Hà Nội (ALSE)' },
                          { value: 'Kho ALS Thái Nguyên (ALST)', label: 'Kho ALS Thái Nguyên (ALST)' },
                          { value: 'Kho ALS Mỹ Đình (ICD Mỹ Đình)', label: 'Kho ALS Mỹ Đình (ICD Mỹ Đình)' },
                          { value: 'Kho ALS Gia Lâm', label: 'Kho ALS Gia Lâm' }
                        ]}
                      />
                      <Button
                        size="small"
                        type="primary"
                        loading={redirectingOrderId === targetKey}
                        icon={<Warehouse size={13} />}
                        onClick={() => handleQuickRedirectWarehouse(ro, false)}
                        className="bg-amber-600 hover:bg-amber-700 border-none font-bold text-xs"
                      >
                        {ro.has_return_stop ? 'Đổi Kho ALS' : 'Điều về Kho ALS'}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Banner & Hàng đợi Chuyến xe cần đổi tài xế do nghỉ đột xuất đã duyệt */}
      {leaveReassignments.length > 0 && (
        <div className="p-4 bg-orange-50 border border-orange-200 rounded-xl space-y-3 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-orange-100 text-orange-600 rounded-lg shrink-0 mt-0.5">
                <User size={20} />
              </div>
              <div>
                <h4 className="font-bold text-orange-950 text-sm">
                  Cần đổi tài xế: Có {leaveReassignments.length} chuyến xe có tài xế được Quản lý duyệt nghỉ đột xuất!
                </h4>
                <p className="text-xs text-orange-800 mt-0.5">
                  Vui lòng chọn tài xế thay thế để kịp tiến độ xuất phát và giữ nguyên kế hoạch vận tải.
                </p>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {leaveReassignments.map((item) => (
              <div
                key={item.trip_id}
                className="bg-white rounded-xl border border-orange-200 p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5 text-xs">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono font-bold text-[#7367f0]">{item.trip_code}</span>
                    <Tag color="orange" className="!m-0 text-[10px]">Chưa có tài mới</Tag>
                    <span className="font-mono text-[11px] bg-gray-100 px-1.5 py-0.5 rounded border">
                      {item.plate_number}
                    </span>
                  </div>
                  <div className="text-gray-700 truncate">{item.route_summary}</div>
                  <div className="text-[11px] text-gray-500">
                    Tài xế nghỉ: <b>{item.leaving_driver_name}</b> • Lý do: {item.leave_reason}
                  </div>
                  {item.planned_start && (
                    <div className="text-[11px] text-orange-700 font-mono">
                      Khởi hành: {new Date(item.planned_start).toLocaleString("vi-VN")}
                    </div>
                  )}
                </div>
                {isReadOnly ? (
                  <Tag color="orange" className="shrink-0 font-medium text-xs">
                    Chỉ xem
                  </Tag>
                ) : (
                  <Button
                    type="primary"
                    size="small"
                    onClick={() => onOpenReassignModal && onOpenReassignModal(item)}
                    className="bg-orange-500 hover:bg-orange-600 border-orange-500 font-bold shrink-0 rounded-lg"
                  >
                    Đổi tài xế
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Banner Cảnh báo sự cố hiện trường khẩn cấp */}
      {firstUnresolvedIncident && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex flex-col sm:flex-row justify-between sm:items-center gap-3 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-red-100 text-red-600 rounded-lg shrink-0 mt-0.5">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h4 className="font-bold text-red-900 text-sm">
                Cảnh báo: Có {pendingIncidentsCount || 1} sự cố chuyến xe đang cần xử lý khẩn cấp!
              </h4>
              <p className="text-xs text-red-700 mt-0.5">
                Chuyến {firstUnresolvedIncident.trip_code} ({firstUnresolvedIncident.truck} - {firstUnresolvedIncident.driver}): {firstUnresolvedIncident.description}
              </p>
            </div>
          </div>
          {isReadOnly ? (
            <Button
              icon={<Eye size={15} />}
              className="font-bold shrink-0 shadow-sm text-gray-700 bg-white"
              onClick={() => setActiveIncidentModal(firstUnresolvedIncident)}
            >
              Xem chi tiết sự cố
            </Button>
          ) : (
            <Button
              type="primary"
              danger
              icon={<AlertTriangle size={15} />}
              className="font-bold shrink-0 shadow-sm"
              onClick={() => setActiveIncidentModal(firstUnresolvedIncident)}
            >
              Xử lý sự cố ngay
            </Button>
          )}
        </div>
      )}

      {/* KPI Widgets */}
      <Row gutter={[16, 16]}>
        <Col xs={12} sm={6}>
          <Card className="rounded-xl border-gray-100 shadow-xs" styles={{ body: { padding: '16px' } }}>
            <div className="text-xs text-gray-500">Chuyến đang chạy</div>
            <div className="text-2xl font-bold text-[#7367f0] mt-1 font-mono">
              {trips.filter(t => t.status === 'IN_TRANSIT').length}
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card 
            className={`rounded-xl border-gray-100 shadow-xs cursor-pointer transition-all ${pendingIncidentsCount > 0 ? 'bg-red-50/40 border-red-200 hover:bg-red-50' : ''}`} 
            styles={{ body: { padding: '16px' } }}
            onClick={() => setActiveMainTab('incidents')}
          >
            <div className="text-xs text-red-600 flex items-center gap-1 font-semibold">
              <AlertTriangle size={13} /> Sự cố cần xử lý
            </div>
            <div className="text-2xl font-bold text-red-600 mt-1 font-mono flex items-center gap-2">
              {pendingIncidentsCount}
              {pendingIncidentsCount > 0 && <span className="text-xs font-normal text-red-500">Xem chi tiết &rarr;</span>}
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card className="rounded-xl border-gray-100 shadow-xs" styles={{ body: { padding: '16px' } }}>
            <div className="text-xs text-amber-600 flex items-center gap-1 font-semibold">
              <Clock size={13} /> Nguy cơ trễ hẹn
            </div>
            <div className="text-2xl font-bold text-amber-600 mt-1 font-mono">
              {trips.filter(t => t.is_late_risk).length}
            </div>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card className="rounded-xl border-gray-100 shadow-xs" styles={{ body: { padding: '16px' } }}>
            <div className="text-xs text-emerald-600 flex items-center gap-1 font-semibold">
              <CheckCircle2 size={13} /> Tổng chuyến đã hoàn thành
            </div>
            <div className="text-2xl font-bold text-emerald-600 mt-1 font-mono">
              {trips.filter(t => t.status === 'COMPLETED').length}
            </div>
          </Card>
        </Col>
      </Row>

      {/* Bộ lọc và Tìm kiếm chuyến xe */}
      <Card className="shadow-xs border-gray-100 rounded-xl" styles={{ body: { padding: '16px' } }}>
        <Row gutter={[16, 16]} align="middle">
          <Col xs={24} md={10}>
            <Input
              prefix={<Search size={16} className="text-gray-400 mr-1" />}
              placeholder="Tìm theo Mã chuyến, Biển số xe, Tài xế, Khách hàng..."
              value={searchText}
              onChange={e => setSearchText(e.target.value)}
              allowClear
              className="rounded-lg"
            />
          </Col>
          <Col xs={24} md={8}>
            <Select
              value={filterStatus}
              onChange={setFilterStatus}
              className="w-full"
              placeholder="Lọc theo trạng thái"
            >
              <Option value="ALL">Tất cả trạng thái chuyến</Option>
              <Option value="IN_TRANSIT">Đang chạy trên đường</Option>
              <Option value="LATE_RISK">Cảnh báo trễ giờ</Option>
              <Option value="INCIDENT">Đang gặp sự cố</Option>
              <Option value="COMPLETED">Đã hoàn thành giao hàng</Option>
              <Option value="CANCELLED">Đã hủy chuyến</Option>
            </Select>
          </Col>
          <Col xs={24} md={6} className="text-right">
            <span className="text-xs text-gray-500">
              Hiển thị: <b>{filteredTrips.length}</b> / {trips.length} chuyến xe
            </span>
          </Col>
        </Row>
      </Card>

      {/* Bảng giám sát chuyến xe */}
      <Card className="shadow-xs border-gray-100 rounded-xl overflow-hidden" styles={{ body: { padding: 0 } }}>
        <Table
          columns={tripColumns}
          dataSource={filteredTrips}
          rowKey="id"
          pagination={{ pageSize: 6 }}
          size="middle"
        />
      </Card>
    </div>
  );
}
