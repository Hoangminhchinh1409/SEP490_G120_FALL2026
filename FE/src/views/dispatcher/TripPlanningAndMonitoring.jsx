"use client";
import { useState, useEffect, useCallback } from 'react';
import { Button, Modal, Badge, message, Tabs, Select, Input, Tag, Result } from 'antd';
import { Route, Truck, RefreshCw, ShieldAlert } from 'lucide-react';
import TripAssignmentModal from '../../components/dispatcher/tripAssignment/TripAssignmentModal';
import IncidentDetailsModal from '../../components/dispatcher/incidents/IncidentDetailsModal';
import CancelOrderModal from '../../components/dispatcher/orderDetails/CancelOrderModal';
import { orderApi } from '../../api/orderApi';
import { dispatcherApi } from '../../api/dispatcherApi';
import { useAuth } from '../../providers/AuthProvider';

// Subcomponents đã được tách
import TripPlanningTab from './tripPlanning/TripPlanningTab';
import TripMonitoringTab from './tripPlanning/TripMonitoringTab';
import TripIncidentsTab from './tripPlanning/TripIncidentsTab';
import { 
  TripDetailsDrawer, 
  TripWaybillModal, 
  Trip3DModal, 
  TripReplayModal 
} from './tripPlanning/TripAuxiliaryModals';

