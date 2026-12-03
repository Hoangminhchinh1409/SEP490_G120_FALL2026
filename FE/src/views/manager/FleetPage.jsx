"use client";
import React, { useState, useEffect } from 'react';
import { Form, message } from 'antd';
import dayjs from 'dayjs';
import { managerApi } from '../../api/managerApi';
import { useAuth } from '../../providers/AuthProvider';
import ReadOnlyBanner from '../../components/common/feedback/ReadOnlyBanner';
import FleetTrucksTab from './fleet/FleetTrucksTab';
import FleetDriversTab from './fleet/FleetDriversTab';
import { FleetTruckModal, FleetDriverModal } from './fleet/FleetModals';
import { getExpiryInfo, getTruckStatusMeta } from './fleet/fleetUtils';

export default function FleetPage({ readOnly = false }) {
  const { user } = useAuth();
  const isReadOnly = readOnly || (Number(user?.role_id) !== 1 && Number(user?.role_id) !== 2);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('TRUCKS'); // 'TRUCKS' | 'DRIVERS'

  // Data states
  const [trucks, setTrucks] = useState([]);
  const [drivers, setDrivers] = useState([]);

  // Filters
  const [searchText, setSearchText] = useState('');
  const [selectedTruckStatus, setSelectedTruckStatus] = useState('ALL');

  // Modals
  // 1. Truck Modal
  const [isTruckModalOpen, setIsTruckModalOpen] = useState(false);
  const [editingTruck, setEditingTruck] = useState(null);
  const [truckForm] = Form.useForm();
  const [submittingTruck, setSubmittingTruck] = useState(false);

  // 2. Driver Modal
  const [isDriverModalOpen, setIsDriverModalOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState(null);
  const [driverForm] = Form.useForm();
  const [submittingDriver, setSubmittingDriver] = useState(false);

  // Load Đội xe & Tài xế
  const fetchFleetData = async () => {
    setLoading(true);
    try {
      const data = await managerApi.getVehicles();
      setTrucks(data.trucks || []);
      setDrivers(data.drivers || []);
    } catch (error) {
      console.error('Lỗi khi tải dữ liệu đội xe:', error);
      message.error('Không thể kết nối Backend để lấy danh sách đội xe.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let ignore = false;
    async function loadFleet() {
      try {
        const data = await managerApi.getVehicles();
        if (!ignore) {
          setTrucks(data.trucks || []);
          setDrivers(data.drivers || []);
        }
      } catch (err) {
        console.error('Lỗi khi tải dữ liệu đội xe:', err);
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    loadFleet();
    return () => { ignore = true; };
  }, []);

  // ==========================================
  // XỬ LÝ XE TẢI
  // ==========================================
  const handleOpenCreateTruck = () => {
    setEditingTruck(null);
    setIsTruckModalOpen(true);
    setTimeout(() => {
      truckForm.resetFields();
      truckForm.setFieldsValue({
        status: 'AVAILABLE',
        required_license_class: 'C',
        allowed_payload: 5000,
        box_length: 620,
        box_width: 210,
        box_height: 220
      });
    }, 0);
  };

  const handleOpenEditTruck = (truck) => {
    setEditingTruck(truck);
    setIsTruckModalOpen(true);
    setTimeout(() => {
      truckForm.resetFields();
      truckForm.setFieldsValue({
        plate_number: truck.plate_number,
        model: truck.model,
        allowed_payload: truck.payload_kg || truck.allowed_payload,
        box_length: truck.box_length || truck.box_length_cm,
        box_width: truck.box_width || truck.box_width_cm,
        box_height: truck.box_height || truck.box_height_cm,
        required_license_class: truck.required_license_class,
        gps_device_id: truck.gps_device_id,
        inspection_expiry: truck.inspection_expiry ? dayjs(truck.inspection_expiry): null,
        insurance_expiry: truck.insurance_expiry ? dayjs(truck.insurance_expiry): null,
        status: String(truck.status || 'AVAILABLE').trim().toUpperCase()
      });
    }, 0);
  };

  const handleSaveTruck = async (values) => {
    try {
      setSubmittingTruck(true);
      const payload = {
        plate_number: values.plate_number,
        model: values.model,
        allowed_payload: Number(values.allowed_payload),
        payload_kg: Number(values.allowed_payload),
        box_length: Number(values.box_length),
        box_width: Number(values.box_width),
        box_height: Number(values.box_height),
        required_license_class: values.required_license_class,
        gps_device_id: values.gps_device_id,
        inspection_expiry: values.inspection_expiry ? values.inspection_expiry.format('YYYY-MM-DD'): null,
        insurance_expiry: values.insurance_expiry ? values.insurance_expiry.format('YYYY-MM-DD'): null,
        // "Đang chạy chuyến" do hệ thống tự gán — không gửi lại khi sửa thông tin xe
        ...(values.status && values.status !== 'ON_TRIP' ? { status: values.status } : {})
      };

      if (editingTruck) {
        await managerApi.updateTruck(editingTruck.id, payload);
        message.success(`Cập nhật thông tin xe ${values.plate_number} thành công.`);
      } else {
        await managerApi.createTruck(payload);
        message.success(`Thêm mới xe tải ${values.plate_number} thành công.`);
      }

      setIsTruckModalOpen(false);
      fetchFleetData();
    } catch (error) {
      console.error('Lỗi khi lưu xe tải:', error);
      message.error(error.message || 'Lỗi khi lưu thông tin xe tải.');
    } finally {
      setSubmittingTruck(false);
    }
  };

  const handleQuickStatusChange = async (truckId, newStatus) => {
    try {
      await managerApi.updateTruckStatus(truckId, newStatus);
      message.success(`Đã chuyển xe sang trạng thái "${getTruckStatusMeta(newStatus).label}".`);
      fetchFleetData();
    } catch (error) {
      console.error('Lỗi khi đổi trạng thái xe:', error);
      message.error(error.message || 'Không thể đổi trạng thái xe.');
    }
  };

  const handleDeleteTruck = async (truckId) => {
    try {
      await managerApi.deleteTruck(truckId);
      message.success('Đã chuyển xe sang trạng thái Ngưng hoạt động.');
      fetchFleetData();
    } catch (error) {
      console.error('Lỗi khi xóa xe:', error);
      message.error(error.message || 'Không thể thao tác.');
    }
  };

  // ==========================================
  // XỬ LÝ HỒ SƠ TÀI XẾ
  // ==========================================
  const handleOpenCreateDriver = () => {
    setEditingDriver(null);
    setIsDriverModalOpen(true);
    setTimeout(() => {
      driverForm.resetFields();
      driverForm.setFieldsValue({
        license_class: 'C',
        status: 'ACTIVE',
        expiry: dayjs().add(5, 'year')
      });
    }, 0);
  };

  const handleOpenEditDriver = (driver) => {
    setEditingDriver(driver);
    setIsDriverModalOpen(true);
    setTimeout(() => {
      driverForm.resetFields();
      driverForm.setFieldsValue({
        full_name: driver.name || driver.full_name,
        email: driver.email,
        phone: driver.phone,
        license_number: driver.license_number,
        license_class: driver.license_class || driver.license,
        expiry: driver.expiry || driver.license_expiry ? dayjs(driver.expiry || driver.license_expiry): null,
        status: String(driver.status || 'ACTIVE').trim().toUpperCase().replace(/\s+/g, '_')
      });
    }, 0);
  };

  const handleSaveDriver = async (values) => {
    try {
      setSubmittingDriver(true);
      const expiryStr = values.expiry ? values.expiry.format('YYYY-MM-DD') : null;

      if (editingDriver) {
        const updatePayload = {
          license_number: values.license_number,
          license_class: values.license_class,
          expiry: expiryStr,
          license_expiry: expiryStr,
          ...(values.status && values.status !== 'ON_TRIP' ? { status: values.status } : {})
        };
        await managerApi.updateDriverProfile(editingDriver.id, updatePayload);
        message.success('Cập nhật hồ sơ tài xế thành công.');
      } else {
        const createPayload = {
          name: values.full_name,
          full_name: values.full_name,
          email: values.email,
          phone: values.phone,
          license_number: values.license_number,
          license_class: values.license_class,
          expiry: expiryStr,
          license_expiry: expiryStr,
          status: values.status
        };
        await managerApi.createDriver(createPayload);
        message.success('Đăng ký tài xế mới thành công.');
      }

      setIsDriverModalOpen(false);
      fetchFleetData();
    } catch (error) {
      if (!error?.status || error.status >= 500) console.error('Lỗi khi lưu tài xế:', error);
      message.error(error.message || 'Lỗi khi lưu hồ sơ tài xế.');
    } finally {
      setSubmittingDriver(false);
    }
  };

  // Cảnh báo tổng hợp hiển thị trên tab
  const docAlertTrucks = trucks.filter((t) => {
    const a = getExpiryInfo(t.inspection_expiry).level;
    const b = getExpiryInfo(t.insurance_expiry).level;
    return a === 'EXPIRED' || b === 'EXPIRED';
  }).length;
  const expiredLicenseDrivers = drivers.filter((d) => getExpiryInfo(d.expiry || d.license_expiry).level === 'EXPIRED').length;

  const tabs = [
    { key: 'TRUCKS', label: 'Đội xe tải', icon: 'local_shipping', count: trucks.length, alert: docAlertTrucks },
    { key: 'DRIVERS', label: 'Hồ sơ tài xế', icon: 'badge', count: drivers.length, alert: expiredLicenseDrivers }
  ];

  return (
    <div className="flex flex-col w-full space-y-5">
      {isReadOnly && <ReadOnlyBanner moduleName="Quản lý Đội xe &amp; Tài xế (Chế độ xem chéo)" />}

      {/* Tiêu đề trang */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Đội xe &amp; Tài xế</h1>
          <p className="text-sm text-slate-500 mt-1 max-w-3xl">
            Quản lý thông tin xe tải, giấy tờ, bảo dưỡng định kỳ theo số km và giấy phép lái xe của tài xế.
            Hệ thống cảnh báo khi giấy tờ sắp hết hạn trong 30 ngày hoặc xe sắp đến kỳ bảo dưỡng.
          </p>
        </div>
        {!isReadOnly && (
          <button
            type="button"
            onClick={activeTab === 'TRUCKS' ? handleOpenCreateTruck : handleOpenCreateDriver}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold shadow-sm hover:bg-slate-800 active:scale-95 transition-all cursor-pointer self-start lg:self-auto"
          >
            <span className="material-symbols-outlined text-[18px]">{activeTab === 'TRUCKS' ? 'add' : 'person_add'}</span>
            {activeTab === 'TRUCKS' ? 'Thêm xe mới' : 'Thêm tài xế'}
          </button>
        )}
      </div>

      {/* Chuyển tab */}
      <div className="inline-flex p-1 rounded-xl bg-slate-100 self-start">
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`relative flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="material-symbols-outlined text-[19px]">{tab.icon}</span>
              {tab.label}
              <span className={`px-1.5 py-px rounded-md text-xs tabular-nums ${active ? 'bg-slate-100 text-slate-600' : 'bg-slate-200/70 text-slate-500'}`}>
                {tab.count}
              </span>
              {tab.alert > 0 && (
                <span
                  title={tab.key === 'TRUCKS' ? `${tab.alert} xe có giấy tờ quá hạn` : `${tab.alert} tài xế có GPLX quá hạn`}
                  className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center"
                >
                  {tab.alert}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: QUẢN LÝ ĐỘI XE TẢI */}
      {activeTab === 'TRUCKS' && (
        <FleetTrucksTab
          trucks={trucks}
          loading={loading}
          searchText={searchText}
          setSearchText={setSearchText}
          selectedTruckStatus={selectedTruckStatus}
          setSelectedTruckStatus={setSelectedTruckStatus}
          handleOpenEditTruck={handleOpenEditTruck}
          handleQuickStatusChange={handleQuickStatusChange}
          handleDeleteTruck={handleDeleteTruck}
          onMaintenanceSaved={fetchFleetData}
          isReadOnly={isReadOnly}
        />
      )}

      {/* TAB 2: HỒ SƠ TÀI XẾ */}
      {activeTab === 'DRIVERS' && (
        <FleetDriversTab
          drivers={drivers}
          loading={loading}
          handleOpenEditDriver={handleOpenEditDriver}
          isReadOnly={isReadOnly}
        />
      )}

      {/* MODAL 1: KHAI BÁO / CHI TIẾT XE TẢI */}
      <FleetTruckModal
        open={isTruckModalOpen}
        onCancel={() => setIsTruckModalOpen(false)}
        editingTruck={editingTruck}
        form={truckForm}
        onFinish={handleSaveTruck}
        submitting={submittingTruck}
        isReadOnly={isReadOnly}
      />

      {/* MODAL 2: CHI TIẾT HỒ SƠ TÀI XẾ */}
      <FleetDriverModal
        open={isDriverModalOpen}
        onCancel={() => setIsDriverModalOpen(false)}
        editingDriver={editingDriver}
        form={driverForm}
        onFinish={handleSaveDriver}
        submitting={submittingDriver}
        isReadOnly={isReadOnly}
      />
    </div>
  );
}
