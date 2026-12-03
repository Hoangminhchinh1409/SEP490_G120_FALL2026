"use client";
import OrdersWorkloadPage from '../../../src/views/manager/OrdersWorkloadPage';
import { useAuth } from '../../../src/providers/AuthProvider';
import AccessDenied from '../../../src/components/common/feedback/AccessDenied';

export default function Page() {
  const { user } = useAuth();
  const roleId = Number(user?.role_id);
  const isDispatcher = roleId === 3;

  if (isDispatcher) {
    return <AccessDenied moduleName="Khối lượng Đơn hàng (Manager Oversight)" />;
  }

  return <OrdersWorkloadPage />;
}
