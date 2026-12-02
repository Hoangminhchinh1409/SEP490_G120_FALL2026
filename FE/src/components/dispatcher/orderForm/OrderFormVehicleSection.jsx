import React from 'react';
import { Form, Input, InputNumber, Select, Button, Checkbox } from 'antd';
import { Truck, Split, Info } from 'lucide-react';

const { Option } = Select;

const renderSplitVehicleOptions = () => (
  <>
    <Option value="VAN_500KG">Xe Van 500kg</Option>
    <Option value="TRUCK_1.25T">Xe tải 1.25 tấn</Option>
    <Option value="TRUCK_1.9T">Xe tải 1.9 tấn</Option>
    <Option value="TRUCK_2.5T">Xe tải 2.5 tấn</Option>
    <Option value="TRUCK_3.5T">Xe tải 3.5 tấn</Option>
    <Option value="TRUCK_5T">Xe tải 5 tấn</Option>
    <Option value="TRUCK_8T">Xe tải 8 tấn</Option>
    <Option value="TRUCK_15T">Xe tải 15 tấn</Option>
    <Option value="CONTAINER_20DC">Container 20ft</Option>
    <Option value="CONTAINER_40GP">Container 40ft GP</Option>
    <Option value="CONTAINER_40HC">Container 40ft HC</Option>
  </>
);

