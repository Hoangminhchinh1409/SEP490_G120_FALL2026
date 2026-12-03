"use client";
import React from 'react';
import { Button, Modal } from 'antd';
import { FileText, Printer } from 'lucide-react';

export default function ContractPreviewModal({ open, onClose, order }) {
  return (
    <Modal
      title={
        <div className="flex items-center justify-between w-full pr-8">
          <div className="flex items-center gap-2 text-black text-sm font-bold">
            <FileText size={16} className="text-black" />
            <span>Hợp Đồng Vận Tải Đường Bộ (NĐ 158/2024/NĐ-CP) — Mã đơn: #{order?.order_code || order?.id}</span>
          </div>
        </div>
      }
      open={open}
      onCancel={onClose}
      width={860}
      footer={[
        <Button key="close" onClick={onClose} className="border-neutral-400 text-black font-medium">
          Đóng
        </Button>,
        <Button
          key="print"
          type="primary"
          icon={<Printer size={14} />}
          onClick={() => {
            const printContents = document.getElementById('customer-contract-printable-area')?.innerHTML;
            if (!printContents) {
              window.print();
              return;
            }
            const win = window.open('', '_blank');
            win.document.write(`
              <html>
                <head>
                  <title>Hop_Dong_Van_Tai_${order?.order_code || 'ALS'}</title>
                  <style>
                    body { font-family: 'Times New Roman', Times, serif; padding: 28px 36px; line-height: 1.65; font-size: 13pt; color: #000; background: #fff; }
                    * { color: #000 !important; border-color: #000 !important; background: transparent !important; }
                    .text-center { text-align: center; }
                    .italic { font-style: italic; }
                    .font-bold, b { font-weight: bold; }
                    .uppercase { text-transform: uppercase; }
                    .grid-cols-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
                    @media print {
                      body { margin: 0; padding: 15mm 20mm; }
                    }
                  </style>
                </head>
                <body>
                  ${printContents}
                </body>
              </html>
            `);
            win.document.close();
            win.focus();
            setTimeout(() => {
              win.print();
              win.close();
            }, 300);
          }}
          className="bg-black hover:bg-neutral-800 border-black text-white font-semibold"
        >
          In Bản Hợp Đồng Này
        </Button>
      ]}
    >
      <div
        id="customer-contract-printable-area"
        style={{ fontFamily: "'Times New Roman', Times, Georgia, serif" }}
        className="max-h-[74vh] overflow-y-auto bg-white px-6 py-4 text-[13px] text-black space-y-5 leading-relaxed"
      >
          {/* Quốc hiệu & Tiêu ngữ */}
          <div className="text-center space-y-1">
            <div className="font-bold text-[13px] uppercase tracking-wide text-black">
              CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
            </div>
            <div className="font-bold text-[13px] text-black">
              Độc lập - Tự do - Hạnh phúc
            </div>
            <div className="w-40 border-b border-black mx-auto pt-0.5" />
            <div className="font-bold text-[18px] text-black uppercase tracking-wide pt-4">
              HỢP ĐỒNG VẬN TẢI HÀNG HÓA ĐƯỜNG BỘ
            </div>
            <div className="text-neutral-800 italic text-[12.5px]">
              Số: {order?.order_code || order?.id}/HĐVT-{new Date().getFullYear()}
            </div>
          </div>

          {/* Căn cứ pháp lý */}
          <div className="text-[12.5px] text-neutral-900 italic space-y-0.5 pt-1 pl-2">
            <div>- Căn cứ Bộ luật Dân sự số 91/2015/QH13;</div>
            <div>- Căn cứ Luật Đường bộ số 35/2024/QH15;</div>
            <div>- Căn cứ Nghị định số 158/2024/NĐ-CP quy định về kinh doanh và điều kiện kinh doanh vận tải đường bộ;</div>
            <div>- Căn cứ nhu cầu và khả năng thực tế của hai bên.</div>
            <div className="not-italic pt-1.5">
              Hôm nay, ngày <b>{new Date().getDate()}</b> tháng <b>{new Date().getMonth() + 1}</b> năm <b>{new Date().getFullYear()}</b>, chúng tôi gồm có:
            </div>
          </div>

          <div className="border-t border-black" />

          {/* BÊN A */}
          <div className="space-y-1.5 text-[12.5px]">
            <div className="font-bold text-[13px] text-black uppercase border-b border-neutral-300 pb-1">
              BÊN VẬN TẢI (BÊN A): CÔNG TY CỔ PHẦN LOGISTICS HÀNG KHÔNG (ALS) — NEXLOG
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 pt-0.5 pl-2">
              <div>Tên đơn vị vận tải: <b>{order?.contract_details?.carrier_name || 'Công ty Cổ phần Logistics Hàng không (ALS) — Hệ thống NEXLOG'}</b></div>
              <div>Mã số thuế: <b>{order?.contract_details?.carrier_tax_code || '0102376888'}</b></div>
              <div className="sm:col-span-2">Địa chỉ trụ sở: {order?.contract_details?.carrier_address || 'Tầng 4, Ga Hàng hóa Kéo dài ALS, Cảng Hàng không Quốc tế Nội Bài, Phú Minh, Sóc Sơn, Hà Nội'}</div>
              <div>Hotline hỗ trợ 24/7: <b>{order?.contract_details?.carrier_phone || '1900 3133 / 0988 123 456'}</b></div>
              <div>Đại diện theo pháp luật: <b>{order?.contract_details?.carrier_rep || 'Ban Giám đốc Khối Vận tải Đường bộ ALS'}</b> (CCCD: {order?.contract_details?.carrier_cid || '001089012345'})</div>
            </div>
          </div>

          {/* BÊN B */}
          <div className="space-y-1.5 text-[12.5px]">
            <div className="font-bold text-[13px] text-black uppercase border-b border-neutral-300 pb-1">
              BÊN THUÊ VẬN TẢI (BÊN B): {order?.contract_details?.customer_name || order?.customer?.company_name || order?.receiver_name || 'Quý Khách Hàng'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 pt-0.5 pl-2">
              <div>Tên tổ chức / cá nhân: <b>{order?.contract_details?.customer_name || order?.customer?.company_name || order?.receiver_name}</b></div>
              <div>Mã số thuế / CCCD: <b>{order?.contract_details?.customer_tax_code || order?.customer?.tax_code || 'Chưa cung cấp'}</b></div>
              <div className="sm:col-span-2">Địa chỉ liên hệ: {order?.contract_details?.customer_address || order?.delivery_location?.address || order?.delivery_address}</div>
              <div>Số điện thoại: <b>{order?.contract_details?.customer_phone || order?.receiver_phone || order?.customer_phone || 'Chưa cung cấp'}</b></div>
            </div>
          </div>

          <div className="italic text-[12.5px] text-black">
            Sau khi bàn bạc, hai bên thống nhất ký kết Hợp đồng vận tải hàng hóa đường bộ với các điều khoản cụ thể như sau:
          </div>

          {/* ĐIỀU 1 */}
          <div className="space-y-1 text-[12.5px]">
            <div className="font-bold text-[13px] text-black uppercase border-b border-neutral-300 pb-0.5">
              ĐIỀU 1. HÀNG HÓA VẬN CHUYỂN &amp; PHƯƠNG TIỆN
            </div>
            <div className="pl-3 space-y-1 pt-1">
              <div>1. Tên loại hàng hóa: <b>{order?.contract_details?.cargo_name || order?.cargo_description || 'Hàng bách hóa / Linh kiện điện tử'}</b></div>
              <div>2. Quy cách &amp; Khối lượng tính cước: <b>{order?.contract_details?.package_count_text || `${order?.package_count || 1} kiện`}</b> | Trọng lượng tính cước: <b>{(order?.contract_details?.chargeable_weight_kg || order?.chargeable_weight_kg || 0).toLocaleString()} kg</b></div>
              <div>3. Phương tiện vận chuyển chuyên dụng: <b>{order?.contract_details?.truck_model || order?.proposed_vehicle_type || 'Xe tải thùng kín chuyên dụng ALS'}</b></div>
            </div>
          </div>

          {/* ĐIỀU 2 */}
          <div className="space-y-1 text-[12.5px]">
            <div className="font-bold text-[13px] text-black uppercase border-b border-neutral-300 pb-0.5">
              ĐIỀU 2. ĐỊA ĐIỂM, THỜI GIAN GIAO NHẬN VÀ LỘ TRÌNH
            </div>
            <div className="pl-3 space-y-1 pt-1">
              <div>1. Địa điểm lấy hàng (Xếp hàng): <b>{order?.contract_details?.pickup_address || order?.pickup_location?.address || order?.pickup_address}</b></div>
              <div>2. Địa điểm giao hàng (Trả hàng): <b>{order?.contract_details?.delivery_address || order?.delivery_location?.address || order?.delivery_address}</b></div>
              <div>3. Cự ly vận chuyển ước tính: <b>{order?.contract_details?.distance_km || order?.distance_km || 30} km</b></div>
            </div>
          </div>

          {/* ĐIỀU 3 */}
          <div className="space-y-1 text-[12.5px]">
            <div className="font-bold text-[13px] text-black uppercase border-b border-neutral-300 pb-0.5">
              ĐIỀU 3. CƯỚC PHÍ VẬN CHUYỂN VÀ PHƯƠNG THỨC THANH TOÁN
            </div>
            <div className="pl-3 space-y-1 pt-1">
              <div>1. Tổng giá cước vận tải thỏa thuận: <b className="text-[13.5px] text-black">{(order?.contract_details?.price_amount || order?.agreed_price || 0).toLocaleString()} VNĐ</b> (Bằng chữ: <i>{order?.contract_details?.price_in_words || 'Theo thỏa thuận chốt trên đơn'}</i>)</div>
              <div>2. Hình thức thanh toán: <b>{order?.contract_details?.payment_method || 'Chuyển khoản ngân hàng hoặc thanh toán khi giao nhận'}</b></div>
              <div>3. Thời hạn thanh toán: <b>{order?.contract_details?.payment_terms || 'Trong vòng 07 ngày làm việc kể từ ngày nhận đủ biên bản giao nhận có chữ ký (POD)'}</b></div>
            </div>
          </div>

          {/* ĐIỀU 4 */}
          <div className="space-y-1 text-[12.5px]">
            <div className="font-bold text-[13px] text-black uppercase border-b border-neutral-300 pb-0.5">
              ĐIỀU 4. THỜI GIAN CHỜ VÀ PHÍ PHẠT LƯU XE BỐC DỠ
            </div>
            <div className="pl-3 space-y-1 pt-1">
              <div>1. Định mức giờ chờ miễn phí: <b>{order?.contract_details?.free_waiting_time || '60 phút'}</b> kể từ thời điểm lái xe Bên A có mặt tại kho.</div>
              <div>2. Phí lưu ca/chờ phát sinh vượt định mức: <b>{order?.contract_details?.waiting_fee_per_block || '100.000 VNĐ / mỗi block 30 phút'}</b>.</div>
            </div>
          </div>

          {/* ĐIỀU 5: ĐIỀU KHOẢN BỔ SUNG */}
          {Array.isArray(order?.contract_custom_terms) && order.contract_custom_terms.length > 0 && (
            <div className="space-y-1 text-[12.5px]">
              <div className="font-bold text-[13px] text-black uppercase border-b border-neutral-300 pb-0.5">
                ĐIỀU 5. CÁC ĐIỀU KHOẢN BỔ SUNG RIÊNG THỐNG NHẤT CHO ĐƠN NÀY
              </div>
              <div className="pl-3 space-y-1 pt-1">
                {order.contract_custom_terms.map((term, i) => (
                  <div key={i} className="text-black">{i + 1}. {term}</div>
                ))}
              </div>
            </div>
          )}

          {/* Chữ ký 2 bên */}
          <div className="pt-8 pb-4 grid grid-cols-2 text-center text-[12.5px] border-t border-neutral-300">
            <div className="space-y-16">
              <div>
                <div className="font-bold uppercase text-black">ĐẠI DIỆN BÊN B (KHÁCH HÀNG)</div>
                <div className="text-[11.5px] font-normal italic text-neutral-700">(Ký, ghi rõ họ tên và đóng dấu)</div>
              </div>
              <div className="text-neutral-700 italic text-[11.5px]">
                {order?.contract_details?.customer_name || order?.customer?.company_name || '[Ký và đóng dấu công ty]'}
              </div>
            </div>
            <div className="space-y-16">
              <div>
                <div className="font-bold uppercase text-black">ĐẠI DIỆN BÊN A (ALS / NEXLOG)</div>
                <div className="text-[11.5px] font-normal italic text-neutral-700">(Ký, ghi rõ họ tên và đóng dấu)</div>
              </div>
              <div className="text-black font-bold text-[12px] uppercase">
                {order?.contract_details?.carrier_name || 'CÔNG TY CỔ PHẦN LOGISTICS HÀNG KHÔNG (ALS)'}
              </div>
            </div>
          </div>
      </div>
    </Modal>
  );
}
