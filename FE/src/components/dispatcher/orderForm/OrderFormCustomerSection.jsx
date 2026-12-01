import React from 'react';
import { Form, Input, Select, Checkbox } from 'antd';
import LocationSearchInput, { validateVietnamAddressText } from '../../common/inputs/LocationSearchInput';

const { Option } = Select;

export default function OrderFormCustomerSection({ form, shippingDirection, setPickupCoords, setDeliveryCoords }) {
  const watchedCustomerAddress = Form.useWatch('customer_address', form);

  return (
    <>
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-bold text-gray-600 uppercase tracking-wider">
          1. Thông tin khách hàng &amp; Tiếp nhận
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-gray-50/70 p-3.5 rounded-xl border border-gray-100 mb-4">
        <Form.Item label="Nguồn tiếp nhận" name="source" className="mb-2">
          <Select>
            <Option value="HOTLINE">Hotline / Cuộc gọi</Option>
            <Option value="ZALO">Zalo / Tin nhắn</Option>
            <Option value="DIRECT">Trực tiếp tại văn phòng</Option>
          </Select>
        </Form.Item>
        
        <Form.Item 
          label="Mã số thuế" 
          name="customer_tax_code" 
          className="mb-2"
          rules={[
            {
              pattern: /^[0-9]{10}(-[0-9]{3})?$|^[0-9]{13}$/,
              message: 'Mã số thuế phải gồm 10 hoặc 13 chữ số'
            }
          ]}
        >
          <Input placeholder="Mã số thuế (10 hoặc 13 chữ số)" />
        </Form.Item>

        <Form.Item 
          label="Khách hàng" 
          name="customer_name" 
          rules={[
            { required: true, message: 'Nhập tên khách hàng' },
            { max: 255, message: 'Tên khách hàng tối đa 255 ký tự' }
          ]} 
          className="mb-2"
        >
          <Input placeholder="Tên công ty hoặc doanh nghiệp" />
        </Form.Item>

        <Form.Item 
          label="Số điện thoại" 
          name="customer_phone" 
          rules={[
            { required: true, message: 'Nhập SĐT khách hàng' },
            { pattern: /^(0[3|5|7|8|9])[0-9]{8}$/, message: 'Số điện thoại phải gồm 10 chữ số hợp lệ' }
          ]} 
          className="mb-2"
        >
          <Input placeholder="Số điện thoại liên hệ" />
        </Form.Item>

        <Form.Item 
          label="Email" 
          name="customer_email" 
          rules={[
            { required: true, message: 'Nhập email liên hệ' },
            { type: 'email', message: 'Email không đúng định dạng' }
          ]} 
          className="mb-2"
        >
          <Input placeholder="Email liên hệ" />
        </Form.Item>

        <Form.Item
          name="customer_address"
          className="sm:col-span-2 lg:col-span-3 mb-2"
          rules={[
            {
              validator: (_, val) => {
                if (!val || !val.trim()) return Promise.resolve();
                const res = validateVietnamAddressText(val, { requireVietmap: true });
                if (!res.valid) return Promise.reject(new Error(res.reason));
                return Promise.resolve();
              }
            }
          ]}
        >
          <LocationSearchInput
            label="Địa chỉ trụ sở / kho của khách hàng"
            markerLetter="🏢"
            markerColor="#4f46e5"
            placeholder="Gõ tìm và chọn địa chỉ trụ sở hoặc kho của khách hàng từ VietMap..."
            value={watchedCustomerAddress}
            onChange={(val) => {
              form.setFieldsValue({ customer_address: val });
              if (form.getFieldValue('address_same_as_customer')) {
                if (shippingDirection === 'IMPORT') form.setFieldsValue({ delivery_address: val });
                else form.setFieldsValue({ pickup_address: val });
              }
            }}
            onSelectLocation={(loc) => {
              if (loc?.address) {
                form.setFieldsValue({ customer_address: loc.address });
                if (form.getFieldValue('address_same_as_customer')) {
                  if (shippingDirection === 'IMPORT') {
                    form.setFieldsValue({ delivery_address: loc.address });
                    if (loc.lat && loc.lng && setDeliveryCoords) setDeliveryCoords({ lat: loc.lat, lng: loc.lng });
                  } else {
                    form.setFieldsValue({ pickup_address: loc.address });
                    if (loc.lat && loc.lng && setPickupCoords) setPickupCoords({ lat: loc.lat, lng: loc.lng });
                  }
                }
              }
            }}
          />
        </Form.Item>

        <div className="sm:col-span-2 lg:col-span-3 flex items-center -mt-1 mb-1">
          <Form.Item name="is_new_customer" valuePropName="checked" className="mb-0">
            <Checkbox className="text-xs font-semibold text-indigo-600">Khách hàng mới</Checkbox>
          </Form.Item>
        </div>
      </div>
    </>
  );
}

