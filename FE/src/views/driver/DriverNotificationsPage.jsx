"use client";
import React, { useState, useEffect, useCallback } from "react";
import { Button, App, Spin, Empty, Modal } from "antd";
import {
  Bell,
  CheckCheck,
  Clock,
  ArrowRight,
  Calendar,
  Truck,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  DollarSign
} from "lucide-react";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import "dayjs/locale/vi";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { driverApi } from "../../api/driverApi";

dayjs.extend(relativeTime);
dayjs.locale("vi");

const darkModalStyles = {
  content: {
    backgroundColor: "#0f172a",
    border: "1px solid #334155",
    borderRadius: "1.5rem",
    color: "#f8fafc",
    padding: "1.25rem",
  },
  header: {
    backgroundColor: "transparent",
    borderBottom: "1px solid #1e293b",
    paddingBottom: "0.75rem",
    marginBottom: "0.75rem",
  },
};

const getTripNotifHref = (notif) => {
  if (notif?.target_id) return `/driver/trips?tripId=${notif.target_id}`;
  const matchedCode = String(notif?.message || "").match(/TRIP-[A-Z0-9-]+/i)?.[0];
  return matchedCode ? `/driver/trips?tripCode=${encodeURIComponent(matchedCode)}` : "/driver/trips";
};