export default function TripPlanningAndMonitoring({ readOnly = false }) {
  const { user, hasPermission } = useAuth();
  const userRoleId = Number(user?.role_id);
  const isManager = userRoleId === 2;
  const isReadOnly = readOnly || isManager || (user && userRoleId !== 1 && userRoleId !== 3);
  const hasManagerAccess = !isManager || (hasPermission && (hasPermission('ORDER_ASSIGN') || hasPermission('TRIP_MONITOR')));

  const [activeMainTab, setActiveMainTab] = useState(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam && ['planning', 'monitoring', 'incidents'].includes(tabParam)) {
        return tabParam;
      }
    }
    return 'planning';
  });
  const [trips, setTrips] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [pendingOrders, setPendingOrders] = useState([]);
  const [trucks, setTrucks] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');

  // Modals state
  const [selectedOrderForAssign, setSelectedOrderForAssign] = useState(null);
  const [selectedTripDetails, setSelectedTripDetails] = useState(null);
  const [selectedTripWaybill, setSelectedTripWaybill] = useState(null);
  const [selectedTripReplay, setSelectedTripReplay] = useState(null);
  const [selectedTrip3D, setSelectedTrip3D] = useState(null);
  const [activeIncidentModal, setActiveIncidentModal] = useState(null);
  const [selectedOrderForCancel, setSelectedOrderForCancel] = useState(null);
  const [leaveReassignments, setLeaveReassignments] = useState([]);
  const [reassignDriversPool, setReassignDriversPool] = useState([]);
  const [reassignTargetTrip, setReassignTargetTrip] = useState(null);
  const [selectedNewDriverId, setSelectedNewDriverId] = useState(null);
  const [reassignReason, setReassignReason] = useState('');
  const [submittingReassign, setSubmittingReassign] = useState(false);

  // Tải danh sách đơn hàng sẵn sàng xếp xe, chuyến xe và sự cố từ Backend Supabase
  const fetchData = useCallback(async () => {
    if (isManager && !hasManagerAccess) {
      setLoading(false);
      return;
    }
    try {
      const results = await Promise.allSettled([
        orderApi.getAllOrders(),
        dispatcherApi.getTrips({ throwOnError: true }),
        dispatcherApi.getIncidents({ throwOnError: true }),
        dispatcherApi.getTrucks({ throwOnError: true }),
        dispatcherApi.getDrivers({ throwOnError: true }),
        dispatcherApi.getLeaveReassignments()
      ]);

      const [ordersRes, tripsRes, incidentsRes, trucksRes, driversRes, leaveRes] = results;
      const failedCount = results.slice(0, 5).filter((r) => r.status === 'rejected').length;
      if (failedCount > 0) {
        message.error('Không thể tải đầy đủ dữ liệu kế hoạch và giám sát chuyến xe từ máy chủ.');
      }

      const ordersData = ordersRes.status === 'fulfilled' ? ordersRes.value : [];
      const tripsData = tripsRes.status === 'fulfilled' ? tripsRes.value : [];
      const incidentsData = incidentsRes.status === 'fulfilled' ? incidentsRes.value : [];
      const trucksData = trucksRes.status === 'fulfilled' ? trucksRes.value : [];
      const driversData = driversRes.status === 'fulfilled' ? driversRes.value : [];
      const leaveReassignRes = leaveRes.status === 'fulfilled' ? leaveRes.value : { reassignments: [], availableDrivers: [] };

      const currentUserId = user?.id ? Number(user.id) : null;
      const isDispatcher = user && (Number(user.role_id) === 3 || user.role === 'DISPATCHER' || user.role_name === 'DISPATCHER');

      const readyOrders = (ordersData || []).filter((o) => {
        if (o.status !== 'READY_FOR_PLANNING') return false;
        if (isDispatcher && currentUserId) {
          const orderDispId = o.responsible_dispatcher_id ? Number(o.responsible_dispatcher_id) : null;
          if (orderDispId !== currentUserId) {
            return false;
          }
        }
        return true;
      });

      const visibleTrips = (tripsData || []).filter((t) => {
        if (!isDispatcher || !currentUserId) return true;
        if (Array.isArray(t.dispatcher_ids) && t.dispatcher_ids.length > 0) {
          return t.dispatcher_ids.map(Number).includes(currentUserId);
        }
        if (t.created_by !== undefined && t.created_by !== null) {
          return Number(t.created_by) === currentUserId;
        }
        return true;
      });

      const visibleTripIds = new Set(
        visibleTrips.map((t) => Number(t.raw_id ?? t.id)).filter((n) => Number.isFinite(n))
      );
      const visibleTripCodes = new Set(visibleTrips.map((t) => String(t.id || '')).filter(Boolean));

      const visibleIncidents = (incidentsData || []).filter((inc) => {
        if (!isDispatcher || !currentUserId) return true;
        if (Array.isArray(inc.dispatcher_ids) && inc.dispatcher_ids.length > 0) {
          return inc.dispatcher_ids.map(Number).includes(currentUserId);
        }
        if (inc.trip_created_by !== undefined && inc.trip_created_by !== null) {
          return Number(inc.trip_created_by) === currentUserId;
        }
        const incTripId = Number(inc.trip_id);
        return (
          (Number.isFinite(incTripId) && visibleTripIds.has(incTripId)) ||
          (inc.trip_code && visibleTripCodes.has(String(inc.trip_code)))
        );
      });

      const visibleReassignments = (leaveReassignRes?.reassignments || []).filter((item) => {
        if (!isDispatcher || !currentUserId) return true;
        const tid = Number(item.trip_id ?? item.raw_id);
        const tcode = String(item.trip_code || '');
        return (Number.isFinite(tid) && visibleTripIds.has(tid)) || (tcode && visibleTripCodes.has(tcode));
      });

      setLeaveReassignments(visibleReassignments);
      setReassignDriversPool(leaveReassignRes?.availableDrivers || []);
      setPendingOrders(readyOrders);
      setTrips(visibleTrips);
      setIncidents(visibleIncidents);
      setTrucks(trucksData || []);
      setDrivers(driversData || []);
    } catch (err) {
      console.error('Fetch trip planning data error:', err);
      message.error('Không thể kết nối đến máy chủ BE để tải dữ liệu chuyến xe');
    } finally {
      setLoading(false);
    }
  }, [user, isManager, hasManagerAccess]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchData]);

  const handleAssignSuccess = async (createdTrip) => {
    setSelectedOrderForAssign(null);
    if (createdTrip?.allocation_type === 'VENDOR') {
      message.success(`Đã bàn giao đơn ${createdTrip.order_code || createdTrip.order_id} cho nhà xe đối tác (${createdTrip.vendor}) thành công!`);
    } else {
      message.success(`Đã lập chuyến ${createdTrip.trip_id || createdTrip.id || ''}, gán xe ${createdTrip.truck || ''} và phát hành Vận đơn V1 thành công!`);
      setActiveMainTab('monitoring');
    }
    await fetchData();
  };

  const handleResolveIncident = async (incidentIdOrObj, resolutionPayload) => {
    const isSingleArg = typeof incidentIdOrObj === 'object' && incidentIdOrObj !== null && !resolutionPayload;
    const targetId = isSingleArg ? (incidentIdOrObj.raw_id || incidentIdOrObj.id) : incidentIdOrObj;
    const payload = isSingleArg ? incidentIdOrObj : (resolutionPayload || {});

    try {
      setLoading(true);
      const res = await dispatcherApi.updateIncidentStatus(targetId, payload);
      const updatedInc = res?.incident || res;

      const actionStatus = String(payload.status || '').toUpperCase();
      if (!actionStatus && payload.type) {
        message.success('Đã cập nhật phân loại sự cố.');
        setActiveIncidentModal((prev) =>
          prev
            ? {
                ...prev,
                ...(updatedInc && typeof updatedInc === 'object' ? updatedInc : {}),
                raw_type: payload.type
              }
            : prev
        );
      } else {
        if (actionStatus === 'RESOLVED_REPLACED') {
          message.success(`Đã điều xe cứu hộ ${payload.new_truck || ''}, đổi tài xế ${payload.new_driver || ''} và cấp lại Vận đơn phiên bản mới thành công!`);
        } else if (actionStatus === 'ESCALATED' || actionStatus === 'ESCALATED_TO_MANAGER') {
          message.warning('Đã chuyển tiếp sự cố nghiêm trọng lên Quản lý!');
        } else {
          message.success('Đã xác nhận xử lý xong sự cố hiện trường!');
        }
        setActiveIncidentModal(null);
      }
      await fetchData();
    } catch (err) {
      console.error('handleResolveIncident error:', err);
      message.error(err.message || 'Lỗi khi cập nhật trạng thái sự cố trên máy chủ');
      if (err && typeof err === 'object') err._handledToast = true;
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const handleReportIncident = async (incidentForm) => {
    try {
      setLoading(true);
      await dispatcherApi.createIncident(incidentForm);
      message.warning(`Đã ghi nhận báo cáo sự cố hiện trường trên chuyến ${incidentForm.trip_id}!`);
      await fetchData();
    } catch (err) {
      console.error('handleReportIncident error:', err);
      message.error(err.message || 'Không thể tạo báo cáo sự cố');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelPendingOrder = async (cancelData) => {
    try {
      await orderApi.cancelOrder(cancelData.id || cancelData.order_id, cancelData);
    } catch (err) {
      console.error('cancelOrder error:', err);
      throw err;
    }
    setPendingOrders(prev => prev.filter(o => (o.id || o.order_id) !== (cancelData.id || cancelData.order_id)));
    setSelectedOrderForCancel(null);
    message.success(`Đã hủy và tự động đóng đơn ${cancelData.order_id || cancelData.id} thành công!`);
    fetchData();
  };

  const handleCancelTrip = (trip) => {
    Modal.confirm({
      title: `Hủy chuyến xe ${trip.id}?`,
      icon: <Route className="text-red-500" />,
      content: `Thao tác này sẽ hủy chuyến xe, giải phóng xe ${trip.plate} và tài xế ${trip.driver_name} về trạng thái Sẵn sàng trong cơ sở dữ liệu.`,
      okText: 'Xác nhận hủy chuyến',
      okType: 'danger',
      cancelText: 'Quay lại',
      onOk: async () => {
        try {
          setLoading(true);
          await dispatcherApi.updateTripStatus(trip.raw_id || trip.id, 'CANCELLED');
          message.success(`Đã hủy chuyến ${trip.id} và giải phóng phương tiện trên cơ sở dữ liệu!`);
          await fetchData();
        } catch (err) {
          console.error(err);
          message.error('Lỗi khi hủy chuyến xe');
        } finally {
          setLoading(false);
        }
      }
    });
  };

  const handleCompleteTrip = async (trip) => {
    try {
      setLoading(true);
      await dispatcherApi.updateTripStatus(trip.raw_id || trip.id, 'COMPLETED');
      message.success(`Chuyến xe ${trip.id} đã hoàn tất giao hàng! Phương tiện được giải phóng và đơn hàng tự động đóng.`);
      await fetchData();
    } catch (err) {
      console.error(err);
      message.error('Lỗi khi hoàn thành chuyến xe');
    } finally {
      setLoading(false);
    }
  };

  const pendingIncidentsCount = incidents.filter(i => i.status === 'PENDING').length;

  const handleOpenReassignModal = (tripItem) => {
    setReassignTargetTrip(tripItem);
    setSelectedNewDriverId(null);
    setReassignReason('Thay thế tài xế được duyệt nghỉ đột xuất');
  };

  const handleConfirmReassignDriver = async () => {
    if (!reassignTargetTrip || !selectedNewDriverId) {
      message.warning('Vui lòng chọn tài xế thay thế.');
      return;
    }
    setSubmittingReassign(true);
    try {
      const res = await dispatcherApi.reassignTripDriver(reassignTargetTrip.trip_id, {
        new_driver_id: selectedNewDriverId,
        reason: reassignReason.trim() || 'Thay thế tài xế nghỉ đột xuất',
      });
      message.success(res?.message || 'Đã điều phối lại tài xế thành công!');
      setReassignTargetTrip(null);
      await fetchData();
    } catch (err) {
      message.error(err.message || 'Không thể đổi tài xế cho chuyến xe này.');
    } finally {
      setSubmittingReassign(false);
    }
  };

  if (isManager && !hasManagerAccess) {
    return (
      <div className="p-8 max-w-2xl mx-auto my-12 bg-white rounded-2xl border border-gray-100 shadow-sm">
        <Result
          status="403"
          icon={<ShieldAlert size={64} className="text-red-500 mx-auto" />}
          title={<span className="text-xl font-bold text-gray-800">403 - Quyền truy cập bị từ chối</span>}
          subTitle={
            <span className="text-gray-600 text-sm">
              Bạn không có quyền xem hoặc thao tác trên trang <b>Kế hoạch chuyến xe</b>. Vui lòng liên hệ Quản trị viên hệ thống để được cấp quyền xem chéo trong Ma trận phân quyền.
            </span>
          }
          extra={
            <Button
              type="primary"
              className="bg-[#7367f0] hover:bg-[#5e50ee] font-semibold"
              onClick={() => { window.location.href = '/manager'; }}
            >
              Quay lại Bảng điều khiển Quản lý
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl border border-gray-100 shadow-xs">
        <div>
          <h1 className="text-xl font-bold text-gray-800 flex items-center gap-2 flex-wrap">
            <Route className="text-[#7367f0]" size={24} />
            Lập Kế hoạch Chuyến &amp; Giám sát Vận chuyển
            {isReadOnly && (
              <Tag color="blue" className="text-xs font-semibold px-2.5 py-0.5 ml-1 border-blue-200">
                Chế độ chỉ xem
              </Tag>
            )}
          </h1>
          <p className="text-gray-500 text-xs mt-1">
            Điều phối phương tiện nội bộ &amp; nhà xe 3PL, theo dõi lộ trình thời gian thực, quản lý lệnh điều xe và xử lý sự cố hiện trường
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            icon={<RefreshCw size={14} className={loading ? "animate-spin": ""} />}
            onClick={() => {
              setLoading(true);
              fetchData();
            }}
          >
            Làm mới dữ liệu
          </Button>
        </div>
      </div>

      {/* Main Tabs Navigation */}
      <Tabs
        activeKey={activeMainTab}
        onChange={setActiveMainTab}
        size="large"
        className="custom-tabs"
        items={[
          {
            key: 'planning',
            label: (
              <span className="flex items-center gap-2 font-semibold text-sm">
                <Truck size={17} className="text-[#7367f0]" />
                Phân bổ xe &amp; Lập chuyến
                <Badge count={pendingOrders.length} overflowCount={99} className="ml-1" />
              </span>
            ),
            children: (
              <TripPlanningTab
                pendingOrders={pendingOrders}
                trucks={trucks}
                drivers={drivers}
                loading={loading}
                setSelectedOrderForAssign={setSelectedOrderForAssign}
                setSelectedOrderForCancel={setSelectedOrderForCancel}
                isReadOnly={isReadOnly}
              />
            )
          },
          {
            key: 'monitoring',
            label: (
              <span className="flex items-center gap-2 font-semibold text-sm">
                <Route size={17} className="text-[#7367f0]" />
                Giám sát Chuyến xe
                <Badge count={leaveReassignments.length > 0 ? leaveReassignments.length : trips.filter(t => t.status === 'IN_TRANSIT').length} overflowCount={99} className="ml-1" />
              </span>
            ),
            children: (
              <TripMonitoringTab
                trips={trips}
                incidents={incidents}
                pendingIncidentsCount={pendingIncidentsCount}
                searchText={searchText}
                setSearchText={setSearchText}
                filterStatus={filterStatus}
                setFilterStatus={setFilterStatus}
                setActiveMainTab={setActiveMainTab}
                setActiveIncidentModal={setActiveIncidentModal}
                setSelectedTripDetails={setSelectedTripDetails}
                setSelectedTripWaybill={setSelectedTripWaybill}
                setSelectedTrip3D={setSelectedTrip3D}
                setSelectedTripReplay={setSelectedTripReplay}
                handleCompleteTrip={handleCompleteTrip}
                handleCancelTrip={handleCancelTrip}
                leaveReassignments={leaveReassignments}
                onOpenReassignModal={handleOpenReassignModal}
                isReadOnly={isReadOnly}
              />
            )
          },
          {
            key: 'incidents',
            label: (
              <span className="flex items-center gap-2 font-semibold text-sm text-red-600">
                <ShieldAlert size={17} className="text-red-500" />
                Sự cố Vận hành
                {pendingIncidentsCount > 0 && (
                  <Badge count={pendingIncidentsCount} overflowCount={99} className="ml-1" />
                )}
              </span>
            ),
            children: (
              <TripIncidentsTab
                incidents={incidents}
                trips={trips}
                setActiveIncidentModal={setActiveIncidentModal}
                onReportIncident={handleReportIncident}
                isReadOnly={isReadOnly}
              />
            )
          }
        ]}
      />

      {/* Modal Gán Xe & Phân Bổ Chuyến */}
      <TripAssignmentModal
        open={Boolean(selectedOrderForAssign)}
        order={selectedOrderForAssign}
        onCancel={() => setSelectedOrderForAssign(null)}
        onAssignSuccess={handleAssignSuccess}
      />

      {/* Modal Xử lý Sự cố Hiện Trường */}
      <IncidentDetailsModal
        open={Boolean(activeIncidentModal)}
        incident={activeIncidentModal}
        onCancel={() => setActiveIncidentModal(null)}
        onResolveSuccess={handleResolveIncident}
        onClaimCreated={fetchData}
        isReadOnly={isReadOnly}
      />

      {/* Drawer & Modals xem thông tin phụ trợ */}
      <TripDetailsDrawer
        selectedTripDetails={selectedTripDetails}
        onClose={() => setSelectedTripDetails(null)}
      />

      <TripWaybillModal
        selectedTripWaybill={selectedTripWaybill}
        dispatcherName={user?.full_name || 'Điều phối viên NEXLOG'}
        onClose={() => setSelectedTripWaybill(null)}
        onPrintWaybill={() => {
          message.success(`Đã xuất Vận đơn [WB-${selectedTripWaybill?.id}] thành file PDF!`);
          setSelectedTripWaybill(null);
        }}
      />

      <Trip3DModal
        selectedTrip3D={selectedTrip3D}
        onClose={() => setSelectedTrip3D(null)}
      />

      <TripReplayModal
        selectedTripReplay={selectedTripReplay}
        onClose={() => setSelectedTripReplay(null)}
      />

      {/* Modal Điều phối lại tài xế (Re-assign) do tài xế cũ nghỉ đột xuất */}
      <Modal
        centered
        open={Boolean(reassignTargetTrip)}
        onCancel={() => setReassignTargetTrip(null)}
        onOk={handleConfirmReassignDriver}
        confirmLoading={submittingReassign}
        okText="Xác nhận đổi tài xế"
        cancelText="Hủy bỏ"
        title={
          <span className="font-bold text-sm text-orange-700">
            Điều phối lại tài xế
          </span>
        }
      >
        {reassignTargetTrip && (
          <div className="space-y-3 text-xs pt-2">
            <div className="p-3 rounded-xl bg-orange-50 border border-orange-200 space-y-1">
              <div>
                <span className="text-gray-500">Chuyến xe:</span>{' '}
                <strong className="font-mono text-[#7367f0]">{reassignTargetTrip.trip_code}</strong>{' '}
                <span className="font-mono text-gray-600">({reassignTargetTrip.plate_number})</span>
              </div>
              <div>
                <span className="text-gray-500">Lộ trình:</span>{' '}
                <span className="text-gray-800">{reassignTargetTrip.route_summary}</span>
              </div>
              {reassignTargetTrip.leaving_driver_name && (
                <div>
                  <span className="text-gray-500">Tài xế xin nghỉ:</span>{' '}
                  <strong className="text-red-600">{reassignTargetTrip.leaving_driver_name}</strong>
                </div>
              )}
              {reassignTargetTrip.leave_reason && (
                <div>
                  <span className="text-gray-500">Lý do nghỉ:</span>{' '}
                  <span className="text-gray-700">{reassignTargetTrip.leave_reason}</span>
                </div>
              )}
            </div>

            <div>
              <label className="block font-bold text-xs mb-1">
                Chọn tài xế thay thế (*):
              </label>
              <Select
                showSearch
                placeholder="Chọn tài xế thay thế khả dụng"
                value={selectedNewDriverId}
                onChange={setSelectedNewDriverId}
                className="w-full"
                filterOption={(input, option) =>
                  (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                }
                options={(reassignDriversPool || [])
                  .filter((d) => Number(d.id) !== Number(reassignTargetTrip.leaving_driver_id))
                  .map((d) => ({
                    value: d.id,
                    label: `${d.full_name} (Hạng ${d.license_class || 'C'}) • ${d.active_trips_count || 0} chuyến đang giữ${d.phone ? ` · ${d.phone}` : ''}`,
                  }))}
              />
            </div>

            <div>
              <label className="block font-bold text-xs mb-1">Ghi chú điều phối:</label>
              <Input.TextArea
                rows={2}
                value={reassignReason}
                onChange={(e) => setReassignReason(e.target.value)}
                placeholder="Ví dụ: Điều phối thay thế tài xế nghỉ đột xuất đã được Quản lý duyệt"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Hủy Đơn Hàng theo chuẩn */}
      <CancelOrderModal
        open={Boolean(selectedOrderForCancel)}
        order={selectedOrderForCancel}
        onCancel={() => setSelectedOrderForCancel(null)}
        onConfirmCancel={handleCancelPendingOrder}
      />
    </div>
  );
}
