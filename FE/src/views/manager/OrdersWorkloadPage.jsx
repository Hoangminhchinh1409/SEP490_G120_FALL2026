"use client";
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { message, Spin, Tag, Input, Select, Tooltip } from 'antd';
import { managerApi } from '../../api/managerApi';
import { getOrderStatusLabel, getOrderStatusColor } from '../../utils/orderStatusLabels';
import DispatcherLoadSection from './ordersWorkload/DispatcherLoadSection';
import ReassignOrderModal from './ordersWorkload/ReassignOrderModal';
import OrderDetailReadOnlyModal from './ordersWorkload/OrderDetailReadOnlyModal';
import FlagChips from './ordersWorkload/FlagChips';
import ExportDeliveredOrdersModal from './ordersWorkload/ExportDeliveredOrdersModal';
import AccountingUploadModal from './ordersWorkload/AccountingUploadModal';
import { ACCOUNTING_STATE_META, ACCOUNTING_STATE_ORDER, formatShortVnd, formatVnd } from '../../utils/accountingStatus';
import { useAuth } from '../../providers/AuthProvider';
import {
  FLAG_META,
  REASSIGN_REASON_MIN_LENGTH,
  ageTone,
  orderSeverity,
  rankReassignCandidates,
  resolveDispatcherLoadLevel
} from './ordersWorkload/workloadUi';

const VIEW_TABS = [
  { key: 'FLAGGED', label: 'Bị gắn cờ' },
  { key: 'ACTIVE', label: 'Đang xử lý' },
  { key: 'DELIVERED', label: 'Đã giao · kế toán' },
  { key: 'ALL', label: 'Tất cả' }
];

// Lọc theo kế toán: OUTSTANDING = đã nghiệm thu nhưng chưa thu đủ (chờ thu + thu một phần)
const OUTSTANDING_STATES = ['AWAITING_PAYMENT', 'PARTIAL'];
const ACCOUNTING_FILTERS = [
  { value: 'OUTSTANDING', label: 'Còn phải thu' },
  ...ACCOUNTING_STATE_ORDER.map((k) => ({ value: k, label: ACCOUNTING_STATE_META[k].short }))
];
const matchAccountingFilter = (o, filter) => {
  if (!filter) return true;
  const state = o.accounting?.state;
  return filter === 'OUTSTANDING' ? OUTSTANDING_STATES.includes(state) : state === filter;
};