export default function DriverNotificationsPage() {
  const { message } = App.useApp();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState([]);
  const [markingAll, setMarkingAll] = useState(false);

  // States xem chi tiết phiên đồng bộ ngoại tuyến
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [loadingSyncDetail, setLoadingSyncDetail] = useState(false);
  const [selectedSyncLog, setSelectedSyncLog] = useState(null);
  const [selectedNotif, setSelectedNotif] = useState(null);

  const fetchNotifications = useCallback(async () => {
    try {
      setLoading(true);
      const res = await driverApi.getDriverNotifications();
      setNotifications(res?.notifications || []);
    } catch (err) {
      console.error("fetchNotifications error:", err);
      message.error(err.message || "Không thể tải danh sách thông báo");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchNotifications();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchNotifications]);

  const handleMarkRead = async (id) => {
    let previousReadTime = null;
    // Optimistic update ngay lập tức trên UI
    setNotifications((prev) =>
      prev.map((n) => {
        if (n.id === id) {
          previousReadTime = n.read_time ?? null;
          return { ...n, read_time: new Date().toISOString() };
        }
        return n;
      })
    );
    try {
      await driverApi.markNotificationRead(id);
    } catch (err) {
      console.error("markNotificationRead error:", err);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read_time: previousReadTime } : n))
      );
      message.error(err?.message || "Không thể đánh dấu đã đọc thông báo");
    }
  };

  const handleMarkAllRead = async () => {
    try {
      setMarkingAll(true);
      await driverApi.markAllNotificationsRead();
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, read_time: new Date().toISOString() }))
      );
      message.success("Đã đánh dấu tất cả thông báo là đã đọc!");
    } catch (err) {
      console.error("markAllNotificationsRead error:", err);
      message.error(err.message || "Thao tác thất bại");
    } finally {
      setMarkingAll(false);
    }
  };

  const handleOpenSyncModal = async (notif) => {
    setSelectedNotif(notif);
    setSelectedSyncLog(null);
    setSyncModalOpen(true);

    if (!notif.read_time) {
      handleMarkRead(notif.id);
    }

    if (notif.target_id) {
      try {
        setLoadingSyncDetail(true);
        const res = await driverApi.getSyncLogDetail(notif.target_id);
        setSelectedSyncLog(res?.log || null);
      } catch (err) {
        console.error("getSyncLogDetail error:", err);
      } finally {
        setLoadingSyncDetail(false);
      }
    }
  };

  const getNotificationIcon = (targetType) => {
    switch (targetType) {
      case "TRIP":
        return <Truck size={18} className="text-blue-400" />;
      case "SHIFT":
      case "DRIVER_SHIFT":
        return <Calendar size={18} className="text-emerald-400" />;
      case "OFFLINE_SYNC":
      case "SYNC":
        return <RefreshCw size={18} className="text-cyan-400" />;
      case "ORDER":
        return <ArrowRight size={18} className="text-indigo-400" />;
      case "INCIDENT":
        return <AlertCircle size={18} className="text-amber-400" />;
      case "EXTRA_FEE":
        return <DollarSign size={18} className="text-emerald-400" />;
      default:
        return <Bell size={18} className="text-amber-400" />;
    }
  };

  const unreadCount = notifications.filter((n) => !n.read_time).length;

  return (
    <div className="p-4 max-w-md mx-auto text-slate-100 min-h-screen">
      {/* Header */}
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2">
            <Bell className="text-blue-500" size={24} /> Thông báo
          </h1>
          <p className="text-xs text-slate-400">Cập nhật chuyến xe, ca làm &amp; đồng bộ ngoại tuyến</p>
        </div>
        {unreadCount > 0 && (
          <button
            disabled={markingAll}
            onClick={handleMarkAllRead}
            className="text-xs bg-blue-600/30 hover:bg-blue-600/50 border border-blue-500/50 text-blue-200 hover:text-white px-2.5 py-1 rounded-xl font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
          >
            <CheckCheck size={14} className="text-blue-300" />
            <span>{markingAll ? "Đang xử lý..." : "Đã đọc hết"}</span>
          </button>
        )}
      </div>

      {/* Notifications List */}
      {loading ? (
        <div className="text-center py-12">
          <Spin size="large" />
        </div>
      ): notifications.length === 0 ? (
        <div className="bg-slate-800/40 border border-slate-800 rounded-3xl p-8 text-center mt-6">
          <Empty description={<span className="text-slate-400 text-xs">Bạn chưa có thông báo nào</span>} />
        </div>
      ): (
        <div className="space-y-3">
          {notifications.map((notif) => {
            const isRead = !!notif.read_time;
            const timeAgo = dayjs(notif.created_time).fromNow();
            const isSyncNotif = notif.target_type === "OFFLINE_SYNC" || notif.target_type === "SYNC";
            const isShiftNotif = notif.target_type === "SHIFT" || notif.target_type === "DRIVER_SHIFT";

            return (
              <div
                key={notif.id}
                onClick={() => {
                  if (!isRead) handleMarkRead(notif.id);
                  if (isSyncNotif) handleOpenSyncModal(notif);
                  else if (notif.target_type === "TRIP") router.push(getTripNotifHref(notif));
                  else if (isShiftNotif) router.push("/driver/shifts");
                }}
                className={`p-4 rounded-2xl border transition-all cursor-pointer relative overflow-hidden ${
                  isRead
                    ? "bg-slate-900/60 border-slate-800 text-slate-400 opacity-75 hover:opacity-100"
                    : isSyncNotif
                    ? "bg-gradient-to-r from-slate-800 to-slate-800/90 border-cyan-500/60 shadow-lg shadow-cyan-500/10 text-white hover:border-cyan-400 ring-1 ring-cyan-500/20"
                    : "bg-gradient-to-r from-slate-800 to-slate-800/90 border-blue-500/60 shadow-lg shadow-blue-500/10 text-white hover:border-blue-400 ring-1 ring-blue-500/20"
                }`}
              >
                {/* Dải màu đánh dấu bên trái cho thông báo chưa đọc */}
                {!isRead && (
                  <div
                    className={`absolute left-0 top-0 bottom-0 w-1.5 ${
                      isSyncNotif ? "bg-cyan-400" : "bg-blue-500"
                    }`}
                  />
                )}

                <div className="flex items-start gap-3 pl-1">
                  <div
                    className={`p-2.5 rounded-xl transition-colors ${
                      isRead
                        ? "bg-slate-800 text-slate-500"
                        : isSyncNotif
                        ? "bg-cyan-600/20 text-cyan-400"
                        : "bg-blue-600/20 text-blue-400"
                    }`}
                  >
                    {getNotificationIcon(notif.target_type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[10px] uppercase tracking-wider font-extrabold ${
                            isRead
                              ? "text-slate-500"
                              : isSyncNotif
                              ? "text-cyan-300"
                              : "text-blue-300"
                          }`}
                        >
                          {notif.target_type === "OFFLINE_SYNC" || notif.target_type === "SYNC"
                            ? "ĐỒNG BỘ NGOẠI TUYẾN"
                            : notif.target_type === "TRIP"
                              ? "CHUYẾN XE"
                              : notif.target_type === "INCIDENT"
                                ? "SỰ CỐ"
                                : notif.target_type === "EXTRA_FEE"
                                  ? "PHỤ PHÍ"
                                  : notif.target_type === "SHIFT" || notif.target_type === "DRIVER_SHIFT"
                                  ? "CA LÀM VIỆC"
                                  : notif.target_type === "ORDER"
                                    ? "ĐƠN HÀNG"
                                    : "HỆ THỐNG"}
                        </span>
                        {!isRead && (
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded-full font-bold border ${
                              isSyncNotif
                                ? "bg-cyan-500/20 text-cyan-300 border-cyan-400/30"
                                : "bg-blue-500/20 text-blue-300 border-blue-400/30"
                            }`}
                          >
                            MỚI
                          </span>
                        )}
                      </div>
                      {!isRead && (
                        <span
                          className={`w-2.5 h-2.5 rounded-full shadow-[0_0_8px_rgba(96,165,250,0.8)] animate-pulse shrink-0 ${
                            isSyncNotif ? "bg-cyan-400" : "bg-blue-400"
                          }`}
                        />
                      )}
                    </div>
                    <p
                      className={`text-xs leading-relaxed mb-2 ${
                        isRead ? "font-normal text-slate-300" : "font-bold text-white"
                      }`}
                    >
                      {String(notif.message || "").replace(/^(?:\[(?:MSG\d+|ORDER:\d+|TRIP:\d+|STOP:\d+|SHIFT:\d+)\]\s*)+/g, "")}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="flex items-center gap-1">
                        <Clock
                          size={12}
                          className={
                            isRead
                              ? "text-slate-500"
                              : isSyncNotif
                              ? "text-cyan-400"
                              : "text-blue-400"
                          }
                        />{" "}
                        {timeAgo}
                      </span>
                      {notif.target_type === "TRIP" && (
                        <Link
                          href={getTripNotifHref(notif)}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isRead) handleMarkRead(notif.id);
                          }}
                          className="text-blue-400 hover:text-blue-300 font-bold flex items-center gap-1"
                        >
                          Xem chuyến <ArrowRight size={12} />
                        </Link>
                      )}
                      {isShiftNotif && (
                        <Link
                          href="/driver/shifts"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isRead) handleMarkRead(notif.id);
                          }}
                          className="text-emerald-400 hover:text-emerald-300 font-bold flex items-center gap-1"
                        >
                          Xem lịch ca <ArrowRight size={12} />
                        </Link>
                      )}
                      {isSyncNotif && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenSyncModal(notif);
                          }}
                          className="text-cyan-400 hover:text-cyan-300 font-bold flex items-center gap-1 cursor-pointer bg-cyan-950/50 hover:bg-cyan-900/60 px-2.5 py-1 rounded-xl border border-cyan-500/40 text-xs transition-colors shadow-xs"
                        >
                          Xem chi tiết các thao tác <ArrowRight size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL CHI TIẾT CÁC HÀNH ĐỘNG ĐÃ ĐỒNG BỘ TỪ DATABASE */}
      <Modal
        open={syncModalOpen}
        onCancel={() => setSyncModalOpen(false)}
        styles={darkModalStyles}
        footer={[
          <Button
            key="close"
            type="primary"
            onClick={() => setSyncModalOpen(false)}
            className="!bg-blue-600 hover:!bg-blue-500 !border-none !rounded-xl !font-bold !px-5"
          >
            Đóng
          </Button>
        ]}
        centered
        width="95%"
        style={{ maxWidth: 520 }}
        title={
          <div className="flex items-center gap-2 text-white font-bold text-base">
            <RefreshCw size={18} className="text-cyan-400" />
            <span>Chi tiết phiên đồng bộ ngoại tuyến</span>
          </div>
        }
      >
        {loadingSyncDetail ? (
          <div className="py-12 text-center">
            <Spin size="large" />
            <p className="text-xs text-slate-400 mt-2">Đang tải dữ liệu kiểm tra từ máy chủ...</p>
          </div>
        ) : selectedSyncLog ? (
          <div className="py-2 text-xs space-y-3 max-h-[65vh] overflow-y-auto pr-1">
            {/* Tóm tắt */}
            <div className="bg-slate-800/80 border border-slate-700/80 rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-200">Trạng thái đồng bộ:</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full font-black text-[11px] ${
                    (selectedSyncLog.changes?.failedCount || 0) === 0
                      ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/40"
                      : "bg-amber-500/15 text-amber-300 border border-amber-500/40"
                  }`}
                >
                  {(selectedSyncLog.changes?.failedCount || 0) === 0 ? "Thành công 100%" : "Có thao tác cần lưu ý"}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span>Đã ghi nhận vào Database:</span>
                <span className="font-bold text-emerald-400">
                  {selectedSyncLog.changes?.syncedCount || 0} / {selectedSyncLog.changes?.totalCount || 0} thao tác
                </span>
              </div>
              {selectedSyncLog.changes?.failedCount > 0 && (
                <div className="flex items-center justify-between text-rose-400">
                  <span>Thao tác thất bại / Bị từ chối:</span>
                  <span className="font-bold">{selectedSyncLog.changes?.failedCount}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-slate-400 text-[11px] pt-2 border-t border-slate-700/80">
                <span>Thời gian máy chủ xác nhận:</span>
                <span className="font-medium text-slate-200 font-mono">
                  {dayjs(selectedSyncLog.created_time).format("HH:mm:ss - DD/MM/YYYY")}
                </span>
              </div>
            </div>

            {/* Danh sách chi tiết các hành động được ghi nhận */}
            <div>
              <div className="text-xs font-bold text-slate-200 mb-2 flex items-center justify-between">
                <span>DANH SÁCH THAO TÁC ĐÃ GHI NHẬN:</span>
                <span className="text-[10px] text-slate-400 font-normal">Nguồn: Database BE</span>
              </div>

              <div className="space-y-2">
                {(selectedSyncLog.changes?.items || []).map((item, idx) => {
                  const isSuccess = item.status === "SUCCESS";
                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-2xl border transition-all ${
                        isSuccess
                          ? "bg-slate-800/80 border-slate-700/80 hover:border-slate-600"
                          : "bg-rose-950/35 border-rose-500/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2">
                          {isSuccess ? (
                            <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                          ) : (
                            <AlertCircle size={16} className="text-rose-400 shrink-0" />
                          )}
                          <span className="font-bold text-slate-100 text-xs">
                            {item.description || item.type}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                            isSuccess
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                              : "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                          }`}
                        >
                          {isSuccess ? "THÀNH CÔNG" : "LỖI"}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 pl-6">
                        <span>
                          Mã: <code className="text-[10px] bg-slate-900 border border-slate-700 px-1.5 py-0.5 rounded text-blue-300 font-mono">{item.type}</code>
                        </span>
                        {item.clientTime && (
                          <span>
                            Giờ bấm trên máy: <b className="text-slate-200 font-mono">{dayjs(item.clientTime).format("HH:mm:ss")}</b>
                          </span>
                        )}
                        {item.syncedAt && (
                          <span>
                            Giờ vào DB: <b className="text-slate-200 font-mono">{dayjs(item.syncedAt).format("HH:mm:ss")}</b>
                          </span>
                        )}
                      </div>

                      {item.error && (
                        <div className="mt-2 ml-6 p-2 bg-rose-950/60 border border-rose-500/40 rounded-xl text-rose-200 text-[11px]">
                          <b>Nguyên nhân lỗi:</b> {item.error}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-6 text-center text-slate-300 text-xs">
            <p>{selectedNotif?.message}</p>
            <p className="text-[11px] text-slate-400 mt-2 italic">Phiên đồng bộ đã được ghi nhận tự động vào cơ sở dữ liệu.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
