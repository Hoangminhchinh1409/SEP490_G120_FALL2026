"use client";
import React, { useState, useMemo } from 'react';
import {
  Modal,
  Table,
  Button,
  Select,
  Tag,
  Alert,
  Input,
  Tooltip,
  Spin,
  message
} from 'antd';
import dayjs from 'dayjs';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  ArrowRightLeft,
  Truck,
  Package,
  RefreshCw,
  UserCheck
} from 'lucide-react';
import { managerApi } from '../../../api/managerApi';
import { getOrderStatusLabel, getOrderStatusColor } from '../../../utils/orderStatusLabels';

const LICENSE_RANK = { B2: 1, C: 2, D: 3, E: 4, FC: 5 };

const TRIP_STATUS_META = {
  ASSIGNED: { label: 'Chờ nhận chuyến', color: 'orange' },
  DISPATCHED: { label: 'Đã điều xe', color: 'orange' },
  ACCEPTED: { label: 'Đã nhận chuyến', color: 'geekblue' },
  LOADING_STARTED: { label: 'Đang bốc hàng', color: 'gold' },
  LOADING_DONE: { label: 'Đã bốc hàng', color: 'gold' },
  IN_PROGRESS: { label: 'Đang vận chuyển', color: 'purple' },
  IN_TRANSIT: { label: 'Đang vận chuyển', color: 'purple' }
};

