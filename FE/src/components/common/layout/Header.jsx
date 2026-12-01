"use client";
import Link from 'next/link';
import { useAuth } from "../../../providers/AuthProvider";

const Header = () => {
  const { user, logout, loading } = useAuth();
  return (
    <header className="bg-white shadow-sm py-4 px-8 flex justify-between items-center sticky top-0 z-50">
      <Link href="/" className="flex items-center gap-2.5">
        <img src="/logo-icon.png" alt="Logo" className="w-8 h-8 object-contain" />
        <img src="/logo-text.png" alt="NEXLOG" className="h-6.5 w-auto object-contain" />
      </Link>
      <nav className="hidden md:flex gap-6 font-semibold text-gray-700 text-sm">
        <Link href="/#gioi-thieu" className="hover:text-[#0056a0] transition">Về NEXLOG</Link>
        <Link href="/#quy-trinh" className="hover:text-[#0056a0] transition">Quy trình</Link>
        <Link href="/#tinh-nang" className="hover:text-[#0056a0] transition">Tính năng</Link>
        <Link href="/blog" className="hover:text-[#0056a0] transition">Tin tức</Link>
        <Link href="/#lien-he" className="hover:text-[#0056a0] transition">Liên hệ</Link>
      </nav>
      <div className="hidden md:flex gap-4 items-center">
        <div className="flex flex-col text-right">
          <span className="text-xs text-gray-500">Hotline</span>
          <span className="text-[#0056a0] font-bold">1900 3133</span>
        </div>
        <Link
          href="/#lien-he"
          className="px-4 py-2 border border-[#f2a900] text-[#f2a900] rounded hover:bg-[#f2a900] hover:text-white transition font-medium"
        >
          Nhận tư vấn
        </Link>
        {!loading && (
          user ? (
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium text-gray-700">
                Xin chào, {user.full_name || user.username}
              </span>
              <button
                onClick={logout}
                className="px-4 py-2 bg-[#0056a0] text-white rounded hover:bg-blue-800 transition font-medium"
              >
                Đăng xuất
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="px-4 py-2 bg-[#0056a0] text-white rounded hover:bg-blue-800 transition font-medium"
            >
              Đăng nhập
            </Link>
          )
        )}
      </div>
    </header>
  );
};

export default Header;