function AccountingCell({ accounting }) {
  if (!accounting) return <span className="text-on-surface-variant">—</span>;
  const meta = ACCOUNTING_STATE_META[accounting.state] || ACCOUNTING_STATE_META.UNCONFIRMED;
  return (
    <div>
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${meta.tone}`}>
        <span className="material-symbols-outlined text-[13px]">{meta.icon}</span>
        {meta.short}
      </span>
      {accounting.outstanding > 0 && (
        <div className="text-[10px] text-red-700 font-semibold mt-0.5">Còn {formatVnd(accounting.outstanding)}</div>
      )}
      {accounting.state === 'PAID' && accounting.paid_amount ? (
        <div className="text-[10px] text-on-surface-variant mt-0.5">{formatVnd(accounting.paid_amount)}</div>
      ) : null}
    </div>
  );
}

const formatClock = (date) =>
  date ? new Date(date).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '';

function KpiCard({ icon, label, value, hint, tone, active, onClick }) {
  const tones = {
    primary: 'text-primary bg-primary/10',
    error: 'text-error bg-error/10',
    rose: 'text-rose-700 bg-rose-50',
    amber: 'text-amber-700 bg-amber-50',
    emerald: 'text-emerald-700 bg-emerald-50'
  };
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left flex items-center gap-3 p-4 rounded-2xl border bg-surface-container-lowest shadow-sm transition-all ${
        onClick ? 'cursor-pointer hover:border-primary/40' : ''
      } ${active ? 'border-primary ring-2 ring-primary/15' : 'border-outline-variant/30'}`}
    >
      <span className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${tones[tone] || tones.primary}`}>
        <span className="material-symbols-outlined text-[22px]">{icon}</span>
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] font-semibold text-on-surface-variant">{label}</span>
        <span className="block text-2xl font-black text-primary leading-tight">{value}</span>
        {hint && <span className="block text-[10px] text-on-surface-variant truncate">{hint}</span>}
      </span>
    </Comp>
  );
}

export default function OrdersWorkloadPage() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [workload, setWorkload] = useState({ orders: [], dispatchers: [], settings: {}, summary: {} });
  const [updatedAt, setUpdatedAt] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [accountingOpen, setAccountingOpen] = useState(false);
  const { user } = useAuth();

  // Bộ lọc
  const [viewTab, setViewTab] = useState('FLAGGED');
  const [searchText, setSearchText] = useState('');
  const [flagFilter, setFlagFilter] = useState(null);
  const [dispatcherFilter, setDispatcherFilter] = useState(null);
  const [accountingFilter, setAccountingFilter] = useState(null);

  // Điều chuyển: chỉ một luồng duy nhất — nút "Chuyển" trên dòng → modal
  const [reassignOrder, setReassignOrder] = useState(null);
  const [targetDispatcherId, setTargetDispatcherId] = useState(null);
  const [reassignReason, setReassignReason] = useState('');
  const [reassigning, setReassigning] = useState(false);

  // Xem chi tiết (chỉ đọc)
  const [detailOrder, setDetailOrder] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [orderDetail, setOrderDetail] = useState(null);
  const detailRequestRef = useRef(0);

  const applyWorkload = useCallback((data) => {
    setWorkload({
      orders: data?.orders || [],
      dispatchers: data?.dispatchers || [],
      settings: data?.settings || {},
      summary: data?.summary || {}
    });
    setUpdatedAt(data?.generated_at || new Date());
  }, []);

  const reportLoadError = (error) => {
    console.error('Lỗi khi tải dữ liệu khối lượng đơn:', error);
    message.error(error?.message || 'Không thể tải dữ liệu khối lượng đơn.');
  };

  // Làm mới không xóa bảng (không nháy spinner toàn trang), chỉ làm mờ nhẹ
  const refreshWorkload = useCallback(async () => {
    setRefreshing(true);
    try {
      applyWorkload(await managerApi.getOrders());
    } catch (error) {
      reportLoadError(error);
    } finally {
      setRefreshing(false);
    }
  }, [applyWorkload]);

  useEffect(() => {
    let ignore = false;
    managerApi
      .getOrders()
      .then((data) => { if (!ignore) applyWorkload(data); })
      .catch((error) => { if (!ignore) reportLoadError(error); })
      .finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [applyWorkload]);

  const { orders, dispatchers, settings, summary } = workload;

  const counts = useMemo(() => {
    const scoped = dispatcherFilter
      ? orders.filter((o) => Number(o.responsible_dispatcher_id) === Number(dispatcherFilter))
      : orders;
    return {
      FLAGGED: scoped.filter((o) => o.is_flagged).length,
      ACTIVE: scoped.filter((o) => o.is_active).length,
      DELIVERED: scoped.filter((o) => o.accounting).length,
      ALL: scoped.length
    };
  }, [orders, dispatcherFilter]);

  const displayedOrders = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return orders
      .filter((o) => {
        if (viewTab === 'FLAGGED' && !o.is_flagged) return false;
        if (viewTab === 'ACTIVE' && !o.is_active) return false;
        if (viewTab === 'DELIVERED' && !o.accounting) return false;
        if (!matchAccountingFilter(o, accountingFilter)) return false;
        if (dispatcherFilter && Number(o.responsible_dispatcher_id) !== Number(dispatcherFilter)) return false;
        if (flagFilter && !(o.flag_types || []).includes(flagFilter)) return false;
        if (!q) return true;
        return [o.order_code, o.dispatcher_name, o.flag_reason, getOrderStatusLabel(o.status)]
          .some((v) => String(v || '').toLowerCase().includes(q));
      })
      .sort(
        (a, b) =>
          Number(b.is_flagged) - Number(a.is_flagged) ||
          orderSeverity(b) - orderSeverity(a) ||
          (b.age_hours || 0) - (a.age_hours || 0)
      );
  }, [orders, viewTab, dispatcherFilter, flagFilter, accountingFilter, searchText]);

  // Số đơn theo trạng thái kế toán trong danh sách đang xem (tab Đã giao)
  const accountingCounts = useMemo(() => {
    const scoped = orders.filter(
      (o) => o.accounting && (!dispatcherFilter || Number(o.responsible_dispatcher_id) === Number(dispatcherFilter))
    );
    const byState = Object.fromEntries(ACCOUNTING_STATE_ORDER.map((k) => [k, 0]));
    scoped.forEach((o) => { byState[o.accounting.state] = (byState[o.accounting.state] || 0) + 1; });
    return byState;
  }, [orders, dispatcherFilter]);

  const selectedDispatcher = dispatchers.find((d) => Number(d.id) === Number(dispatcherFilter));
  const hasFilters = Boolean(searchText.trim() || flagFilter || dispatcherFilter || accountingFilter);

  const clearFilters = () => {
    setSearchText('');
    setFlagFilter(null);
    setDispatcherFilter(null);
    setAccountingFilter(null);
  };

  // ---- Điều chuyển ----
  const openReassign = (order) => {
    const suggested = rankReassignCandidates(dispatchers, order.responsible_dispatcher_id)[0];
    setTargetDispatcherId(suggested?.id ?? null); // luôn gợi ý lại theo đúng đơn đang mở
    setReassignReason(order.dispatcher_inactive ? 'ĐPV phụ trách nghỉ / bị khóa' : '');
    setReassignOrder(order);
  };

  const closeReassign = () => {
    if (reassigning) return;
    setReassignOrder(null);
    setReassignReason('');
  };

  const submitReassign = async () => {
    if (!reassignOrder || !targetDispatcherId) return;
    const reason = reassignReason.trim();
    if (reason.length < REASSIGN_REASON_MIN_LENGTH) {
      message.warning(`Vui lòng nhập lý do điều chuyển (tối thiểu ${REASSIGN_REASON_MIN_LENGTH} ký tự).`);
      return;
    }
    try {
      setReassigning(true);
      const res = await managerApi.reassignOrder(reassignOrder.id, Number(targetDispatcherId), reason);
      message.success(res?.message || `Đã điều chuyển đơn ${reassignOrder.order_code} thành công.`);
      setReassignOrder(null);
      setReassignReason('');
      refreshWorkload();
    } catch (error) {
      console.error('Lỗi khi điều chuyển đơn:', error);
      message.error(error?.message || 'Lỗi khi điều chuyển đơn hàng');
    } finally {
      setReassigning(false);
    }
  };

  // ---- Xem chi tiết ----
  const openDetail = async (order) => {
    const requestId = ++detailRequestRef.current;
    setOrderDetail(null); // tránh hiện tiêu đề / dữ liệu của đơn trước
    setDetailOrder(order);
    setDetailLoading(true);
    try {
      const detail = await managerApi.getOrderDetail(order.id);
      if (requestId === detailRequestRef.current) setOrderDetail(detail);
    } catch (error) {
      console.error('Lỗi xem chi tiết đơn:', error);
      if (requestId === detailRequestRef.current) {
        message.error('Không thể tải chi tiết đơn hàng.');
        setDetailOrder(null);
      }
    } finally {
      if (requestId === detailRequestRef.current) setDetailLoading(false);
    }
  };

  const emptyState = (() => {
    if (hasFilters) {
      return {
        icon: 'search_off',
        tone: 'text-outline',
        title: 'Không có đơn nào khớp bộ lọc',
        text: 'Thử bỏ bớt điều kiện lọc hoặc đổi từ khóa tìm kiếm.'
      };
    }
    if (viewTab === 'FLAGGED') {
      return {
        icon: 'verified',
        tone: 'text-emerald-600',
        title: 'Không có đơn hàng nào bị gắn cờ',
        text: 'Toàn bộ đơn đang vận hành đúng tiến độ.'
      };
    }
    if (viewTab === 'DELIVERED') {
      return {
        icon: 'receipt_long',
        tone: 'text-outline',
        title: 'Chưa có đơn giao thành công',
        text: 'Đơn giao thành công sẽ hiện ở đây kèm trạng thái kế toán xác nhận.'
      };
    }
    return {
      icon: 'inventory_2',
      tone: 'text-outline',
      title: viewTab === 'ACTIVE' ? 'Không có đơn nào đang xử lý' : 'Chưa có đơn hàng nào',
      text: 'Các đơn hàng mới tạo sẽ tự động hiển thị tại đây.'
    };
  })();

  const waitingHours = settings.waiting_hours || 4;
  const docHours = settings.document_deadline_hours || 24;

  return (
    <div className="flex flex-col w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-surface-container-lowest p-6 rounded-2xl shadow-sm border border-outline-variant/30">
        <div>
          <h1 className="text-2xl lg:text-3xl font-black text-primary tracking-tight">Khối lượng đơn</h1>
          <p className="text-xs text-on-surface-variant mt-1">
            Giám sát tải của từng điều phối viên và điều chuyển đơn ách tắc — gắn cờ khi chờ quá {waitingHours}h
            hoặc quá hạn chứng từ {docHours}h.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {updatedAt && (
            <span className="text-[11px] text-on-surface-variant">Cập nhật lúc {formatClock(updatedAt)}</span>
          )}
          <button
            onClick={() => refreshWorkload()}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-container-low text-primary text-xs font-bold hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait"
            type="button"
          >
            <span className={`material-symbols-outlined text-[16px] ${refreshing ? 'animate-spin' : ''}`}>refresh</span>
            <span>Làm mới</span>
          </button>
          <button
            onClick={() => setExportOpen(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 transition-colors cursor-pointer disabled:opacity-60"
            type="button"
          >
            <span className="material-symbols-outlined text-[16px]">file_download</span>
            <span>Xuất Excel đơn đã giao</span>
          </button>
          <button
            onClick={() => setAccountingOpen(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 rounded-xl border border-emerald-700 text-emerald-800 text-xs font-bold hover:bg-emerald-50 transition-colors cursor-pointer disabled:opacity-60"
            type="button"
          >
            <span className="material-symbols-outlined text-[16px]">upload_file</span>
            <span>Tải file kế toán gửi lại</span>
          </button>
        </div>
      </div>

      {/* KPI — bấm để lọc nhanh */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard
          icon="pending_actions"
          tone="primary"
          label="Đơn đang xử lý"
          value={loading ? '–' : summary.active_count ?? 0}
          active={viewTab === 'ACTIVE' && !flagFilter && !dispatcherFilter}
          onClick={() => { clearFilters(); setViewTab('ACTIVE'); }}
        />
        <KpiCard
          icon="flag"
          tone="error"
          label="Đơn bị gắn cờ"
          value={loading ? '–' : summary.flagged_count ?? 0}
          hint="Cần xử lý / điều chuyển"
          active={viewTab === 'FLAGGED' && !flagFilter && !dispatcherFilter}
          onClick={() => { clearFilters(); setViewTab('FLAGGED'); }}
        />
        <KpiCard
          icon="person_off"
          tone="rose"
          label="Đơn của ĐPV bị khóa"
          value={loading ? '–' : summary.dispatcher_inactive_count ?? 0}
          hint="Không có người xử lý"
          active={flagFilter === 'DISPATCHER_INACTIVE'}
          onClick={() => { clearFilters(); setViewTab('FLAGGED'); setFlagFilter('DISPATCHER_INACTIVE'); }}
        />
        <KpiCard
          icon="warning"
          tone="amber"
          label="ĐPV quá tải"
          value={
            loading
              ? '–'
              : `${
                  summary.overloaded_dispatchers ??
                  dispatchers.filter((d) => resolveDispatcherLoadLevel(d, settings) === 'OVERLOADED').length
                }/${summary.total_dispatchers ?? dispatchers.length}`
          }
          hint={`Từ ${settings.overload_at || 6} đơn đang xử lý trở lên`}
        />
        <KpiCard
          icon="account_balance_wallet"
          tone="emerald"
          label="Còn phải thu"
          value={loading ? '–' : formatShortVnd(summary.accounting?.outstanding_total)}
          hint={
            summary.accounting
              ? `${(summary.accounting.awaiting_count || 0) + (summary.accounting.partial_count || 0)} đơn đã nghiệm thu, chưa thu đủ`
              : 'Theo kế toán xác nhận'
          }
          active={viewTab === 'DELIVERED' && accountingFilter === 'OUTSTANDING'}
          onClick={() => { clearFilters(); setViewTab('DELIVERED'); setAccountingFilter('OUTSTANDING'); }}
        />
      </div>

      <DispatcherLoadSection
        loading={loading}
        dispatchers={dispatchers}
        selectedDispatcherId={dispatcherFilter}
        onSelectDispatcher={setDispatcherFilter}
      />

      {/* Danh sách đơn */}
      <section className="bg-surface-container-lowest rounded-2xl shadow-sm p-6 border border-outline-variant/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" className="inline-flex p-1 rounded-xl bg-surface-container-low">
            {VIEW_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={viewTab === tab.key}
                onClick={() => setViewTab(tab.key)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewTab === tab.key ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-on-surface-variant hover:text-primary'
                }`}
              >
                {tab.label}
                <span
                  className={`ml-1.5 px-1.5 py-0.5 rounded-md text-[10px] ${
                    tab.key === 'FLAGGED' && counts.FLAGGED > 0 ? 'bg-error text-white' : 'bg-surface-container text-on-surface-variant'
                  }`}
                >
                  {counts[tab.key]}
                </span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              allowClear
              size="small"
              placeholder="Loại cờ"
              value={flagFilter}
              onChange={(v) => setFlagFilter(v ?? null)}
              className="w-44 text-xs"
              options={Object.entries(FLAG_META).map(([value, meta]) => ({ value, label: meta.label }))}
            />
            <Select
              allowClear
              size="small"
              placeholder="Kế toán"
              value={accountingFilter}
              onChange={(v) => setAccountingFilter(v ?? null)}
              className="w-40 text-xs"
              options={ACCOUNTING_FILTERS}
            />
            <Input.Search
              allowClear
              placeholder="Tìm mã đơn, ĐPV, lý do..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="w-56 text-xs"
              size="small"
            />
          </div>
        </div>

        {viewTab === 'DELIVERED' && !loading && (
          <div className="flex flex-wrap items-center gap-2">
            {ACCOUNTING_STATE_ORDER.map((k) => {
              const meta = ACCOUNTING_STATE_META[k];
              const active = accountingFilter === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setAccountingFilter(active ? null : k)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${meta.tone} ${
                    active ? 'ring-2 ring-offset-1 ring-primary/30' : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">{meta.icon}</span>
                  {meta.short}
                  <span className="px-1.5 rounded-md bg-white/70">{accountingCounts[k] || 0}</span>
                </button>
              );
            })}
          </div>
        )}

        {(dispatcherFilter || flagFilter || accountingFilter) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-on-surface-variant">Đang lọc:</span>
            {selectedDispatcher && (
              <button
                type="button"
                onClick={() => setDispatcherFilter(null)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold cursor-pointer"
              >
                ĐPV: {selectedDispatcher.full_name}
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            )}
            {flagFilter && (
              <button
                type="button"
                onClick={() => setFlagFilter(null)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold cursor-pointer"
              >
                {FLAG_META[flagFilter]?.label}
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            )}
            {accountingFilter && (
              <button
                type="button"
                onClick={() => setAccountingFilter(null)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold cursor-pointer"
              >
                Kế toán: {ACCOUNTING_FILTERS.find((f) => f.value === accountingFilter)?.label}
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            )}
            <button type="button" onClick={clearFilters} className="text-secondary font-bold hover:underline cursor-pointer">
              Xóa tất cả
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-12 flex justify-center"><Spin /></div>
        ) : displayedOrders.length === 0 ? (
          <div className="py-12 text-center text-on-surface-variant bg-surface-container-low/30 rounded-2xl border border-dashed border-surface-container">
            <span className={`material-symbols-outlined text-4xl mb-1 ${emptyState.tone}`}>{emptyState.icon}</span>
            <p className="font-bold text-sm text-primary">{emptyState.title}</p>
            <p className="text-xs text-on-surface-variant mt-1">{emptyState.text}</p>
          </div>
        ) : (
          <div className={`overflow-x-auto transition-opacity ${refreshing ? 'opacity-60' : ''}`}>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low text-on-surface-variant uppercase text-[11px] font-bold tracking-wider border-b border-surface-container">
                  <th className="py-3 px-4">Đơn</th>
                  <th className="py-3 px-4">Điều phối</th>
                  <th className="py-3 px-4">Vấn đề</th>
                  <th className="py-3 px-4">Kế toán</th>
                  <th className="py-3 px-4">Đã ở trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container text-xs">
                {displayedOrders.map((o) => (
                  <tr
                    key={o.id}
                    className={`transition-colors hover:bg-surface-container-low/60 ${
                      o.is_flagged ? 'border-l-4 border-l-error/60' : 'border-l-4 border-l-transparent'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold text-primary">{o.order_code || `NEX-${o.id}`}</div>
                      <Tag color={getOrderStatusColor(o.status)} className="mt-1 m-0 text-[10px] font-semibold">
                        {getOrderStatusLabel(o.status)}
                      </Tag>
                    </td>
                    <td className="py-3 px-4 text-on-surface">
                      <div className="font-semibold">{o.dispatcher_name}</div>
                      {o.dispatcher_inactive && (
                        <div className="text-[10px] font-bold text-rose-700">Tài khoản đã khóa</div>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-[280px]">
                      <FlagChips order={o} />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <AccountingCell accounting={o.accounting} />
                    </td>
                    <td className="py-3 px-4">
                      <Tooltip
                        title={
                          o.threshold_hours
                            ? `Ngưỡng ${o.threshold_hours}h · vào trạng thái lúc ${
                                o.status_entered_at ? new Date(o.status_entered_at).toLocaleString('vi-VN') : '—'
                              }`
                            : undefined
                        }
                      >
                        <span className={`inline-flex items-center gap-1 ${ageTone(o)}`}>
                          <span className="material-symbols-outlined text-[14px]">timer</span>
                          {o.age_label || `${Math.floor(o.age_hours || 0)}h`}
                          {o.threshold_hours ? (
                            <span className="font-normal text-on-surface-variant">/ {o.threshold_hours}h</span>
                          ) : null}
                        </span>
                      </Tooltip>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {o.is_active && (
                          <button
                            type="button"
                            onClick={() => openReassign(o)}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                              o.is_flagged
                                ? 'bg-secondary text-on-secondary hover:bg-secondary/90'
                                : 'bg-secondary/10 text-secondary hover:bg-secondary/20'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[15px]">swap_horiz</span>
                            Chuyển
                          </button>
                        )}
                        <Tooltip title="Xem chi tiết đơn">
                          <button
                            type="button"
                            onClick={() => openDetail(o)}
                            aria-label={`Xem chi tiết đơn ${o.order_code}`}
                            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-primary hover:bg-surface-container-low cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-[18px]">visibility</span>
                          </button>
                        </Tooltip>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {viewTab === 'ALL' && (
              <p className="text-[11px] text-on-surface-variant mt-3">
                Đơn đã đóng chỉ hiển thị trong {settings.closed_lookback_days || 30} ngày gần nhất.
              </p>
            )}
          </div>
        )}
      </section>

      <ReassignOrderModal
        order={reassignOrder}
        dispatchers={dispatchers}
        targetId={targetDispatcherId}
        onTargetChange={setTargetDispatcherId}
        reason={reassignReason}
        onReasonChange={setReassignReason}
        submitting={reassigning}
        onSubmit={submitReassign}
        onCancel={closeReassign}
      />

      <AccountingUploadModal open={accountingOpen} onClose={() => setAccountingOpen(false)} onApplied={() => refreshWorkload()} />

      <ExportDeliveredOrdersModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        dispatchers={dispatchers}
        defaultDispatcherId={dispatcherFilter}
        exporterName={user?.full_name || user?.username || ''}
      />

      <OrderDetailReadOnlyModal
        open={Boolean(detailOrder)}
        loading={detailLoading}
        detail={orderDetail}
        fallbackCode={detailOrder?.order_code}
        onClose={() => setDetailOrder(null)}
      />
    </div>
  );
}
