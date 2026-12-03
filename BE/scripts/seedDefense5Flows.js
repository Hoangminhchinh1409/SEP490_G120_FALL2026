/**
 * Seed dữ liệu chuẩn cho Hội đồng Bảo vệ Đồ án — Đủ 5 Luồng Nghiệp vụ Chính (BF-01 -> BF-05)
 * An toàn chạy lại nhiều lần (Idempotent: chỉ làm sạch mã NEX-DEF* / TRIP-DEF*).
 *
 * Cách chạy:
 *   cd BE
 *   node scripts/seedDefense5Flows.js
 */
require('dotenv').config();
const crypto = require('crypto');
const prisma = require('../config/prisma');
const { saveOrderMeta } = require('../services/orderHelperService');

const DEMO_PREFIX_ORDER = 'NEX-DEF';
const DEMO_PREFIX_TRIP = 'TRIP-DEF';

const SAMPLE_DOC_URL = 'https://res.cloudinary.com/demo/image/upload/sample.jpg';
const SAMPLE_PDF_URL = 'https://res.cloudinary.com/demo/image/upload/v1/sample.pdf';

function makeToken() {
  return crypto.randomBytes(16).toString('hex');
}

async function cleanupPreviousDefenseSeed() {
  const oldOrders = await prisma.orders.findMany({
    where: { order_code: { startsWith: DEMO_PREFIX_ORDER } },
    select: { id: true }
  });
  const oldOrderIds = oldOrders.map((o) => o.id);

  const oldTrips = await prisma.trips.findMany({
    where: { trip_code: { startsWith: DEMO_PREFIX_TRIP } },
    select: { id: true }
  });
  const oldTripIds = oldTrips.map((t) => t.id);

  if (oldOrderIds.length > 0) {
    await prisma.compensation_claims.deleteMany({ where: { order_id: { in: oldOrderIds } } });
    await prisma.extra_fees.deleteMany({ where: { order_id: { in: oldOrderIds } } });
    await prisma.customer_documents.deleteMany({ where: { order_id: { in: oldOrderIds } } });
    await prisma.delivery_evidences.deleteMany({ where: { order_id: { in: oldOrderIds } } });
    await prisma.order_cargos.deleteMany({ where: { order_id: { in: oldOrderIds } } });
    await prisma.order_notes.deleteMany({ where: { order_id: { in: oldOrderIds } } });
    await prisma.order_status_history.deleteMany({ where: { order_id: { in: oldOrderIds } } });
  }

  if (oldTripIds.length > 0) {
    const oldStops = await prisma.trip_stops.findMany({
      where: { trip_id: { in: oldTripIds } },
      select: { id: true }
    });
    const oldStopIds = oldStops.map((s) => s.id);
    if (oldStopIds.length > 0) {
      await prisma.delivery_evidences.deleteMany({ where: { trip_stop_id: { in: oldStopIds } } });
    }
    await prisma.incidents.deleteMany({ where: { trip_id: { in: oldTripIds } } });
    await prisma.trip_events.deleteMany({ where: { trip_id: { in: oldTripIds } } });
    await prisma.waybills.deleteMany({ where: { trip_id: { in: oldTripIds } } });
    await prisma.trip_stops.deleteMany({ where: { trip_id: { in: oldTripIds } } });
    await prisma.trip_drivers.deleteMany({ where: { trip_id: { in: oldTripIds } } });
    await prisma.trip_trucks.deleteMany({ where: { trip_id: { in: oldTripIds } } });
    await prisma.trips.deleteMany({ where: { id: { in: oldTripIds } } });
  }

  if (oldOrderIds.length > 0) {
    await prisma.orders.deleteMany({ where: { id: { in: oldOrderIds } } });
  }
}

async function ensureApprovedShiftsForTodayAndTomorrow(driverIds, managerId) {
  const nowVn = new Date(Date.now() + 7 * 3600 * 1000);
  const dates = [0, 1].map((offset) => {
    const d = new Date(nowVn.getTime() + offset * 86400000);
    return d.toISOString().split('T')[0];
  });

  for (const driverId of driverIds) {
    for (const ymd of dates) {
      const dateObj = new Date(`${ymd}T00:00:00.000Z`);
      const existing = await prisma.driver_shifts.findFirst({
        where: { driver_id: driverId, date: dateObj }
      });
      if (existing) {
        if (existing.status !== 'Approved') {
          await prisma.driver_shifts.update({
            where: { id: existing.id },
            data: { status: 'Approved', reviewed_by: managerId, reviewed_at: new Date(), updated_at: new Date() }
          });
        }
      } else {
        try {
          await prisma.driver_shifts.create({
            data: {
              driver_id: driverId,
              date: dateObj,
              start_time: new Date(`${ymd}T06:00:00+07:00`),
              end_time: new Date(`${ymd}T22:00:00+07:00`),
              status: 'Approved',
              created_by: managerId,
              reviewed_by: managerId,
              reviewed_at: new Date(),
              note: 'Ca làm việc duyệt sẵn phục vụ bảo vệ đồ án'
            }
          });
        } catch (shiftErr) {
          console.warn(`Bỏ qua ca trùng cho driver ${driverId} ngày ${ymd}:`, shiftErr.message.slice(0, 80));
        }
      }
    }
  }
}

