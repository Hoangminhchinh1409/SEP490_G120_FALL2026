import React from 'react';
import { Form, InputNumber } from 'antd';
import { Calculator } from 'lucide-react';

export default function OrderFormPricingSection({
  estimatedPricing,
  estimatedBaselineRate,
  routeInfo
}) {
  return (
    <>
      <div className="text-xs font-bold text-gray-600 uppercase mb-2 tracking-wider flex items-center gap-1.5">
        <Calculator size={15} className="text-indigo-600" />
        5. Cước phí vận chuyển
      </div>

      <div className="bg-gray-50/70 p-3.5 rounded-xl border border-gray-100 mb-4">
        <div className="p-2.5 bg-indigo-50/50 rounded-lg border border-indigo-100 mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator size={16} className="text-indigo-600" />
            <span className="text-xs text-gray-700 font-medium">
              Cước tham chiếu ({estimatedPricing.isFixedRoute ? estimatedPricing.routeName : `${routeInfo.distanceKm} km`}):
            </span>
          </div>
          <span className="text-sm font-bold text-indigo-700">
            ~ {estimatedBaselineRate.toLocaleString()} VNĐ
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Form.Item 
            label="Giá cước thỏa thuận (VNĐ)" 
            name="agreed_price" 
            rules={[
              { required: true, message: 'Nhập giá cước thỏa thuận' },
              {
                validator: (_, val) => {
                  if (val === undefined || val === null || val === '') return Promise.reject(new Error('Vui lòng nhập giá cước'));
                  if (Number(val) <= 0) return Promise.reject(new Error('Giá cước phải lớn hơn 0 VNĐ'));
                  return Promise.resolve();
                }
              }
            ]} 
            className="mb-0"
          >
            <InputNumber 
              style={{ width: '100%' }}
              className="w-full font-bold text-blue-700"
              formatter={value => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
              parser={value => value.replace(/\$\s?|(,*)/g, '')} 
              min={1000} 
            />
          </Form.Item>

          <Form.Item label="Phí phụ trội (VNĐ)" name="extra_fees_surcharge" className="mb-0">
            <InputNumber 
              style={{ width: '100%' }}
              className="w-full text-indigo-700"
              formatter={value => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
              parser={value => value.replace(/\$\s?|(,*)/g, '')} 
              min={0} 
            />
          </Form.Item>

          <Form.Item label="Phí phát sinh (VNĐ)" name="extra_fees_collection" className="mb-0">
            <InputNumber 
              style={{ width: '100%' }}
              className="w-full text-emerald-700"
              formatter={value => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
              parser={value => value.replace(/\$\s?|(,*)/g, '')} 
              min={0} 
            />
          </Form.Item>
        </div>
      </div>
    </>
  );
}

