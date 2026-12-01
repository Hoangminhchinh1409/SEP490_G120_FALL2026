"use client";
import React from 'react';
import Header from '../../../src/components/common/layout/Header';
import Footer from '@/src/components/common/layout/Footer';

export default function GuestLayout({ children }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Header />
      <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {children}
      </main>
      <Footer variant="full" />
    </div>
  );
}