async function createDemoOrder({
  orderCode,
  customerId,
  dispatcherId,
  pickupLocationId,
  deliveryLocationId,
  pickupAddress,
  deliveryAddress,
  receiverName,
  receiverPhone,
  cargoName,
  quantity,
  unit,
  actualWeight,
  chargeableWeight,
  lengthCm = 80,
  widthCm = 60,
  heightCm = 60,
  truckTypeRequested = 'TRUCK_2.5T',
  agreedPrice = 0,
  status = 'DRAFT',
  documentStatus = 'Pending',
  source = 'Web',
  createdAt = new Date(),
  meta = {}
}) {
  const token = makeToken();
  const order = await prisma.orders.create({
    data: {
      order_code: orderCode,
      customer_id: BigInt(customerId),
      created_by: BigInt(dispatcherId),
      responsible_dispatcher_id: BigInt(dispatcherId),
      pickup_location_id: BigInt(pickupLocationId),
      delivery_location_id: BigInt(deliveryLocationId),
      receiver_name: receiverName,
      receiver_phone: receiverPhone,
      truck_type_requested: truckTypeRequested,
      ...(agreedPrice > 0 ? { agreed_price: agreedPrice } : {}),
      status,
      document_status: documentStatus,
      source,
      order_type: 'IMPORT',
      tracking_token: token,
      signed_order_contract_file: meta.contract_file_data || null,
      ready_for_planning_at: status === 'READY_FOR_PLANNING' ? createdAt : null,
      created_at: createdAt,
      updated_at: new Date()
    }
  });

  await prisma.order_cargos.create({
    data: {
      order_id: order.id,
      cargo_name: cargoName,
      cargo_type: 'ELECTRONICS',
      quantity,
      unit,
      actual_weight_kg: actualWeight,
      chargeable_weight_kg: chargeableWeight,
      length_cm: lengthCm,
      width_cm: widthCm,
      height_cm: heightCm
    }
  });

  await prisma.order_status_history.create({
    data: {
      order_id: order.id,
      status,
      changed_by: BigInt(dispatcherId),
      changed_at: createdAt
    }
  });

  await saveOrderMeta(order.id, {
    shipping_direction: 'IMPORT',
    pickup_address: pickupAddress,
    delivery_address: deliveryAddress,
    receiver_name: receiverName,
    receiver_phone: receiverPhone,
    cargo_name: cargoName,
    package_count: quantity,
    package_unit: unit,
    weight: actualWeight,
    chargeable_weight: chargeableWeight,
    vehicle_type_required: truckTypeRequested,
    proposed_vehicle_type: truckTypeRequested,
    agreed_price: agreedPrice,
    ...meta
  });

  return { order, token };
}