export default function OrderFormVehicleSection({
  shippingDirection,
  estimatedPricing,
  routeInfo,
  totals,
  vehicleRecommendation,
  form,
  watchedValues
}) {
  return (
    <>
      <div className="flex items-center gap-2 mb-2">
        <Truck size={14} className="text-emerald-600" />
        <div className="text-xs font-bold text-gray-600 uppercase tracking-wider">
          3. Thông tin người nhận &amp; Loại xe
        </div>
      </div>
      <div className="bg-emerald-50/30 p-3.5 rounded-xl border border-emerald-100 mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          <Form.Item 
            label={
              <span className="text-xs font-semibold">
                {shippingDirection === 'IMPORT' ? 'Tên người nhận hàng' : 'Tên người liên hệ'} <span className="text-red-500">*</span>
              </span>
            }
            name="receiver_name" 
            rules={[
              { required: true, message: shippingDirection === 'IMPORT' ? 'Nhập tên người nhận hàng' : 'Nhập tên người liên hệ' },
              { max: 255, message: 'Tên tối đa 255 ký tự' }
            ]} 
            className="mb-0"
          >
            <Input 
              placeholder={shippingDirection === 'IMPORT' ? 'Người nhận tại điểm giao' : 'Người liên hệ tại điểm gửi hàng'} 
              className="text-xs" 
            />
          </Form.Item>

          <Form.Item 
            label={
              <span className="text-xs font-semibold">
                {shippingDirection === 'IMPORT' ? 'SĐT người nhận hàng' : 'SĐT người liên hệ'} <span className="text-red-500">*</span>
              </span>
            }
            name="receiver_phone" 
            rules={[
              { required: true, message: shippingDirection === 'IMPORT' ? 'Nhập SĐT người nhận hàng' : 'Nhập SĐT người liên hệ' },
              { pattern: /^(0[3|5|7|8|9])[0-9]{8}$/, message: 'Số điện thoại phải gồm 10 chữ số hợp lệ' }
            ]} 
            className="mb-0"
          >
            <Input 
              placeholder={shippingDirection === 'IMPORT' ? 'SĐT liên hệ khi giao nhận' : 'SĐT người liên hệ gửi hàng'} 
              className="text-xs" 
            />
          </Form.Item>

          <Form.Item 
            label={<span className="text-xs font-semibold">Loại xe yêu cầu</span>}
            name="vehicle_type_required" 
            className="mb-0"
          >
            <Select className="text-xs w-full" placeholder="Chọn loại xe">
              <Option value="TRUCK_1.25T">🚐 Xe tải 1.25 tấn</Option>
              <Option value="TRUCK_2.5T">🚛 Xe tải 2.5 tấn</Option>
              <Option value="TRUCK_3.5T">🚛 Xe tải 3.5 tấn</Option>
              <Option value="TRUCK_5T">🚛 Xe tải 5 tấn</Option>
              <Option value="CONTAINER_20">📦 Container 20ft</Option>
              <Option value="CONTAINER_40">📦 Container 40ft</Option>
            </Select>
          </Form.Item>
        </div>

        {/* Khối cảnh báo vượt tải trọng hoặc gợi ý loại xe phù hợp */}
        {totals && parseFloat(totals.actualWeight) > 0 && vehicleRecommendation && (
          <div className={`mt-2.5 p-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
            vehicleRecommendation.status === 'UNDER_CAPACITY'
              ? 'bg-red-50 border-red-300 text-red-950 shadow-xs'
              : 'bg-white border-emerald-200 text-emerald-900'
          }`}>
            <div className="flex-1 min-w-[240px]">
              <div className="flex items-center gap-1.5 font-bold">
                {vehicleRecommendation.status === 'UNDER_CAPACITY' ? (
                  <span className="text-red-600 flex items-center gap-1">❌ CẢNH BÁO VƯỢT TẢI TRỌNG XE:</span>
                ) : (
                  <span>💡 Gợi ý xếp xe theo hàng hóa:</span>
                )}
                <b className="text-indigo-700">{vehicleRecommendation.recommendedSpec.label}</b>
              </div>
              <div className="text-[11px] text-gray-600 mt-0.5">
                Quy cách thùng: {vehicleRecommendation.recommendedSpec.boxDimText} • Tải tối đa: <b>{vehicleRecommendation.recommendedSpec.maxPayloadKg.toLocaleString('vi-VN')} kg</b>
              </div>
              {vehicleRecommendation.status === 'UNDER_CAPACITY' && (
                <div className="text-[11px] text-red-700 font-semibold mt-1 bg-red-100/60 p-1.5 rounded">
                  ⚠️ {vehicleRecommendation.reason}
                </div>
              )}
            </div>
            {form &&
              !vehicleRecommendation.isMultiTruck &&
              vehicleRecommendation.recommendedVehicleKey !== (watchedValues?.vehicle_type_required || 'TRUCK_2.5T') && (
              <Button
                size="small"
                type="primary"
                danger={vehicleRecommendation.status === 'UNDER_CAPACITY'}
                className="text-xs font-semibold h-8"
                onClick={() => form.setFieldsValue({ vehicle_type_required: vehicleRecommendation.recommendedVehicleKey })}
              >
                Đổi sang {vehicleRecommendation.recommendedSpec.shortLabel}
              </Button>
            )}
          </div>
        )}

        {/* TUỲ CHỌN TÁCH NHIỀU XE (ĐỒNG BỘ VỚI FORM KHÁCH HÀNG) */}
        <div className="mt-3 p-3 bg-slate-50 rounded-xl border border-indigo-200 space-y-2.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <Form.Item name="request_split_trucks" valuePropName="checked" className="mb-0">
              <Checkbox className="text-xs font-bold text-indigo-950">
                <span className="flex items-center gap-1.5">
                  <Split size={14} className="text-indigo-600 inline" />
                  Yêu cầu tách nhiều xe
                </span>
              </Checkbox>
            </Form.Item>
          </div>

          <Form.Item
            noStyle
            shouldUpdate={(prev, cur) =>
              prev.request_split_trucks !== cur.request_split_trucks ||
              prev.split_truck_count !== cur.split_truck_count ||
              prev.split_target_vehicle !== cur.split_target_vehicle
            }
          >
            {({ getFieldValue }) => {
              const isSplitting = getFieldValue('request_split_trucks');
              if (!isSplitting) return null;
              const splitCnt = Math.max(2, Math.min(10, Number(getFieldValue('split_truck_count')) || 2));
              const defaultVeh = getFieldValue('split_target_vehicle') || 'TRUCK_2.5T';

              return (
                <div className="pt-2 border-t border-indigo-150 space-y-2.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <Form.Item
                      label={<span className="text-xs font-semibold">Số lượng xe cần tách:</span>}
                      name="split_truck_count"
                      initialValue={2}
                      rules={[
                        { required: true, message: 'Nhập số xe cần tách' },
                        {
                          validator: (_, v) =>
                            v === null || v === undefined || (Number(v) >= 2 && Number(v) <= 10)
                              ? Promise.resolve()
                              : Promise.reject(new Error('Số xe từ 2 đến 10'))
                        }
                      ]}
                      className="mb-0"
                    >
                      <InputNumber min={2} max={10} className="w-full text-xs" />
                    </Form.Item>

                    <Form.Item
                      label={<span className="text-xs font-semibold">Loại xe mặc định áp nhanh:</span>}
                      name="split_target_vehicle"
                      initialValue="TRUCK_2.5T"
                      className="mb-0"
                    >
                      <Select
                        className="text-xs w-full"
                        onChange={(val) => {
                          if (!form) return;
                          const nextArr = Array.from({ length: splitCnt }, () => val);
                          form.setFieldsValue({ split_vehicles: nextArr });
                        }}
                      >
                        {renderSplitVehicleOptions()}
                      </Select>
                    </Form.Item>
                  </div>

                  {/* Chọn loại xe độc lập cho từng xe #1 .. #N */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-indigo-950">
                      Chọn loại xe cho từng xe tách:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {Array.from({ length: splitCnt }).map((_, vIdx) => (
                        <Form.Item
                          key={vIdx}
                          label={<span className="text-[11px] font-semibold">Xe #{vIdx + 1}:</span>}
                          name={['split_vehicles', vIdx]}
                          initialValue={defaultVeh}
                          className="mb-0"
                        >
                          <Select className="text-xs w-full">
                            {renderSplitVehicleOptions()}
                          </Select>
                        </Form.Item>
                      ))}
                    </div>
                  </div>

                  <Form.Item
                    label={<span className="text-xs font-semibold">Lý do tách nhiều xe:</span>}
                    name="split_reason"
                    initialValue="Cổng kho / cung đường vào kho hẹp, xe to không vào được"
                    className="mb-0"
                  >
                    <Select className="text-xs w-full">
                      <Option value="Cổng kho / cung đường vào kho hẹp, xe to không vào được">
                        Ngõ nhỏ / cổng kho hẹp, xe lớn không vào được
                      </Option>
                      <Option value="Khối lượng lô hàng lớn vượt tải trọng tối đa 1 xe/container">
                        Khối lượng hàng lớn vượt tải trọng 1 xe
                      </Option>
                      <Option value="Tuyến đường có biển giới hạn tải trọng xe trên 2.5T - 5T">
                        Tuyến đường giới hạn tải trọng
                      </Option>
                      <Option value="Quy định khung giờ cấm xe tải trọng lớn vào khu vực nội thành">
                        Khung giờ cấm xe tải trọng lớn vào nội thành
                      </Option>
                      <Option value="Cần giao hàng chia nhỏ về các kho nhánh khác nhau">
                        Cần chia nhỏ giao về nhiều kho nhánh khác nhau
                      </Option>
                    </Select>
                  </Form.Item>

                  <div className="p-2 bg-indigo-50 rounded-lg text-[11px] text-indigo-900 flex items-start gap-1.5 border border-indigo-100">
                    <Info size={14} className="text-indigo-600 shrink-0 mt-0.5" />
                    <span>
                      Hệ thống sẽ giữ nguyên <b>1 đơn hàng duy nhất</b>, hiển thị đủ <b>{splitCnt} sơ đồ xếp hàng 3D</b> (xếp đầy xe lớn trước → xe nhỏ sau) và phân bổ đủ <b>{splitCnt} xe + {splitCnt} tài xế</b> khi xếp chuyến.
                    </span>
                  </div>
                </div>
              );
            }}
          </Form.Item>
        </div>

        {/* Bảng chi tiết tính giá cước theo Biểu giá chuẩn ALS */}
        {estimatedPricing.totalRate > 0 && (
          <div className="mt-3 p-2.5 bg-white/90 rounded-lg border border-emerald-200 text-xs">
            <div className="flex flex-wrap items-center justify-between font-semibold text-emerald-900 border-b border-emerald-100 pb-1.5 mb-1.5">
              <span className="flex items-center gap-1">
                🏷️ {estimatedPricing.isFixedRoute ? `Tuyến cố định ALS: ${estimatedPricing.routeName}` : `Cước vận chuyển ước tính (${routeInfo.distanceKm} km)`}
              </span>
              <span className="text-sm font-bold text-emerald-700">
                Tổng tham chiếu: {estimatedPricing.totalRate.toLocaleString('vi-VN')} đ
              </span>
            </div>
            <div className="text-[11px] text-gray-600">
              <div>• Cước vận tải xe (đã bao gồm thủ tục hải quan): <b className="text-gray-800">{estimatedPricing.baseTransportFee.toLocaleString('vi-VN')} đ</b></div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

