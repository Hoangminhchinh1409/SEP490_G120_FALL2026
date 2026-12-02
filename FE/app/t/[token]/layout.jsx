"use client";
import React from 'react';
import CustomerHeader from '@/src/components/common/layout/CustomerHeader';
import Footer from '@/src/components/common/layout/Footer';

// Trang theo dõi đơn của khách: header gọn (logo + hotline) và footer compact, cùng độ rộng với nội dung
export default function GuestLayout({ children }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <CustomerHeader title="Theo dõi đơn hàng" />
      <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {children}
      </main>
      <Footer variant="compact" />
    </div>
  );
}
