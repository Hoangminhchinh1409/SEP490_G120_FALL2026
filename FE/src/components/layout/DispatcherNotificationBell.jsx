'use client';
import React, { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Popover, Badge, Button, Tag, Empty, Spin } from 'antd';
import { Bell, CheckCheck, FileText, Truck, AlertTriangle, Info } from 'lucide-react';
import { dispatcherApi } from '../../api/dispatcherApi';

const TARGET_META = {
  ORDER: { label: 'Đơn hàng', color: 'blue', href: '/dispatcher/orders', Icon: FileText },
  TRIP: { label: 'Chuyến xe', color: 'purple', href: '/dispatcher/trips', Icon: Truck },
  INCIDENT: { label: 'Sự cố', color: 'red', href: '/dispatcher/trips', Icon: AlertTriangle },
  CLAIM: { label: 'Khiếu nại', color: 'orange', href: '/dispatcher/incidents', Icon: AlertTriangle },
};

const formatNotifTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return 'Vừa xong';
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} giờ trước`;
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
};

export default function DispatcherNotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchNotifications = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) setLoading(true);
      const res = await dispatcherApi.getNotifications(40);
      setNotifications(res.notifications || []);
      setUnreadCount(res.unreadCount || 0);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchNotifications(false);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchNotifications(false);
    }, 15000);

    const handleSync = () => void fetchNotifications(false);
    window.addEventListener('nexlog_orders_updated', handleSync);
    return () => {
      clearInterval(interval);
      window.removeEventListener('nexlog_orders_updated', handleSync);
    };
  }, [fetchNotifications]);

  const handleOpenChange = (nextOpen) => {
    setOpen(nextOpen);
    if (nextOpen) {
      void fetchNotifications(notifications.length === 0);
    }
  };

  const handleClickItem = async (item) => {
    if (!item.read_time) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read_time: new Date().toISOString() } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      dispatcherApi.markNotificationRead(item.id).catch(() => {});
    }
    setOpen(false);
    const key = String(item.target_type || '').trim().toUpperCase();
    const meta = TARGET_META[key];
    if (meta?.href) {
      router.push(meta.href);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return;
    const nowIso = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, read_time: n.read_time || nowIso })));
    setUnreadCount(0);
    await dispatcherApi.markAllNotificationsRead().catch(() => {});
  };

  const popoverContent = (
    <div className="w-[360px] sm:w-[400px] max-w-[90vw]">
      <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <span className="font-bold text-sm text-slate-800">Thông báo điều phối</span>
          {unreadCount > 0 && (
            <Tag color="red" className="m-0 text-[10px] font-bold rounded-full px-2">
              {unreadCount} mới
            </Tag>
          )}
        </div>
        {unreadCount > 0 && (
          <Button
            type="link"
            size="small"
            icon={<CheckCheck size={13} />}
            onClick={handleMarkAllRead}
            className="text-xs font-semibold p-0 h-auto"
          >
            Đọc tất cả
          </Button>
        )}
      </div>

      <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 pr-1">
        {loading ? (
          <div className="py-10 flex justify-center">
            <Spin size="small" />
          </div>
        ) : notifications.length === 0 ? (
          <div className="py-8">
            <Empty description="Chưa có thông báo mới" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          </div>
        ) : (
          notifications.map((item) => {
            const key = String(item.target_type || '').trim().toUpperCase();
            const meta = TARGET_META[key] || { label: 'Hệ thống', color: 'default', Icon: Info };
            const IconComp = meta.Icon;
            const isUnread = !item.read_time;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleClickItem(item)}
                className={`w-full text-left p-2.5 rounded-xl transition-colors cursor-pointer flex items-start gap-2.5 ${
                  isUnread
                    ? 'bg-blue-50/70 hover:bg-blue-50'
                    : 'bg-white hover:bg-slate-50'
                }`}
              >
                <div className="mt-0.5 p-1.5 rounded-lg bg-slate-100 text-slate-600 shrink-0">
                  <IconComp size={14} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <Tag color={meta.color} className="m-0 text-[10px] font-semibold leading-tight">
                      {meta.label}
                    </Tag>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {formatNotifTime(item.created_time)}
                    </span>
                  </div>
                  <p className={`text-xs m-0 leading-snug break-words ${isUnread ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
                    {item.message}
                  </p>
                </div>
                {isUnread && (
                  <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0 mt-2" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <Popover
      content={popoverContent}
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={handleOpenChange}
    >
      <button
        type="button"
        className="relative p-2 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-blue-600 transition-colors cursor-pointer flex items-center justify-center"
        title="Thông báo điều phối"
      >
        <Badge count={unreadCount} size="small" overflowCount={99} offset={[-2, 2]}>
          <Bell className="w-5 h-5" />
        </Badge>
      </button>
    </Popover>
  );
}
