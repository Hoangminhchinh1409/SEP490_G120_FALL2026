"use client";
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Calendar, Bell, AlertTriangle, LogOut, Truck, Sun, Moon } from 'lucide-react';
import { Modal, ConfigProvider, theme, App } from 'antd';
import { driverApi } from '../api/driverApi';
import { useAuth } from '../providers/AuthProvider';
import { getPendingCount } from '../utils/offlineQueue';

const DriverLayout = ({ children }) => {
  const pathname = usePathname();
  const { logout, user } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [driverTheme, setDriverTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem('nexlog_driver_theme') || 'light';
    }
    return 'light';
  });

  const isDark = driverTheme === 'dark';

  const toggleDriverTheme = () => {
    setDriverTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('nexlog_driver_theme', next);
      }
      return next;
    });
  };

  useEffect(() => {
    // Tải số lượng thông báo chưa đọc
    driverApi.getDriverNotifications()
      .then(res => {
        const unread = (res?.notifications || []).filter(n => !n.read_time).length;
        setUnreadCount(unread);
      })
      .catch(() => {});
  }, [pathname]);

  const handleOpenLogoutModal = async () => {
    try {
      const count = await getPendingCount();
      setPendingOfflineCount(count);
    } catch {
      setPendingOfflineCount(0);
    }
    setLogoutModalOpen(true);
  };

  useEffect(() => {
    const onRequestLogout = () => {
      void handleOpenLogoutModal();
    };
    window.addEventListener('nexlog:driver-logout', onRequestLogout);
    return () => window.removeEventListener('nexlog:driver-logout', onRequestLogout);
  }, []);

  const handleConfirmLogout = async () => {
    try {
      setLoggingOut(true);
      await logout();
    } catch (err) {
      console.error("Logout error:", err);
      setLoggingOut(false);
      setLogoutModalOpen(false);
    }
  };

  const navItems = [
    { label: "Trang chủ", href: "/driver", icon: Home },
    { label: "Lịch trình", href: "/driver/trips", icon: Truck },
    { label: "Báo nghỉ", href: "/driver/shifts", icon: Calendar },
    { label: "Thông báo", href: "/driver/notifications", icon: Bell, badge: unreadCount },
    { label: "Sự cố", href: "/driver/incidents", icon: AlertTriangle }
  ];

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: isDark
          ? {
              colorBgElevated: "#0f1d36",
              colorText: "#eaf1ff",
              colorBorder: "#263b63",
              colorBgContainer: "#152544",
              colorPrimary: "#3b82f6",
              borderRadius: 16
            }
          : {
              colorBgElevated: "#ffffff",
              colorText: "#0b1c30",
              colorBorder: "#cbd5e1",
              colorBgContainer: "#ffffff",
              colorPrimary: "#0f2b5c",
              borderRadius: 16
            }
      }}
    >
      <App>
        <div
          data-driver-theme={driverTheme}
          className={`driver-shell min-h-screen font-sans flex flex-col justify-between transition-colors ${
            isDark
              ? "bg-[#060e1f] text-[#eaf1ff] selection:bg-blue-600 selection:text-white"
              : "bg-[#dce5f5] text-[#0b1c30] selection:bg-[#0f2b5c] selection:text-white"
          }`}
        >
      {/* Mobile-first PWA Layout wrapper with Safe Area support */}
      <main
        className={`w-full max-w-xl mx-auto min-h-screen relative shadow-2xl flex flex-col min-w-0 overflow-x-hidden pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] transition-colors ${
          isDark ? "bg-[#081226]" : "bg-[#f4f7ff]"
        }`}
      >
        {/* Top NEXLOG Driver Header */}
        <header
          className={`sticky top-0 z-40 h-14 px-3.5 flex items-center justify-between border-b backdrop-blur-md transition-colors ${
            isDark
              ? "bg-[#0b1730]/95 border-[#1e3358]"
              : "bg-white/95 border-slate-200/80"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logo-icon.webp"
              alt="NEXLOG"
              className="w-7 h-7 rounded-lg object-contain shrink-0"
            />
            <div className="leading-tight min-w-0">
              <div className={`text-xs font-black tracking-tight ${isDark ? "text-white" : "text-[#00163d]"}`}>
                NEXLOG <span className={isDark ? "text-[#afc6ff]" : "text-blue-600"}>DRIVER</span>
              </div>
              <div className={`text-[10px] truncate max-w-[140px] ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                {user?.full_name || user?.username || "Tài xế"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleDriverTheme}
              title={isDark ? "Chuyển sang giao diện Sáng" : "Chuyển sang giao diện Tối"}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                isDark
                  ? "bg-[#152544] border-[#263b63] text-[#afc6ff] hover:bg-[#1c3057]"
                  : "bg-[#eff4ff] border-[#d3e4fe] text-[#00163d] hover:bg-[#dce9ff]"
              }`}
            >
              {isDark ? <Sun size={13} className="text-amber-400" /> : <Moon size={13} className="text-[#0f2b5c]" />}
              <span>{isDark ? "Sáng" : "Tối"}</span>
            </button>
          </div>
        </header>

        {children}

        {/* Global Mobile Bottom Navigation Bar with Safe Area support */}
        <nav
          className={`fixed bottom-0 left-0 right-0 z-50 backdrop-blur-md border-t pb-[env(safe-area-inset-bottom,0px)] transition-colors ${
            isDark
              ? "bg-[#0b1730]/95 border-[#1e3358] shadow-[0_-4px_20px_rgba(0,0,0,0.45)]"
              : "bg-white/95 border-slate-200/90 shadow-[0_-4px_20px_rgba(15,43,92,0.08)]"
          }`}
        >
          <div className="max-w-xl mx-auto flex items-center justify-around h-16 px-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.href === "/driver"
                ? pathname === "/driver"
                : pathname?.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex flex-col items-center justify-center flex-1 h-full py-1 transition-all active:scale-95 touch-manipulation relative ${
                    isActive
                      ? isDark
                        ? "!text-[#afc6ff] font-bold"
                        : "!text-[#0f2b5c] font-bold"
                      : isDark
                      ? "!text-slate-400 hover:!text-slate-200"
                      : "!text-slate-500 hover:!text-[#00163d]"
                  }`}
                >
                  <div className="relative">
                    <Icon
                      size={19}
                      className={
                        isActive
                          ? isDark
                            ? "!text-[#afc6ff] stroke-[2.5]"
                            : "!text-[#0f2b5c] stroke-[2.5]"
                          : isDark
                          ? "!text-slate-400 stroke-2"
                          : "!text-slate-500 stroke-2"
                      }
                    />
                    {item.badge > 0 && (
                      <span className="absolute -top-1 -right-2 bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full min-w-[16px] text-center shadow-sm">
                        {item.badge > 99 ? "99+" : item.badge}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[10px] mt-1 tracking-tight select-none truncate max-w-[65px] ${
                      isActive
                        ? isDark
                          ? "!text-[#afc6ff] font-bold"
                          : "!text-[#0f2b5c] font-bold"
                        : isDark
                        ? "!text-slate-400"
                        : "!text-slate-500"
                    }`}
                  >
                    {item.label}
                  </span>
                  {isActive && (
                    <span
                      className={`absolute bottom-1 w-6 h-0.5 rounded-full ${
                        isDark ? "bg-[#afc6ff]" : "bg-[#0f2b5c]"
                      }`}
                    />
                  )}
                </Link>
              );
            })}
          </div>
        </nav>
      </main>

      {/* Confirmation Modal for Driver Logout */}
      <Modal
        open={logoutModalOpen}
        onCancel={() => !loggingOut && setLogoutModalOpen(false)}
        footer={null}
        centered
        closable={false}
        styles={{
          content: {
            backgroundColor: isDark ? "#0f1d36" : "#ffffff",
            border: isDark ? "1px solid #263b63" : "1px solid #e2e8f0",
            borderRadius: "1.5rem",
            padding: "1.5rem",
            color: isDark ? "#eaf1ff" : "#0b1c30"
          }
        }}
      >
        <div className="text-center">
          <div
            className={`w-14 h-14 border rounded-2xl flex items-center justify-center mx-auto mb-3.5 shadow-lg ${
              isDark
                ? "bg-red-500/15 border-red-500/30 text-red-400 shadow-red-500/10"
                : "bg-red-50 border-red-200 text-red-600 shadow-red-100"
            }`}
          >
            <LogOut size={26} />
          </div>
          <h3 className={`text-lg font-bold mb-1.5 ${isDark ? "text-white" : "text-[#00163d]"}`}>
            Xác nhận đăng xuất
          </h3>
          <p className={`text-xs leading-relaxed mb-4 ${isDark ? "text-slate-300" : "text-slate-600"}`}>
            Bạn có chắc chắn muốn đăng xuất khỏi tài khoản tài xế{" "}
            {user?.full_name ? (
              <span className={`font-semibold ${isDark ? "text-[#afc6ff]" : "text-[#0f2b5c]"}`}>{user.full_name}</span>
            ) : user?.username ? (
              <span className={`font-semibold ${isDark ? "text-[#afc6ff]" : "text-[#0f2b5c]"}`}>@{user.username}</span>
            ) : null}
            ?
          </p>

          {pendingOfflineCount > 0 && (
            <div
              className={`mb-4 p-3 rounded-2xl text-left text-xs border ${
                isDark
                  ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                  : "bg-amber-50 border-amber-200 text-amber-900"
              }`}
            >
              <p className={`font-bold mb-1 flex items-center gap-1.5 ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                <AlertTriangle size={14} /> Chú ý: Chưa đồng bộ hết dữ liệu
              </p>
              <p className={`text-[11px] leading-relaxed ${isDark ? "text-amber-200/90" : "text-amber-800"}`}>
                Bạn đang có <b>{pendingOfflineCount} thao tác ngoại tuyến</b> chưa gửi lên máy chủ. Bạn nên bấm <b>&ldquo;Đồng bộ ngay&rdquo;</b> trên trang chủ trước khi đăng xuất để tránh chậm trễ báo cáo.
              </p>
            </div>
          )}

          <div className="flex gap-2.5 mt-5">
            <button
              type="button"
              disabled={loggingOut}
              onClick={() => setLogoutModalOpen(false)}
              className={`flex-1 py-2.5 px-4 rounded-xl border font-semibold text-xs transition-all disabled:opacity-50 ${
                isDark
                  ? "border-[#263b63] bg-[#152544] hover:bg-[#1c3057] text-slate-200"
                  : "border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700"
              }`}
            >
              Ở lại
            </button>
            <button
              type="button"
              disabled={loggingOut}
              onClick={handleConfirmLogout}
              className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 active:scale-95 text-white font-bold text-xs transition-all shadow-lg shadow-red-600/30 flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {loggingOut ? "Đang xử lý..." : "Đăng xuất"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
    </App>
    </ConfigProvider>
  );
};

export default DriverLayout;
