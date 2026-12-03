"use client";
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import MajorIncidentListPage from '../../../src/views/manager/MajorIncidentListPage';
import { useAuth } from '../../../src/providers/AuthProvider';
import AccessDenied from '../../../src/components/common/feedback/AccessDenied';

// Đọc bộ lọc từ URL (vd. Dashboard → /manager/incidents?status=ALL&period=2026-11&type=TRAFFIC_ACCIDENT)
function IncidentListWithUrlFilters() {
  const searchParams = useSearchParams();
  return (
    <MajorIncidentListPage
      initialStatus={searchParams.get('status')}
      initialType={searchParams.get('type')}
      initialPeriod={searchParams.get('period')}
    />
  );
}

export default function Page() {
  const { user, hasPermission } = useAuth();
  const roleId = Number(user?.role_id);
  const isDispatcher = roleId === 3;
  const hasAccess = roleId === 1 || roleId === 2 || (hasPermission && hasPermission('INCIDENT_MANAGE'));

  if (isDispatcher && !hasAccess) {
    return <AccessDenied moduleName="Quản lý Sự cố & Khiếu nại (INCIDENT_MANAGE)" />;
  }

  return (
    <Suspense fallback={<div className="p-4 text-center text-xs text-on-surface-variant">Đang tải danh sách sự cố...</div>}>
      <IncidentListWithUrlFilters />
    </Suspense>
  );
}