const getTripStatusMeta = (status, statusKey) => {
  const key =
    statusKey ||
    String(status || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
  return TRIP_STATUS_META[key] || { label: status || 'Đang thực hiện', color: 'blue' };
};

const evaluateDriverForTrip = (driver, trip) => {
  if (!driver.is_profile_ready) {
    return { eligible: false, note: `Không sẵn sàng (${driver.status})` };
  }
  if (driver.is_busy) {
    const codes = (driver.active_trip_codes || []).join(', ');
    return { eligible: false, note: `Đang chạy ${codes || 'chuyến khác'}` };
  }
  if (driver.license_expired) {
    return { eligible: false, note: `Hết hạn GPLX (${driver.license_expiry})` };
  }
  if (trip?.required_license_class) {
    const req = String(trip.required_license_class).trim().toUpperCase();
    const cur = String(driver.license_class || '').trim().toUpperCase();
    if ((LICENSE_RANK[req] || 0) > (LICENSE_RANK[cur] || 0)) {
      return { eligible: false, note: `Bằng ${cur || 'N/A'} < yêu cầu ${req}` };
    }
  }
  return { eligible: true, note: 'Sẵn sàng' };
};

export default function AccountLockValidationModal({
  open,
  loading,
  lockCheckData,
  locking,
  onLockCheckUpdate,
  onRefreshCheck,
  onConfirmLock,
  onClose
}) {
  const account = lockCheckData?.account || null;
  const isDispatcher = account ? Number(account.role_id) === 3 || account.role === 'DISPATCHER' : false;
  const activeOrders = useMemo(() => lockCheckData?.active_orders || [], [lockCheckData]);
  const replacementDispatchers = useMemo(() => lockCheckData?.replacement_dispatchers || [], [lockCheckData]);
  const activeTrips = useMemo(() => lockCheckData?.active_trips || [], [lockCheckData]);
  const replacementDrivers = useMemo(() => lockCheckData?.replacement_drivers || [], [lockCheckData]);
  const canLock = Boolean(lockCheckData?.can_lock);

  const defaultReason = isDispatcher
    ? 'Chuyển giao đơn hàng trước khi khóa tài khoản điều phối viên'
    : 'Đổi tài xế thay thế trước khi khóa tài khoản tài xế';

  const [customReason, setCustomReason] = useState(null);
  const [selectedBulkDispatcherId, setSelectedBulkDispatcherId] = useState(null);
  const [rowDispatcherMap, setRowDispatcherMap] = useState({});
  const [rowDriverMap, setRowDriverMap] = useState({});
  const [busyRowId, setBusyRowId] = useState(null);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);

  const reason = customReason !== null ? customReason : defaultReason;
  const suggestedDispatcherId = replacementDispatchers[0]?.id ?? null;
  const bulkDispatcherId =
    selectedBulkDispatcherId && replacementDispatchers.some((d) => d.id === selectedBulkDispatcherId)
      ? selectedBulkDispatcherId
      : suggestedDispatcherId;

  const getSelectedDispatcherId = (orderId) => {
    const picked = rowDispatcherMap[orderId];
    if (picked && replacementDispatchers.some((d) => d.id === picked)) return picked;
    return suggestedDispatcherId;
  };

  const getSelectedDriverId = (trip) => {
    const picked = rowDriverMap[trip.trip_id];
    if (
      picked &&
      replacementDrivers.some((d) => d.id === picked && evaluateDriverForTrip(d, trip).eligible)
    ) {
      return picked;
    }
    const firstMatch = replacementDrivers.find((d) => evaluateDriverForTrip(d, trip).eligible);
    return firstMatch ? firstMatch.id : null;
  };

  const reasonTrimmed = String(reason || '').trim();
  const reasonValid = reasonTrimmed.length >= 5;

  // Chuyển 1 đơn hàng
  const handleReassignSingleOrder = async (order) => {
    const targetId = getSelectedDispatcherId(order.id);
    if (!targetId) {
      message.warning('Vui lòng chọn điều phối viên nhận bàn giao.');
      return;
    }
    if (!reasonValid) {
      message.warning('Vui lòng nhập lý do chuyển giao (tối thiểu 5 ký tự).');
      return;
    }
    try {
      setBusyRowId(order.id);
      const res = await managerApi.reassignStaffDispatcherOrders(account.id, {
        orderIds: [order.id],
        newDispatcherId: targetId,
        reason: reasonTrimmed
      });
      message.success(res.message || `Đã chuyển đơn ${order.order_code} thành công.`);
      if (res.lock_check) onLockCheckUpdate(res.lock_check);
    } catch (error) {
      message.error(error?.message || 'Không thể chuyển giao đơn hàng.');
    } finally {
      setBusyRowId(null);
    }
  };

  // Chuyển toàn bộ đơn hàng đang xử lý của Điều phối viên
  const handleReassignAllOrders = async () => {
    if (!bulkDispatcherId) {
      message.warning('Vui lòng chọn điều phối viên nhận toàn bộ đơn.');
      return;
    }
    if (!reasonValid) {
      message.warning('Vui lòng nhập lý do chuyển giao (tối thiểu 5 ký tự).');
      return;
    }
    try {
      setBulkSubmitting(true);
      const res = await managerApi.reassignStaffDispatcherOrders(account.id, {
        orderIds: activeOrders.map((o) => o.id),
        newDispatcherId: bulkDispatcherId,
        reason: reasonTrimmed
      });
      message.success(res.message || 'Đã chuyển toàn bộ đơn hàng thành công.');
      if (res.lock_check) onLockCheckUpdate(res.lock_check);
    } catch (error) {
      message.error(error?.message || 'Không thể chuyển toàn bộ đơn hàng.');
    } finally {
      setBulkSubmitting(false);
    }
  };

  // Đổi tài xế thay thế cho 1 chuyến
  const handleReassignTripDriver = async (trip) => {
    const targetDriverId = getSelectedDriverId(trip);
    if (!targetDriverId) {
      message.warning('Vui lòng chọn tài xế thay thế đủ điều kiện.');
      return;
    }
    if (!reasonValid) {
      message.warning('Vui lòng nhập lý do đổi tài xế (tối thiểu 5 ký tự).');
      return;
    }
    try {
      setBusyRowId(trip.trip_id);
      const res = await managerApi.reassignStaffDriverTrip(account.id, {
        tripId: trip.trip_id,
        newDriverId: targetDriverId,
        reason: reasonTrimmed
      });
      message.success(res.message || `Đã đổi tài xế cho chuyến ${trip.trip_code}.`);
      if (res.lock_check) onLockCheckUpdate(res.lock_check);
    } catch (error) {
      message.error(error?.message || 'Không thể đổi tài xế cho chuyến vận đơn.');
    } finally {
      setBusyRowId(null);
    }
  };

  const dispatcherOptions = useMemo(
    () =>
      replacementDispatchers.map((d) => ({
        value: d.id,
        label: `${d.full_name} (${d.active_orders}/${d.load_capacity} đơn · ${d.workload_badge})`
      })),
    [replacementDispatchers]
  );

  const orderColumns = [
    {
      title: 'Mã đơn',
      dataIndex: 'order_code',
      key: 'order_code',
      width: 145,
      render: (code, record) => (
        <div>
          <div className="font-mono font-bold text-slate-900 text-xs">{code}</div>
          <span className="text-[11px] text-slate-500">
            {record.order_type === 'Export' ? 'Hàng xuất' : 'Hàng nhập'}
          </span>
        </div>
      )
    },
    {
      title: 'Khách hàng & Lộ trình',
      key: 'route',
      render: (_, record) => (
        <div className="space-y-0.5 text-xs">
          <div className="font-semibold text-slate-800">{record.customer_name}</div>
          <div className="text-[11px] text-slate-500 line-clamp-2">
            {record.pickup_address} → {record.delivery_address}
          </div>
        </div>
      )
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (status) => (
        <Tag color={getOrderStatusColor(status)} className="m-0 font-medium text-xs">
          {getOrderStatusLabel(status)}
        </Tag>
      )
    },
    {
      title: 'Chuyển giao cho ĐPV',
      key: 'action',
      width: 320,
      render: (_, record) => {
        const selectedDispId = getSelectedDispatcherId(record.id);
        return (
          <div className="flex items-center gap-2">
            <Select
              size="small"
              value={selectedDispId ?? undefined}
              onChange={(val) => setRowDispatcherMap((prev) => ({ ...prev, [record.id]: val }))}
              placeholder="Chọn điều phối viên"
              options={dispatcherOptions}
              disabled={replacementDispatchers.length === 0 || bulkSubmitting || busyRowId === record.id}
              className="flex-1 min-w-0"
            />
            <Button
              type="primary"
              size="small"
              icon={<ArrowRightLeft className="w-3.5 h-3.5" />}
              loading={busyRowId === record.id}
              disabled={!selectedDispId || !reasonValid || bulkSubmitting}
              onClick={() => handleReassignSingleOrder(record)}
              className="bg-blue-600 hover:bg-blue-500 rounded-lg flex items-center gap-1 shrink-0"
            >
              Chuyển
            </Button>
          </div>
        );
      }
    }
  ];

  const tripColumns = [
    {
      title: 'Chuyến vận đơn',
      key: 'trip_code',
      width: 155,
      render: (_, record) => (
        <div>
          <div className="font-mono font-bold text-slate-900 text-xs">{record.trip_code}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {record.driver_role === 'Secondary' ? 'Tài xế phụ' : 'Tài xế chính'}
          </div>
          {record.planned_start && (
            <div className="text-[11px] text-slate-400">
              {dayjs(record.planned_start).format('DD/MM/YYYY HH:mm')}
            </div>
          )}
        </div>
      )
    },
    {
      title: 'Vận đơn & Phương tiện',
      key: 'orders_truck',
      width: 190,
      render: (_, record) => (
        <div className="space-y-1 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
            <Truck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>{record.plate_number}</span>
            {record.required_license_class && (
              <Tag color="geekblue" className="m-0 text-[10px] px-1.5">
                Hạng {record.required_license_class}
              </Tag>
            )}
          </div>
          {record.order_codes?.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {record.order_codes.map((code) => (
                <Tag key={code} className="m-0 font-mono text-[10px]">
                  {code}
                </Tag>
              ))}
            </div>
          ) : (
            <span className="text-[11px] text-slate-400">Chưa gắn mã đơn</span>
          )}
        </div>
      )
    },
    {
      title: 'Lộ trình & Trạng thái',
      key: 'route_status',
      render: (_, record) => {
        const meta = getTripStatusMeta(record.status, record.status_key);
        return (
          <div className="space-y-1 text-xs">
            <div className="text-slate-700 line-clamp-2">{record.route_summary}</div>
            <Tag color={meta.color} className="m-0 font-medium text-xs">
              {meta.label}
            </Tag>
          </div>
        );
      }
    },
    {
      title: 'Đổi tài xế thay thế',
      key: 'action',
      width: 330,
      render: (_, record) => {
        const options = replacementDrivers.map((d) => {
          const check = evaluateDriverForTrip(d, record);
          return {
            value: d.id,
            disabled: !check.eligible,
            label: `${d.full_name} · Hạng ${d.license_class} (${check.note})`
          };
        });
        const hasEligible = options.some((o) => !o.disabled);
        const selectedDrvId = getSelectedDriverId(record);

        return (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Select
                size="small"
                value={selectedDrvId ?? undefined}
                onChange={(val) =>
                  setRowDriverMap((prev) => ({ ...prev, [record.trip_id]: val }))
                }
                placeholder={hasEligible ? 'Chọn tài xế thay thế' : 'Chưa có tài xế phù hợp'}
                options={options}
                disabled={options.length === 0 || busyRowId === record.trip_id}
                className="flex-1 min-w-0"
              />
              <Button
                type="primary"
                size="small"
                icon={<UserCheck className="w-3.5 h-3.5" />}
                loading={busyRowId === record.trip_id}
                disabled={!selectedDrvId || !reasonValid}
                onClick={() => handleReassignTripDriver(record)}
                className="bg-emerald-600 hover:bg-emerald-500 rounded-lg flex items-center gap-1 shrink-0"
              >
                Đổi tài xế
              </Button>
            </div>
            {!hasEligible && (
              <div className="text-[11px] text-amber-700">
                Hiện không có tài xế rảnh đủ hạng bằng lái phù hợp cho chuyến này.
              </div>
            )}
          </div>
        );
      }
    }
  ];

  const remainingCount = isDispatcher ? activeOrders.length : activeTrips.length;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={980}
      destroyOnHidden
      title={
        <div className="flex items-center justify-between pr-8 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                canLock
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-amber-50 text-amber-600'
              }`}
            >
              {canLock ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 leading-tight">
                {canLock
                  ? 'Sẵn sàng khóa tài khoản nhân viên'
                  : isDispatcher
                    ? 'Xử lý đơn hàng đang phụ trách trước khi khóa tài khoản'
                    : 'Xử lý chuyến vận đơn đang di chuyển trước khi khóa tài khoản'}
              </h2>
              {account && (
                <p className="text-xs text-slate-500 mt-0.5 font-normal">
                  Nhân viên: <span className="font-semibold text-slate-700">{account.full_name}</span>{' '}
                  <span className="font-mono">(@{account.username})</span> ·{' '}
                  {isDispatcher ? 'Điều phối viên' : 'Tài xế'}
                </p>
              )}
            </div>
          </div>

          {account && (
            <Button
              size="small"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => onRefreshCheck(account.id)}
              loading={loading}
              className="rounded-lg flex items-center gap-1"
            >
              Kiểm tra lại
            </Button>
          )}
        </div>
      }
      footer={
        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <div className="text-xs text-slate-500">
            {canLock ? (
              <span className="text-emerald-700 font-medium">
                Không còn đơn hàng / chuyến vận đơn nào đang hoạt động.
              </span>
            ) : (
              <span className="text-amber-700 font-medium">
                Còn {remainingCount}{' '}
                {isDispatcher ? 'đơn hàng đang xử lý' : 'chuyến vận đơn chưa hoàn tất'} cần bàn giao.
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={onClose} className="rounded-xl">
              Đóng
            </Button>
            <Tooltip
              title={
                canLock
                  ? 'Khóa tài khoản nhân viên ngay lập tức'
                  : 'Cần xử lý hết đơn hàng / chuyến vận đơn đang hoạt động trước khi khóa'
              }
            >
              <span>
                <Button
                  type="primary"
                  danger
                  icon={<Lock className="w-4 h-4" />}
                  disabled={!canLock || loading}
                  loading={locking}
                  onClick={() => account && onConfirmLock(account)}
                  className="rounded-xl font-semibold flex items-center gap-1.5"
                >
                  Khóa tài khoản
                </Button>
              </span>
            </Tooltip>
          </div>
        </div>
      }
    >
      {loading && !lockCheckData ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
          <Spin size="large" />
          <span className="text-sm">Đang kiểm tra đơn hàng và chuyến vận đơn đang hoạt động...</span>
        </div>
      ) : canLock ? (
        <div className="py-4 space-y-3">
          <Alert
            type="success"
            showIcon
            title="Đã đủ điều kiện khóa tài khoản"
            description={
              account
                ? `Tài khoản ${account.full_name} (@${account.username}) hiện không còn ${
                    isDispatcher ? 'đơn hàng đang xử lý' : 'chuyến vận đơn đang thực hiện'
                  } nào. Bạn có thể nhấn "Khóa tài khoản" bên dưới để hoàn tất.`
                : 'Tài khoản hiện không có hoạt động nào cần bàn giao.'
            }
          />
          <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-200">
            Sau khi khóa, tài khoản sẽ không thể đăng nhập vào hệ thống và sẽ bị ngắt phiên hiện tại
            cho tới khi Quản lý mở khóa lại.
          </div>
        </div>
      ) : (
        <div className="space-y-4 pt-2">
          <Alert
            type="warning"
            showIcon
            title={
              isDispatcher
                ? `Điều phối viên đang xử lý ${activeOrders.length} đơn hàng chưa hoàn tất`
                : `Tài xế đang thực hiện ${activeTrips.length} chuyến vận đơn chưa hoàn tất`
            }
            description={
              isDispatcher
                ? 'Không thể khóa tài khoản khi vẫn còn đơn hàng đang phụ trách. Vui lòng chuyển giao toàn bộ đơn sang điều phối viên khác trong bảng dưới đây.'
                : 'Không thể khóa tài khoản khi tài xế vẫn đang gắn với chuyến vận đơn chưa hoàn tất. Vui lòng điều chuyển tài xế thay thế cho từng chuyến hoặc chờ hoàn thành chuyến.'
            }
          />

          {/* Lý do bàn giao */}
          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Lý do bàn giao <span className="text-red-500">*</span>{' '}
              <span className="font-normal text-slate-400">(ghi vào nhật ký hệ thống & gửi thông báo)</span>
            </label>
            <Input
              value={reason}
              onChange={(e) => setCustomReason(e.target.value)}
              maxLength={250}
              placeholder="Nhập lý do chuyển giao (tối thiểu 5 ký tự)..."
              status={reason && !reasonValid ? 'error' : undefined}
              className="rounded-lg"
            />
            {reason && !reasonValid && (
              <div className="text-[11px] text-red-500">Lý do cần tối thiểu 5 ký tự.</div>
            )}
          </div>

          {/* Thanh chuyển nhanh toàn bộ đơn (chỉ cho Điều phối viên) */}
          {isDispatcher && (
            replacementDispatchers.length === 0 ? (
              <Alert
                type="error"
                showIcon
                title="Không có điều phối viên thay thế khả dụng"
                description="Hiện không còn điều phối viên nào ở trạng thái Hoạt động để nhận bàn giao đơn. Vui lòng mở khóa hoặc tạo thêm điều phối viên khác trước."
              />
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-blue-50/70 border border-blue-200 rounded-xl p-3.5">
                <div className="flex items-center gap-2 text-xs text-blue-900 font-semibold">
                  <Package className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>Chuyển nhanh toàn bộ {activeOrders.length} đơn sang:</span>
                </div>
                <div className="flex items-center gap-2 flex-1 sm:max-w-md">
                  <Select
                    value={bulkDispatcherId ?? undefined}
                    onChange={(val) => setSelectedBulkDispatcherId(val)}
                    options={dispatcherOptions}
                    placeholder="Chọn điều phối viên"
                    disabled={bulkSubmitting}
                    className="flex-1 min-w-0"
                  />
                  <Button
                    type="primary"
                    loading={bulkSubmitting}
                    disabled={!bulkDispatcherId || !reasonValid || Boolean(busyRowId)}
                    onClick={handleReassignAllOrders}
                    className="bg-blue-600 hover:bg-blue-500 rounded-lg font-semibold shrink-0"
                  >
                    Chuyển tất cả
                  </Button>
                </div>
              </div>
            )
          )}

          {/* Bảng danh sách công việc đang hoạt động cần xử lý */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            {isDispatcher ? (
              <Table
                columns={orderColumns}
                dataSource={activeOrders}
                rowKey="id"
                size="small"
                loading={loading}
                pagination={activeOrders.length > 6 ? { pageSize: 6 } : false}
                scroll={{ x: 760 }}
              />
            ) : (
              <Table
                columns={tripColumns}
                dataSource={activeTrips}
                rowKey="trip_id"
                size="small"
                loading={loading}
                pagination={activeTrips.length > 6 ? { pageSize: 6 } : false}
                scroll={{ x: 820 }}
              />
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