(async () => {
  try {
    console.log('=== Bắt đầu khởi tạo dữ liệu Bảo vệ Đồ án (5 Main Business Flows) ===');
    await cleanupPreviousDefenseSeed();

    const dispatcher = await prisma.users.findFirst({ where: { role_id: 3 }, orderBy: { id: 'asc' } });
    const manager = await prisma.users.findFirst({ where: { role_id: 2 }, orderBy: { id: 'asc' } });
    const dispatcherId = Number(dispatcher?.id || 19);
    const managerId = Number(manager?.id || 2);

    const customers = await prisma.customers.findMany({ take: 3, orderBy: { id: 'asc' } });
    const cust1 = customers[0] || { id: 16n, company_name: 'Công ty TNHH Tiếp Vận ABC', email: 'abc@example.com' };
    const cust2 = customers[1] || cust1;

    const locations = await prisma.locations.findMany({ take: 10, orderBy: { id: 'asc' } });
    const locNoiBai = locations.find((l) => Number(l.id) === 1) || locations[0];
    const locQueVo = locations.find((l) => /quế võ/i.test(l.name || '')) || locations[1] || locNoiBai;
    const locThangLong = locations.find((l) => /thăng long/i.test(l.name || '')) || locations[2] || locQueVo;
    const locTienSon = locations.find((l) => /tien son|tiên sơn/i.test(l.name || '')) || locations[3] || locQueVo;

    const drivers = await prisma.driver_profiles.findMany({
      include: { users: { select: { id: true, username: true, full_name: true } } },
      orderBy: { id: 'asc' },
      take: 8
    });
    if (drivers.length < 4) {
      throw new Error('Cần ít nhất 4 tài xế trong database để seed đủ 5 luồng không xung đột.');
    }

    // Đảm bảo tất cả tài xế có ca làm Approved hôm nay & ngày mai
    await ensureApprovedShiftsForTodayAndTomorrow(drivers.map((d) => d.id), BigInt(managerId));

    const trucks = await prisma.trucks.findMany({
      where: { deleted_at: null, status: { notIn: ['MAINTENANCE', 'INACTIVE'] } },
      orderBy: { id: 'asc' },
      take: 10
    });
    if (trucks.length < 5) {
      throw new Error('Cần ít nhất 5 xe tải khả dụng trong database để seed đủ 5 luồng.');
    }

    const now = new Date();
    const summary = [];

    // =========================================================================
    // BF-01: TIẾP NHẬN ĐƠN -> CHỐT GIÁ -> CHỨNG TỪ -> HỢP ĐỒNG
    // =========================================================================
    const bf01a = await createDemoOrder({
      orderCode: 'NEX-DEF01A',
      customerId: Number(cust1.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locQueVo.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locQueVo.address || locQueVo.name,
      receiverName: 'Nguyễn Minh Quân',
      receiverPhone: '0912000101',
      cargoName: 'Bo mạch vi xử lý nhập khẩu (BF-01 Chờ báo giá)',
      quantity: 20,
      unit: 'Thùng',
      actualWeight: 1200,
      chargeableWeight: 1440,
      truckTypeRequested: 'TRUCK_2.5T',
      agreedPrice: 0,
      status: 'DRAFT',
      documentStatus: 'Pending',
      createdAt: new Date(now.getTime() - 40 * 60000),
      meta: {
        customer_email: cust1.email || 'khachhang@example.com',
        web_workflow: { stage: 'NEW_WEB_ORDER' }
      }
    });
    summary.push({ flow: 'BF-01 (Đơn Nháp - Chờ chốt giá)', orderCode: 'NEX-DEF01A', status: 'DRAFT', trackingPath: `/customer/order-confirmation/${bf01a.token}` });

    const bf01b = await createDemoOrder({
      orderCode: 'NEX-DEF01B',
      customerId: Number(cust1.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locTienSon.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locTienSon.address || locTienSon.name,
      receiverName: 'Trần Thị Mai Anh',
      receiverPhone: '0912000102',
      cargoName: 'Thiết bị quang học cao cấp (BF-01 Chờ duyệt CT & gửi HĐ)',
      quantity: 12,
      unit: 'Kiện',
      actualWeight: 950,
      chargeableWeight: 1100,
      truckTypeRequested: 'TRUCK_2.5T',
      agreedPrice: 3820000,
      status: 'CONFIRMED',
      documentStatus: 'Submitted',
      createdAt: new Date(now.getTime() - 35 * 60000),
      meta: {
        customer_email: cust1.email || 'khachhang@example.com',
        documents: [
          { key: 'doc-1', name: 'Tờ khai hải quan', status: 'SUBMITTED', file_name: 'to-khai-hq.pdf', file_data: SAMPLE_DOC_URL, uploaded_at: now.toISOString() },
          { key: 'doc-2', name: 'Hóa đơn thương mại (Invoice)', status: 'SUBMITTED', file_name: 'invoice.pdf', file_data: SAMPLE_DOC_URL, uploaded_at: now.toISOString() },
          { key: 'doc-3', name: 'Phiếu đóng gói (Packing List)', status: 'SUBMITTED', file_name: 'packing-list.pdf', file_data: SAMPLE_DOC_URL, uploaded_at: now.toISOString() },
          { key: 'doc-4', name: 'Vận đơn hàng không (AWB)', status: 'SUBMITTED', file_name: 'awb.pdf', file_data: SAMPLE_DOC_URL, uploaded_at: now.toISOString() }
        ],
        web_workflow: { stage: 'DOCS_UPLOADED', agreed_price: 3820000, proposed_vehicle_type: 'TRUCK_2.5T' }
      }
    });
    summary.push({ flow: 'BF-01 (Chờ duyệt chứng từ & gửi HĐ)', orderCode: 'NEX-DEF01B', status: 'CONFIRMED', trackingPath: `/customer/order-confirmation/${bf01b.token}` });

    // =========================================================================
    // BF-02: LẬP CHUYẾN, XẾP HÀNG 3D, TÁCH XE & NHÀ XE ĐỐI TÁC
    // =========================================================================
    await createDemoOrder({
      orderCode: 'NEX-DEF02A',
      customerId: Number(cust2.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locThangLong.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locThangLong.address || locThangLong.name,
      receiverName: 'Lê Hoàng Đức',
      receiverPhone: '0912000201',
      cargoName: 'Linh kiện cảm biến công nghiệp (BF-02 Sẵn sàng xếp 1 xe / Vendor)',
      quantity: 16,
      unit: 'Thùng',
      actualWeight: 1400,
      chargeableWeight: 1600,
      truckTypeRequested: 'TRUCK_2.5T',
      agreedPrice: 3650000,
      status: 'READY_FOR_PLANNING',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 30 * 60000),
      meta: {
        contract_uploaded: true,
        contract_file: 'hop-dong-NEX-DEF02A.pdf',
        contract_file_data: SAMPLE_PDF_URL,
        web_workflow: { stage: 'READY_FOR_PLANNING', agreed_price: 3650000, proposed_vehicle_type: 'TRUCK_2.5T', contract_uploaded: true }
      }
    });
    summary.push({ flow: 'BF-02 (Sẵn sàng xếp xe - 1 xe / Nhà xe ngoài)', orderCode: 'NEX-DEF02A', status: 'READY_FOR_PLANNING' });

    await createDemoOrder({
      orderCode: 'NEX-DEF02B',
      customerId: Number(cust1.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locQueVo.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locQueVo.address || locQueVo.name,
      receiverName: 'Vũ Quốc Khánh',
      receiverPhone: '0912000202',
      cargoName: 'Thiết bị điện tử lắp ráp (BF-02 Tách 2 xe: 3.5T + 2.5T)',
      quantity: 45,
      unit: 'Thùng',
      actualWeight: 3800,
      chargeableWeight: 4200,
      lengthCm: 90,
      widthCm: 70,
      heightCm: 70,
      truckTypeRequested: 'TRUCK_3.5T',
      agreedPrice: 7400000,
      status: 'READY_FOR_PLANNING',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 25 * 60000),
      meta: {
        request_split_trucks: true,
        split_details: {
          split_count: 2,
          vehicle_target: 'TRUCK_3.5T',
          split_vehicles: ['TRUCK_3.5T', 'TRUCK_2.5T'],
          reason: 'Cổng kho hẹp — tách 2 xe (xếp đầy Xe 3.5 tấn trước, phần dư sang Xe 2.5 tấn)'
        },
        contract_uploaded: true,
        contract_file: 'hop-dong-NEX-DEF02B.pdf',
        contract_file_data: SAMPLE_PDF_URL,
        web_workflow: {
          stage: 'READY_FOR_PLANNING',
          agreed_price: 7400000,
          proposed_vehicle_type: 'TRUCK_3.5T',
          request_split_trucks: true,
          split_details: {
            split_count: 2,
            vehicle_target: 'TRUCK_3.5T',
            split_vehicles: ['TRUCK_3.5T', 'TRUCK_2.5T'],
            reason: 'Cổng kho hẹp — tách 2 xe (xếp đầy Xe 3.5 tấn trước, phần dư sang Xe 2.5 tấn)'
          },
          contract_uploaded: true
        }
      }
    });
    summary.push({ flow: 'BF-02 (Sẵn sàng xếp xe - Tách 2 xe 3.5T + 2.5T trên 1 đơn)', orderCode: 'NEX-DEF02B', status: 'READY_FOR_PLANNING' });

    // =========================================================================
    // BF-03: THỰC THI DRIVER PWA (XÁC NHẬN CHUYẾN, TẮC THÔNG QUAN, TỪ CHỐI NHẬN)
    // =========================================================================
    const drvA = drivers[0]; // driver01
    const drvB = drivers[1]; // driver #2
    const drvC = drivers[2]; // driver #3
    const drvD = drivers[3]; // driver #4
    const trkA = trucks[0];
    const trkB = trucks[1];
    const trkC = trucks[2];
    const trkD = trucks[3];

    // BF-03A: ASSIGNED (Đợi tài xế xác nhận nhận chuyến -> bấm xác nhận sang Đang vận chuyển)
    const bf03a = await createDemoOrder({
      orderCode: 'NEX-DEF03A',
      customerId: Number(cust1.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locQueVo.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locQueVo.address || locQueVo.name,
      receiverName: 'Hoàng Văn Hùng',
      receiverPhone: '0912000301',
      cargoName: 'Linh kiện bán dẫn (BF-03 Đợi tài xế xác nhận nhận chuyến)',
      quantity: 10,
      unit: 'Kiện',
      actualWeight: 850,
      chargeableWeight: 980,
      agreedPrice: 3100000,
      status: 'ASSIGNED',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 20 * 60000),
      meta: { contract_uploaded: true, contract_file: 'hd-DEF03A.pdf', contract_file_data: SAMPLE_PDF_URL }
    });
    const trip03a = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DEF03A',
        status: 'Assigned',
        planned_start: new Date(now.getTime() + 15 * 60000),
        planned_distance: 42.0,
        planned_duration: 65,
        created_by: BigInt(dispatcherId)
      }
    });
    await prisma.trip_trucks.create({ data: { trip_id: trip03a.id, truck_id: trkA.id, assigned_time: now } });
    await prisma.trip_drivers.create({ data: { trip_id: trip03a.id, driver_id: drvA.id, assigned_time: now } });
    await prisma.trip_stops.createMany({
      data: [
        { trip_id: trip03a.id, sequence: 1, stop_type: 'Pickup', location_id: locNoiBai.id, order_id: bf03a.order.id, planned_arrival: new Date(now.getTime() + 20 * 60000), status: 'Pending' },
        { trip_id: trip03a.id, sequence: 2, stop_type: 'Drop-off', location_id: locQueVo.id, order_id: bf03a.order.id, planned_arrival: new Date(now.getTime() + 85 * 60000), status: 'Pending' }
      ]
    });
    summary.push({
      flow: 'BF-03A (Đợi tài xế xác nhận -> Bắt đầu 4 bước)',
      orderCode: 'NEX-DEF03A',
      tripCode: 'TRIP-DEF03A',
      driver: drvA.users?.username,
      truck: trkA.plate_number
    });

    // BF-03B: Tại điểm lấy hàng #1 (Arrived) -> sẵn sàng bấm Hàng chưa thông quan
    const bf03b = await createDemoOrder({
      orderCode: 'NEX-DEF03B',
      customerId: Number(cust1.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locTienSon.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locTienSon.address || locTienSon.name,
      receiverName: 'Phạm Quang Huy',
      receiverPhone: '0912000302',
      cargoName: 'Mô-đun quang học (BF-03 Test Hàng chưa thông quan)',
      quantity: 10,
      unit: 'Thùng',
      actualWeight: 900,
      chargeableWeight: 1080,
      agreedPrice: 2950000,
      status: 'IN_TRANSIT',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 50 * 60000),
      meta: { contract_uploaded: true, contract_file: 'hd-DEF03B.pdf', contract_file_data: SAMPLE_PDF_URL }
    });
    const trip03b = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DEF03B',
        status: 'In Progress',
        planned_start: new Date(now.getTime() - 45 * 60000),
        planned_distance: 36.5,
        planned_duration: 60,
        created_by: BigInt(dispatcherId)
      }
    });
    await prisma.trip_trucks.create({ data: { trip_id: trip03b.id, truck_id: trkB.id, assigned_time: new Date(now.getTime() - 45 * 60000) } });
    await prisma.trip_drivers.create({ data: { trip_id: trip03b.id, driver_id: drvB.id, assigned_time: new Date(now.getTime() - 45 * 60000) } });
    await prisma.trip_stops.createMany({
      data: [
        { trip_id: trip03b.id, sequence: 1, stop_type: 'Pickup', location_id: locNoiBai.id, order_id: bf03b.order.id, planned_arrival: new Date(now.getTime() - 20 * 60000), actual_arrival: new Date(now.getTime() - 20 * 60000), status: 'Arrived' },
        { trip_id: trip03b.id, sequence: 2, stop_type: 'Drop-off', location_id: locTienSon.id, order_id: bf03b.order.id, planned_arrival: new Date(now.getTime() + 45 * 60000), status: 'Pending' }
      ]
    });
    await prisma.trucks.update({ where: { id: trkB.id }, data: { status: 'On Trip', updated_at: now } });
    summary.push({
      flow: 'BF-03B (Test Tắc thông quan tại Điểm lấy #1)',
      orderCode: 'NEX-DEF03B',
      tripCode: 'TRIP-DEF03B',
      driver: drvB.users?.username,
      truck: trkB.plate_number
    });

    // BF-03C: Tại điểm giao #2 (Arrived > 75 phút) -> cảnh báo chờ quá giờ & Khách không nhận hàng
    const bf03c = await createDemoOrder({
      orderCode: 'NEX-DEF03C',
      customerId: Number(cust2.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locThangLong.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locThangLong.address || locThangLong.name,
      receiverName: 'Đỗ Thanh Tùng',
      receiverPhone: '0912000303',
      cargoName: 'Thiết bị đo lường chính xác (BF-03 Test Khách nhận muộn / Từ chối)',
      quantity: 8,
      unit: 'Kiện',
      actualWeight: 760,
      chargeableWeight: 920,
      agreedPrice: 2800000,
      status: 'IN_TRANSIT',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 140 * 60000),
      meta: { contract_uploaded: true, contract_file: 'hd-DEF03C.pdf', contract_file_data: SAMPLE_PDF_URL }
    });
    const trip03c = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DEF03C',
        status: 'In Progress',
        planned_start: new Date(now.getTime() - 135 * 60000),
        planned_distance: 32.0,
        planned_duration: 55,
        created_by: BigInt(dispatcherId)
      }
    });
    await prisma.trip_trucks.create({ data: { trip_id: trip03c.id, truck_id: trkC.id, assigned_time: new Date(now.getTime() - 135 * 60000) } });
    await prisma.trip_drivers.create({ data: { trip_id: trip03c.id, driver_id: drvC.id, assigned_time: new Date(now.getTime() - 135 * 60000) } });
    await prisma.trip_stops.createMany({
      data: [
        { trip_id: trip03c.id, sequence: 1, stop_type: 'Pickup', location_id: locNoiBai.id, order_id: bf03c.order.id, planned_arrival: new Date(now.getTime() - 120 * 60000), actual_arrival: new Date(now.getTime() - 115 * 60000), status: 'Done' },
        { trip_id: trip03c.id, sequence: 2, stop_type: 'Drop-off', location_id: locThangLong.id, order_id: bf03c.order.id, planned_arrival: new Date(now.getTime() - 80 * 60000), actual_arrival: new Date(now.getTime() - 75 * 60000), status: 'Arrived' }
      ]
    });
    await prisma.trucks.update({ where: { id: trkC.id }, data: { status: 'On Trip', updated_at: now } });
    summary.push({
      flow: 'BF-03C (Test Chờ >60p & Khách không nhận hàng)',
      orderCode: 'NEX-DEF03C',
      tripCode: 'TRIP-DEF03C',
      driver: drvC.users?.username,
      truck: trkC.plate_number
    });

    // =========================================================================
    // BF-04: SỰ CỐ HỎNG XE (ĐỔI XE KHẨN CẤP) & SỰ CỐ HƯ HỎNG + KHIẾU NẠI MANAGER
    // =========================================================================
    const bf04a = await createDemoOrder({
      orderCode: 'NEX-DEF04A',
      customerId: Number(cust1.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locQueVo.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locQueVo.address || locQueVo.name,
      receiverName: 'Ngô Minh Hải',
      receiverPhone: '0912000401',
      cargoName: 'Linh kiện màn hình LED (BF-04 Sự cố hỏng xe cần đổi xe)',
      quantity: 14,
      unit: 'Kiện',
      actualWeight: 1100,
      chargeableWeight: 1250,
      agreedPrice: 3350000,
      status: 'IN_TRANSIT',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 95 * 60000),
      meta: { contract_uploaded: true, contract_file: 'hd-DEF04A.pdf', contract_file_data: SAMPLE_PDF_URL }
    });
    const trip04a = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DEF04A',
        status: 'In Progress',
        planned_start: new Date(now.getTime() - 90 * 60000),
        planned_distance: 45.0,
        planned_duration: 70,
        created_by: BigInt(dispatcherId)
      }
    });
    await prisma.trip_trucks.create({ data: { trip_id: trip04a.id, truck_id: trkD.id, assigned_time: new Date(now.getTime() - 90 * 60000) } });
    await prisma.trip_drivers.create({ data: { trip_id: trip04a.id, driver_id: drvD.id, assigned_time: new Date(now.getTime() - 90 * 60000) } });
    const stop04aPickup = await prisma.trip_stops.create({
      data: { trip_id: trip04a.id, sequence: 1, stop_type: 'Pickup', location_id: locNoiBai.id, order_id: bf04a.order.id, planned_arrival: new Date(now.getTime() - 80 * 60000), actual_arrival: new Date(now.getTime() - 75 * 60000), status: 'Done' }
    });
    await prisma.trip_stops.create({
      data: { trip_id: trip04a.id, sequence: 2, stop_type: 'Drop-off', location_id: locQueVo.id, order_id: bf04a.order.id, planned_arrival: new Date(now.getTime() + 25 * 60000), status: 'Pending' }
    });
    await prisma.incidents.create({
      data: {
        trip_id: trip04a.id,
        trip_stop_id: stop04aPickup.id,
        type: 'Breakdown',
        description: 'Xe bị nổ lốp và hỏng hệ thống làm mát trên cao tốc Nội Bài - Bắc Ninh, cần điều xe thay thế sang tải ngay.',
        photos: [SAMPLE_DOC_URL],
        status: 'Reported',
        cargo_affected: false,
        reported_by: drvD.id,
        reported_time: new Date(now.getTime() - 10 * 60000)
      }
    });
    await prisma.trucks.update({ where: { id: trkD.id }, data: { status: 'On Trip', updated_at: now } });
    summary.push({
      flow: 'BF-04A (Sự cố Hỏng xe -> Đổi xe khẩn cấp + Waybill V2)',
      orderCode: 'NEX-DEF04A',
      tripCode: 'TRIP-DEF04A',
      driver: drvD.users?.username,
      truck: trkD.plate_number
    });

    // BF-04B: Đơn Đã giao + Sự cố hư hỏng leo thang Manager + Khiếu nại bồi thường Pending
    const bf04b = await createDemoOrder({
      orderCode: 'NEX-DEF04B',
      customerId: Number(cust1.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locTienSon.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locTienSon.address || locTienSon.name,
      receiverName: 'Bùi Lan Phương',
      receiverPhone: '0912000402',
      cargoName: 'Thiết bị y tế nhập khẩu (BF-04 Khiếu nại bồi thường chờ Manager duyệt)',
      quantity: 10,
      unit: 'Thùng',
      actualWeight: 620,
      chargeableWeight: 750,
      agreedPrice: 4200000,
      status: 'DELIVERED',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 24 * 3600000),
      meta: { contract_uploaded: true, contract_file: 'hd-DEF04B.pdf', contract_file_data: SAMPLE_PDF_URL }
    });
    const trip04b = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DEF04B',
        status: 'Completed',
        planned_start: new Date(now.getTime() - 22 * 3600000),
        planned_distance: 38.0,
        planned_duration: 60,
        actual_distance: 39.2,
        actual_duration: 64,
        created_by: BigInt(dispatcherId)
      }
    });
    await prisma.trip_trucks.create({ data: { trip_id: trip04b.id, truck_id: trucks[4].id, assigned_time: new Date(now.getTime() - 22 * 3600000), released_time: new Date(now.getTime() - 20 * 3600000) } });
    await prisma.trip_drivers.create({ data: { trip_id: trip04b.id, driver_id: drvA.id, assigned_time: new Date(now.getTime() - 22 * 3600000), released_time: new Date(now.getTime() - 20 * 3600000) } });
    await prisma.trip_stops.create({
      data: { trip_id: trip04b.id, sequence: 1, stop_type: 'Pickup', location_id: locNoiBai.id, order_id: bf04b.order.id, planned_arrival: new Date(now.getTime() - 21 * 3600000), actual_arrival: new Date(now.getTime() - 21 * 3600000), status: 'Done' }
    });
    const stop04bDrop = await prisma.trip_stops.create({
      data: { trip_id: trip04b.id, sequence: 2, stop_type: 'Drop-off', location_id: locTienSon.id, order_id: bf04b.order.id, planned_arrival: new Date(now.getTime() - 20 * 3600000), actual_arrival: new Date(now.getTime() - 20 * 3600000), status: 'Done' }
    });
    const inc04b = await prisma.incidents.create({
      data: {
        trip_id: trip04b.id,
        trip_stop_id: stop04bDrop.id,
        type: 'Cargo Damage',
        description: 'Móp méo 02 thùng ngoài cùng do chằng buộc chưa kỹ khi phanh gấp, đã lập biên bản hiện trường với người nhận.',
        photos: [SAMPLE_DOC_URL],
        status: 'Escalated',
        cargo_affected: true,
        damage_percentage: 15,
        proposed_compensation_amount: BigInt(1500000),
        reported_by: drvA.id,
        escalated_by: BigInt(dispatcherId),
        escalated_time: new Date(now.getTime() - 18 * 3600000),
        escalation_reason: 'Hàng hóa có dấu hiệu hư hỏng vỏ thùng — chuyển Manager thẩm định bồi thường.'
      }
    });
    await prisma.compensation_claims.create({
      data: {
        order_id: bf04b.order.id,
        incident_id: inc04b.id,
        amount: BigInt(1800000),
        reason: 'Yêu cầu bồi thường 02 thùng thiết bị bị móp méo trong quá trình vận chuyển (có ảnh biên bản POD).',
        evidence: SAMPLE_DOC_URL,
        evidence_photos: [SAMPLE_DOC_URL],
        status: 'Pending',
        source: 'Customer',
        claim_type: 'Damage',
        submitted_by_name: 'Bùi Lan Phương',
        submitted_by_phone: '0912000402',
        damage_percentage: 15
      }
    });
    summary.push({
      flow: 'BF-04B (Manager duyệt Sự cố + Khiếu nại bồi thường)',
      orderCode: 'NEX-DEF04B',
      tripCode: 'TRIP-DEF04B',
      trackingPath: `/t/${bf04b.token}`
    });

    // =========================================================================
    // BF-05: HỦY ĐƠN HÀNG (PHÍ HỦY) & ĐƠN HOÀN TẤT PHỤC VỤ KPI DASHBOARD
    // =========================================================================
    await createDemoOrder({
      orderCode: 'NEX-DEF05A',
      customerId: Number(cust2.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locThangLong.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locThangLong.address || locThangLong.name,
      receiverName: 'Trịnh Văn Khánh',
      receiverPhone: '0912000501',
      cargoName: 'Hàng may mặc xuất khẩu (BF-05 Demo Hủy đơn & Phí hủy)',
      quantity: 12,
      unit: 'Thùng',
      actualWeight: 600,
      chargeableWeight: 720,
      agreedPrice: 2700000,
      status: 'READY_FOR_PLANNING',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 15 * 60000),
      meta: {
        contract_uploaded: true,
        contract_file: 'hd-DEF05A.pdf',
        contract_file_data: SAMPLE_PDF_URL,
        web_workflow: { stage: 'READY_FOR_PLANNING', agreed_price: 2700000, contract_uploaded: true }
      }
    });
    summary.push({ flow: 'BF-05A (Demo Hủy đơn & tính bậc phí hủy)', orderCode: 'NEX-DEF05A', status: 'READY_FOR_PLANNING' });

    const bf05b = await createDemoOrder({
      orderCode: 'NEX-DEF05B',
      customerId: Number(cust1.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locQueVo.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locQueVo.address || locQueVo.name,
      receiverName: 'Đặng Thu Trang',
      receiverPhone: '0912000502',
      cargoName: 'Linh kiện điện tử hoàn tất đúng giờ (BF-05 KPI & Tra cứu khách)',
      quantity: 18,
      unit: 'Kiện',
      actualWeight: 1350,
      chargeableWeight: 1500,
      agreedPrice: 3900000,
      status: 'DELIVERED',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 6 * 3600000),
      meta: { contract_uploaded: true, contract_file: 'hd-DEF05B.pdf', contract_file_data: SAMPLE_PDF_URL }
    });
    const trip05b = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DEF05B',
        status: 'Completed',
        planned_start: new Date(now.getTime() - 5 * 3600000),
        planned_distance: 41.5,
        planned_duration: 65,
        actual_distance: 41.8,
        actual_duration: 58,
        created_by: BigInt(dispatcherId)
      }
    });
    await prisma.trip_trucks.create({ data: { trip_id: trip05b.id, truck_id: trucks[4].id, assigned_time: new Date(now.getTime() - 5 * 3600000), released_time: new Date(now.getTime() - 4 * 3600000) } });
    await prisma.trip_drivers.create({ data: { trip_id: trip05b.id, driver_id: drvB.id, assigned_time: new Date(now.getTime() - 5 * 3600000), released_time: new Date(now.getTime() - 4 * 3600000) } });
    await prisma.trip_stops.createMany({
      data: [
        { trip_id: trip05b.id, sequence: 1, stop_type: 'Pickup', location_id: locNoiBai.id, order_id: bf05b.order.id, planned_arrival: new Date(now.getTime() - 4.8 * 3600000), actual_arrival: new Date(now.getTime() - 4.8 * 3600000), status: 'Done' },
        { trip_id: trip05b.id, sequence: 2, stop_type: 'Drop-off', location_id: locQueVo.id, order_id: bf05b.order.id, planned_arrival: new Date(now.getTime() - 3.8 * 3600000), actual_arrival: new Date(now.getTime() - 3.9 * 3600000), status: 'Done' }
      ]
    });
    summary.push({
      flow: 'BF-05B (Hoàn tất đúng giờ -> KPI Dashboard & Tra cứu /t/token)',
      orderCode: 'NEX-DEF05B',
      tripCode: 'TRIP-DEF05B',
      trackingPath: `/t/${bf05b.token}`
    });

    console.log('\n=== SEED THÀNH CÔNG 10 ĐƠN DEMO ĐỦ 5 LUỒNG BẢO VỆ ===');
    console.table(summary);
  } catch (err) {
    console.error('SEED_DEFENSE_ERROR:', err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
