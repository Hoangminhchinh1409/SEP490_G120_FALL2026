/**
 * Khởi tạo dữ liệu demo chuẩn cho Bảo vệ Đồ án (5 luồng chính theo yêu cầu):
 * - Giữ lại các đơn đã hoàn thành (DELIVERED / CLOSED / COMPLETED), dọn sạch toàn bộ đơn/chuyến chưa hoàn thành cũ.
 * - Toàn bộ đơn demo được gán cho dispatcher1 (username: dispatcher, id: 1).
 * - Không tạo tài khoản mới; sử dụng các tài xế & xe tải có sẵn trong DB.
 * - Đảm bảo tài xế có ca làm Approved hôm nay & ngày mai.
 *
 * Cách chạy:
 *   cd BE
 *   node scripts/setupDefenseDemo.js
 */
require('dotenv').config();
const crypto = require('crypto');
const prisma = require('../config/prisma');
const { saveOrderMeta } = require('../services/orderHelperService');

const SAMPLE_DOC_URL = 'https://res.cloudinary.com/demo/image/upload/sample.jpg';
const SAMPLE_PDF_URL = 'https://res.cloudinary.com/demo/image/upload/v1/sample.pdf';

const COMPLETED_ORDER_STATUSES = [
  'DELIVERED',
  'Delivered',
  'CLOSED',
  'Closed',
  'COMPLETED',
  'Completed',
];

function makeToken() {
  return crypto.randomBytes(16).toString('hex');
}

async function cleanupNonCompletedOrdersAndTrips() {
  const nonCompletedOrders = await prisma.orders.findMany({
    where: {
      status: { notIn: COMPLETED_ORDER_STATUSES },
    },
    select: { id: true, order_code: true, status: true },
  });
  const orderIds = nonCompletedOrders.map((o) => o.id);

  // Tìm tất cả các chuyến chưa hoàn thành HOẶC có điểm dừng gắn vào đơn chưa hoàn thành
  const relatedStops = orderIds.length
    ? await prisma.trip_stops.findMany({
        where: { order_id: { in: orderIds } },
        select: { id: true, trip_id: true },
      })
    : [];

  const nonCompletedTrips = await prisma.trips.findMany({
    where: {
      OR: [
        { status: { notIn: ['Completed', 'COMPLETED'] } },
        ...(relatedStops.length
          ? [{ id: { in: [...new Set(relatedStops.map((s) => s.trip_id))] } }]
          : []),
      ],
    },
    select: { id: true, trip_code: true, status: true },
  });
  const tripIds = nonCompletedTrips.map((t) => t.id);

  const stopsOfDeletedTrips = tripIds.length
    ? await prisma.trip_stops.findMany({
        where: { trip_id: { in: tripIds } },
        select: { id: true },
      })
    : [];
  const stopIds = [
    ...new Set([
      ...relatedStops.map((s) => s.id),
      ...stopsOfDeletedTrips.map((s) => s.id),
    ]),
  ];

  // Xóa theo đúng thứ tự khóa ngoại (con -> cha)
  if (orderIds.length || tripIds.length) {
    const incidentsToDelete = tripIds.length || stopIds.length
      ? await prisma.incidents.findMany({
          where: {
            OR: [
              ...(tripIds.length ? [{ trip_id: { in: tripIds } }] : []),
              ...(stopIds.length ? [{ trip_stop_id: { in: stopIds } }] : []),
            ],
          },
          select: { id: true },
        })
      : [];
    const incidentIds = incidentsToDelete.map((i) => i.id);

    await prisma.compensation_claims.deleteMany({
      where: {
        OR: [
          ...(orderIds.length ? [{ order_id: { in: orderIds } }] : []),
          ...(incidentIds.length ? [{ incident_id: { in: incidentIds } }] : []),
        ],
      },
    });

    await prisma.extra_fees.deleteMany({
      where: {
        OR: [
          ...(orderIds.length ? [{ order_id: { in: orderIds } }] : []),
          ...(tripIds.length ? [{ trip_id: { in: tripIds } }] : []),
        ],
      },
    });

    if (orderIds.length || stopIds.length) {
      await prisma.delivery_evidences.deleteMany({
        where: {
          OR: [
            ...(orderIds.length ? [{ order_id: { in: orderIds } }] : []),
            ...(stopIds.length ? [{ trip_stop_id: { in: stopIds } }] : []),
          ],
        },
      });
    }

    if (incidentIds.length) {
      await prisma.incidents.deleteMany({ where: { id: { in: incidentIds } } });
    }
  }

  if (tripIds.length) {
    await prisma.trip_events.deleteMany({ where: { trip_id: { in: tripIds } } });
    await prisma.trip_track_points.deleteMany({ where: { trip_id: { in: tripIds } } });
    await prisma.trip_status_history.deleteMany({ where: { trip_id: { in: tripIds } } });
    await prisma.waybills.deleteMany({ where: { trip_id: { in: tripIds } } });
    await prisma.trip_stops.deleteMany({ where: { trip_id: { in: tripIds } } });
    await prisma.trip_drivers.deleteMany({ where: { trip_id: { in: tripIds } } });
    await prisma.trip_trucks.deleteMany({ where: { trip_id: { in: tripIds } } });
    await prisma.trips.deleteMany({ where: { id: { in: tripIds } } });
  }

  if (orderIds.length) {
    await prisma.trip_stops.deleteMany({ where: { order_id: { in: orderIds } } });
    await prisma.customer_documents.deleteMany({ where: { order_id: { in: orderIds } } });
    await prisma.order_cargos.deleteMany({ where: { order_id: { in: orderIds } } });
    await prisma.order_notes.deleteMany({ where: { order_id: { in: orderIds } } });
    await prisma.order_status_history.deleteMany({ where: { order_id: { in: orderIds } } });
    await prisma.orders.deleteMany({ where: { id: { in: orderIds } } });
  }

  // Giải phóng xe và tài xế đang không bảo trì / không bị khóa
  const now = new Date();
  await prisma.trucks.updateMany({
    where: {
      deleted_at: null,
      status: { notIn: ['MAINTENANCE', 'INACTIVE', 'Maintenance', 'Inactive'] },
    },
    data: { status: 'AVAILABLE', updated_at: now },
  });

  await prisma.driver_profiles.updateMany({
    where: {
      status: { notIn: ['INACTIVE', 'Inactive'] },
    },
    data: { status: 'ACTIVE', updated_at: now },
  });

  console.log(
    `Đã dọn sạch ${orderIds.length} đơn chưa hoàn thành và ${tripIds.length} chuyến liên quan. Giữ nguyên toàn bộ đơn đã hoàn thành.`,
  );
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
        where: { driver_id: driverId, date: dateObj },
      });
      if (existing) {
        if (existing.status !== 'Approved') {
          await prisma.driver_shifts.update({
            where: { id: existing.id },
            data: {
              status: 'Approved',
              reviewed_by: managerId,
              reviewed_at: new Date(),
              updated_at: new Date(),
            },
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
              note: 'Ca làm việc duyệt sẵn phục vụ bảo vệ đồ án',
            },
          });
        } catch (err) {
          console.warn(`Bỏ qua ca trùng driver ${driverId} ngày ${ymd}:`, err.message.slice(0, 80));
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
  cargoType = 'ELECTRONICS',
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
  meta = {},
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
      updated_at: new Date(),
    },
  });

  await prisma.order_cargos.create({
    data: {
      order_id: order.id,
      cargo_name: cargoName,
      cargo_type: cargoType,
      quantity,
      unit,
      actual_weight_kg: actualWeight,
      chargeable_weight_kg: chargeableWeight,
      length_cm: lengthCm,
      width_cm: widthCm,
      height_cm: heightCm,
    },
  });

  await prisma.order_status_history.create({
    data: {
      order_id: order.id,
      status,
      changed_by: BigInt(dispatcherId),
      changed_at: createdAt,
    },
  });

  await saveOrderMeta(
    order.id,
    {
      shipping_direction: 'IMPORT',
      pickup_address: pickupAddress,
      delivery_address: deliveryAddress,
      receiver_name: receiverName,
      receiver_phone: receiverPhone,
      cargo_name: cargoName,
      cargo_type: cargoType,
      package_count: quantity,
      package_unit: unit,
      weight: actualWeight,
      chargeable_weight: chargeableWeight,
      vehicle_type_required: truckTypeRequested,
      proposed_vehicle_type: truckTypeRequested,
      agreed_price: agreedPrice,
      ...meta,
    },
    dispatcherId,
  );

  return { order, token };
}

(async () => {
  try {
    console.log('=== BẮT ĐẦU KHỞI TẠO DỮ LIỆU DEMO BẢO VỆ (DISPATCHER1) ===');
    await cleanupNonCompletedOrdersAndTrips();

    // 1. Tìm đúng tài khoản dispatcher1 (username: dispatcher, full_name: Dispatcher1)
    const dispatcher1 = await prisma.users.findFirst({
      where: {
        role_id: 3,
        OR: [
          { username: 'dispatcher' },
          { full_name: { equals: 'Dispatcher1', mode: 'insensitive' } },
        ],
      },
    });
    if (!dispatcher1) {
      throw new Error('Không tìm thấy tài khoản dispatcher1 (username: dispatcher) trong DB.');
    }
    const dispatcherId = Number(dispatcher1.id);
    console.log('[1] Found dispatcher1:', dispatcher1.username, 'id =', dispatcherId);

    const manager = await prisma.users.findFirst({ where: { role_id: 2 }, orderBy: { id: 'asc' } });
    const managerId = Number(manager?.id || 2);

    // 2. Khách hàng & Địa điểm có sẵn
    const custABC = await prisma.customers.findUnique({ where: { id: 16n } })
      || await prisma.customers.findFirst({ orderBy: { id: 'asc' } });
    const cust2 = await prisma.customers.findUnique({ where: { id: 21n } }) || custABC;

    const locNoiBai = await prisma.locations.findUnique({ where: { id: 1n } });
    const locQueVo = await prisma.locations.findUnique({ where: { id: 25n } });
    const locThangLong = await prisma.locations.findUnique({ where: { id: 23n } });
    const locTienSon = await prisma.locations.findUnique({ where: { id: 28n } });
    console.log('[2] Loaded customers & locations');

    if (!locNoiBai || !locQueVo || !locThangLong || !locTienSon) {
      throw new Error('Thiếu địa điểm chuẩn trong bảng locations (1, 23, 25, 28).');
    }

    // 3. Lấy đúng các tài xế có sẵn (KHÔNG tạo mới)
    const allActiveDrivers = await prisma.driver_profiles.findMany({
      where: { status: { notIn: ['INACTIVE', 'Inactive'] } },
      include: { users: { select: { id: true, username: true, full_name: true, status: true } } },
      orderBy: { id: 'asc' },
    });
    console.log('[3] Active drivers count:', allActiveDrivers.length, '-> ensuring approved shifts...');
    await ensureApprovedShiftsForTodayAndTomorrow(
      allActiveDrivers.map((d) => d.id),
      BigInt(managerId),
    );
    console.log('[4] Approved shifts ensured!');

    const findDriverByUsername = (u) => {
      const found = allActiveDrivers.find((d) => d.users?.username === u);
      if (!found) throw new Error(`Không tìm thấy tài xế có sẵn: ${u}`);
      return found;
    };

    const drvIncident = findDriverByUsername('driver_3446_86');       // Nguyễn Tấn Tài -> Luồng Sự cố
    const drvCancelPaid = findDriverByUsername('driver_6073_45');     // Đỗ Duy Hải -> Luồng Hủy có phí
    const drvCustomsHold = findDriverByUsername('ba_driver');         // BA Test Driver -> Luồng Tắc thông quan
    const drvWaitingFee = findDriverByUsername('drvvuxtrung@nexlog.vn'); // Vũ Đức Trung -> Luồng Khách bận chờ lâu

    // 4. Lấy đúng các xe tải có sẵn (KHÔNG tạo mới)
    const findTruckByPlate = async (plate) => {
      const t = await prisma.trucks.findFirst({ where: { plate_number: plate, deleted_at: null } });
      if (!t) throw new Error(`Không tìm thấy xe có sẵn: ${plate}`);
      return t;
    };

    const trkIncident = await findTruckByPlate('29C-456.78');   // 2.5T -> Luồng Sự cố
    const trkCancelPaid = await findTruckByPlate('29H-996.88'); // 3.5T -> Luồng Hủy có phí
    const trkCustomsHold = await findTruckByPlate('29C-888.99'); // 5T -> Luồng Tắc thông quan
    const trkWaitingFee = await findTruckByPlate('29C-649.48'); // 5T -> Luồng Khách bận chờ lâu

    const now = new Date();
    const summary = [];

    // =========================================================================
    // LUỒNG 3: SỰ CỐ HỎNG XE GIỮA ĐƯỜNG (ĐỂ DISPATCHER1 XỬ LÝ ĐỔI XE KHẨN CẤP)
    // =========================================================================
    const dm03 = await createDemoOrder({
      orderCode: 'NEX-DM03',
      customerId: Number(custABC.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locQueVo.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locQueVo.address || locQueVo.name,
      receiverName: 'Ngô Minh Hải',
      receiverPhone: '0912000301',
      cargoName: 'Linh kiện màn hình LED công nghiệp (Demo Sự cố hỏng xe)',
      cargoType: 'ELECTRONICS',
      quantity: 14,
      unit: 'Kiện',
      actualWeight: 1150,
      chargeableWeight: 1300,
      lengthCm: 80,
      widthCm: 60,
      heightCm: 60,
      truckTypeRequested: 'TRUCK_2.5T',
      agreedPrice: 3450000,
      status: 'IN_TRANSIT',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 90 * 60000),
      meta: {
        customer_email: custABC.email,
        contract_uploaded: true,
        contract_file: 'hop-dong-NEX-DM03.pdf',
        contract_file_data: SAMPLE_PDF_URL,
      },
    });

    const trip03 = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DM03',
        status: 'In Progress',
        planned_start: new Date(now.getTime() - 85 * 60000),
        planned_distance: 44.5,
        planned_duration: 68,
        created_by: BigInt(dispatcherId),
      },
    });
    await prisma.trip_trucks.create({
      data: { trip_id: trip03.id, truck_id: trkIncident.id, assigned_time: new Date(now.getTime() - 85 * 60000) },
    });
    await prisma.trip_drivers.create({
      data: { trip_id: trip03.id, driver_id: drvIncident.id, assigned_time: new Date(now.getTime() - 85 * 60000) },
    });
    const stop03Pickup = await prisma.trip_stops.create({
      data: {
        trip_id: trip03.id,
        sequence: 1,
        stop_type: 'Pickup',
        location_id: locNoiBai.id,
        order_id: dm03.order.id,
        planned_arrival: new Date(now.getTime() - 75 * 60000),
        actual_arrival: new Date(now.getTime() - 72 * 60000),
        status: 'Done',
      },
    });
    await prisma.trip_stops.create({
      data: {
        trip_id: trip03.id,
        sequence: 2,
        stop_type: 'Drop-off',
        location_id: locQueVo.id,
        order_id: dm03.order.id,
        planned_arrival: new Date(now.getTime() + 30 * 60000),
        status: 'Pending',
      },
    });
    await prisma.waybills.create({
      data: {
        trip_id: trip03.id,
        waybill_number: 'WB-DM03-V1',
        issued_by: BigInt(dispatcherId),
        status: 'Valid',
        trip_data_snapshot: {
          version: 1,
          trip_code: 'TRIP-DM03',
          truck_plate: trkIncident.plate_number,
          driver_name: drvIncident.users?.full_name,
          order_codes: ['NEX-DM03'],
        },
      },
    });
    await prisma.incidents.create({
      data: {
        trip_id: trip03.id,
        trip_stop_id: stop03Pickup.id,
        type: 'Breakdown',
        description:
          'Xe tải 29C-456.78 bị nổ lốp sau và quá nhiệt két nước trên cao tốc Nội Bài - Bắc Ninh (km18), không thể tiếp tục di chuyển. Đề nghị điều xe 2.5T/3.5T thay thế sang tải gấp.',
        photos: [SAMPLE_DOC_URL],
        status: 'Reported',
        cargo_affected: false,
        incident_lat: 21.1852,
        incident_lng: 105.9824,
        reported_by: drvIncident.id,
        reported_time: new Date(now.getTime() - 8 * 60000),
      },
    });
    await prisma.trucks.update({
      where: { id: trkIncident.id },
      data: { status: 'On Trip', last_lat: 21.1852, last_lng: 105.9824, last_located_at: now, updated_at: now },
    });
    await prisma.driver_profiles.update({
      where: { id: drvIncident.id },
      data: { status: 'On Trip', updated_at: now },
    });
    summary.push({
      flow: 'Luồng 3: Sự cố hỏng xe (Đổi xe khẩn cấp + Waybill V2)',
      orderCode: 'NEX-DM03',
      tripCode: 'TRIP-DM03',
      status: 'IN_TRANSIT (Incident Reported)',
      driver: `${drvIncident.users?.username} (${drvIncident.users?.full_name})`,
      truck: trkIncident.plate_number,
    });

    // =========================================================================
    // LUỒNG 4A: HỦY ĐƠN KHÔNG PHÍ (TRẠNG THÁI DRAFT - CHƯA ĐIỀU XE)
    // =========================================================================
    await createDemoOrder({
      orderCode: 'NEX-DM04A',
      customerId: Number(cust2.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locThangLong.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locThangLong.address || locThangLong.name,
      receiverName: 'Trịnh Văn Khánh',
      receiverPhone: '0912000401',
      cargoName: 'Hàng may mặc xuất khẩu (Demo Hủy đơn NHÁP - 0 VNĐ)',
      cargoType: 'GENERAL',
      quantity: 12,
      unit: 'Thùng',
      actualWeight: 620,
      chargeableWeight: 750,
      truckTypeRequested: 'TRUCK_2.5T',
      agreedPrice: 0,
      status: 'DRAFT',
      documentStatus: 'Pending',
      createdAt: new Date(now.getTime() - 25 * 60000),
      meta: {
        customer_email: cust2.email,
        web_workflow: { stage: 'NEW_WEB_ORDER' },
      },
    });
    summary.push({
      flow: 'Luồng 4A: Hủy đơn KHÔNG phí (Draft -> 0 VNĐ)',
      orderCode: 'NEX-DM04A',
      tripCode: '-',
      status: 'DRAFT',
      driver: '-',
      truck: '-',
    });

    // =========================================================================
    // LUỒNG 4B: HỦY ĐƠN CÓ PHÍ (ĐANG ĐI LẤY HÀNG - ACCEPTED, CHƯA BỐC HÀNG)
    // =========================================================================
    const dm04b = await createDemoOrder({
      orderCode: 'NEX-DM04B',
      customerId: Number(custABC.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locTienSon.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locTienSon.address || locTienSon.name,
      receiverName: 'Lê Hoàng Đức',
      receiverPhone: '0912000402',
      cargoName: 'Thiết bị cơ khí chính xác (Demo Hủy đơn ĐANG LẤY HÀNG - Có phí 500k)',
      cargoType: 'GENERAL',
      quantity: 18,
      unit: 'Kiện',
      actualWeight: 1850,
      chargeableWeight: 2100,
      truckTypeRequested: 'TRUCK_3.5T',
      agreedPrice: 4100000,
      status: 'ACCEPTED',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 40 * 60000),
      meta: {
        customer_email: custABC.email,
        contract_uploaded: true,
        contract_file: 'hop-dong-NEX-DM04B.pdf',
        contract_file_data: SAMPLE_PDF_URL,
      },
    });
    const trip04b = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DM04B',
        status: 'In Progress',
        planned_start: new Date(now.getTime() - 20 * 60000),
        planned_distance: 38.0,
        planned_duration: 60,
        created_by: BigInt(dispatcherId),
      },
    });
    await prisma.trip_trucks.create({
      data: { trip_id: trip04b.id, truck_id: trkCancelPaid.id, assigned_time: new Date(now.getTime() - 30 * 60000) },
    });
    await prisma.trip_drivers.create({
      data: { trip_id: trip04b.id, driver_id: drvCancelPaid.id, assigned_time: new Date(now.getTime() - 30 * 60000) },
    });
    await prisma.trip_stops.createMany({
      data: [
        {
          trip_id: trip04b.id,
          sequence: 1,
          stop_type: 'Pickup',
          location_id: locNoiBai.id,
          order_id: dm04b.order.id,
          planned_arrival: new Date(now.getTime() + 10 * 60000),
          status: 'Pending',
        },
        {
          trip_id: trip04b.id,
          sequence: 2,
          stop_type: 'Drop-off',
          location_id: locTienSon.id,
          order_id: dm04b.order.id,
          planned_arrival: new Date(now.getTime() + 70 * 60000),
          status: 'Pending',
        },
      ],
    });
    await prisma.trucks.update({
      where: { id: trkCancelPaid.id },
      data: { status: 'On Trip', updated_at: now },
    });
    await prisma.driver_profiles.update({
      where: { id: drvCancelPaid.id },
      data: { status: 'On Trip', updated_at: now },
    });
    summary.push({
      flow: 'Luồng 4B: Hủy đơn CÓ phí (Xe đang đi lấy hàng -> 500.000 VNĐ + giải phóng xe)',
      orderCode: 'NEX-DM04B',
      tripCode: 'TRIP-DM04B',
      status: 'ACCEPTED (Chưa bốc hàng)',
      driver: `${drvCancelPaid.users?.username} (${drvCancelPaid.users?.full_name})`,
      truck: trkCancelPaid.plate_number,
    });

    // =========================================================================
    // LUỒNG 5A: XE ĐẾN LẤY HÀNG NHƯNG HÀNG TRỤC TRẶC CHƯA ĐƯỢC THÔNG QUAN
    // =========================================================================
    const dm05a = await createDemoOrder({
      orderCode: 'NEX-DM05A',
      customerId: Number(custABC.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locTienSon.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locTienSon.address || locTienSon.name,
      receiverName: 'Phạm Quang Huy',
      receiverPhone: '0912000501',
      cargoName: 'Mô-đun quang học nhập khẩu (Demo Hàng trục trặc chưa thông quan)',
      cargoType: 'ELECTRONICS',
      quantity: 10,
      unit: 'Thùng',
      actualWeight: 950,
      chargeableWeight: 1120,
      truckTypeRequested: 'TRUCK_5T',
      agreedPrice: 3600000,
      status: 'ACCEPTED',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 55 * 60000),
      meta: {
        customer_email: custABC.email,
        contract_uploaded: true,
        contract_file: 'hop-dong-NEX-DM05A.pdf',
        contract_file_data: SAMPLE_PDF_URL,
      },
    });
    const trip05a = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DM05A',
        status: 'In Progress',
        planned_start: new Date(now.getTime() - 45 * 60000),
        planned_distance: 36.5,
        planned_duration: 60,
        created_by: BigInt(dispatcherId),
      },
    });
    await prisma.trip_trucks.create({
      data: { trip_id: trip05a.id, truck_id: trkCustomsHold.id, assigned_time: new Date(now.getTime() - 45 * 60000) },
    });
    await prisma.trip_drivers.create({
      data: { trip_id: trip05a.id, driver_id: drvCustomsHold.id, assigned_time: new Date(now.getTime() - 45 * 60000) },
    });
    const stop05aPickup = await prisma.trip_stops.create({
      data: {
        trip_id: trip05a.id,
        sequence: 1,
        stop_type: 'Pickup',
        location_id: locNoiBai.id,
        order_id: dm05a.order.id,
        planned_arrival: new Date(now.getTime() - 20 * 60000),
        actual_arrival: new Date(now.getTime() - 18 * 60000),
        status: 'Arrived',
      },
    });
    await prisma.trip_stops.create({
      data: {
        trip_id: trip05a.id,
        sequence: 2,
        stop_type: 'Drop-off',
        location_id: locTienSon.id,
        order_id: dm05a.order.id,
        planned_arrival: new Date(now.getTime() + 45 * 60000),
        status: 'Pending',
      },
    });
    await prisma.trip_events.create({
      data: {
        client_action_id: crypto.randomUUID(),
        trip_id: trip05a.id,
        trip_stop_id: stop05aPickup.id,
        driver_id: drvCustomsHold.id,
        event_type: 'Arrived',
        phone_time: new Date(now.getTime() - 18 * 60000),
      },
    });
    await prisma.trucks.update({
      where: { id: trkCustomsHold.id },
      data: { status: 'On Trip', updated_at: now },
    });
    await prisma.driver_profiles.update({
      where: { id: drvCustomsHold.id },
      data: { status: 'On Trip', updated_at: now },
    });
    summary.push({
      flow: 'Luồng 5A: Xe đến lấy -> Hàng trục trặc CHƯA THÔNG QUAN',
      orderCode: 'NEX-DM05A',
      tripCode: 'TRIP-DM05A',
      status: 'ACCEPTED (Pickup Arrived 18p)',
      driver: `${drvCustomsHold.users?.username} (${drvCustomsHold.users?.full_name})`,
      truck: trkCustomsHold.plate_number,
    });

    // =========================================================================
    // LUỒNG 5B: XE ĐẾN LẤY NHƯNG KHÁCH BẬN KHÔNG LẤY ĐƯỢC HÀNG NGAY (CHỜ > 60P -> PHÍ CHỜ)
    // =========================================================================
    const dm05b = await createDemoOrder({
      orderCode: 'NEX-DM05B',
      customerId: Number(cust2.id),
      dispatcherId,
      pickupLocationId: Number(locNoiBai.id),
      deliveryLocationId: Number(locThangLong.id),
      pickupAddress: locNoiBai.address || locNoiBai.name,
      deliveryAddress: locThangLong.address || locThangLong.name,
      receiverName: 'Đỗ Thanh Tùng',
      receiverPhone: '0912000502',
      cargoName: 'Thiết bị đo lường chính xác (Demo Khách bận chờ quá 60p -> Phụ phí chờ)',
      cargoType: 'FRAGILE',
      quantity: 8,
      unit: 'Kiện',
      actualWeight: 780,
      chargeableWeight: 940,
      truckTypeRequested: 'TRUCK_5T',
      agreedPrice: 3200000,
      status: 'ACCEPTED',
      documentStatus: 'Approved',
      createdAt: new Date(now.getTime() - 130 * 60000),
      meta: {
        customer_email: cust2.email,
        contract_uploaded: true,
        contract_file: 'hop-dong-NEX-DM05B.pdf',
        contract_file_data: SAMPLE_PDF_URL,
      },
    });
    const trip05b = await prisma.trips.create({
      data: {
        trip_code: 'TRIP-DM05B',
        status: 'In Progress',
        planned_start: new Date(now.getTime() - 115 * 60000),
        planned_distance: 32.0,
        planned_duration: 55,
        created_by: BigInt(dispatcherId),
      },
    });
    await prisma.trip_trucks.create({
      data: { trip_id: trip05b.id, truck_id: trkWaitingFee.id, assigned_time: new Date(now.getTime() - 115 * 60000) },
    });
    await prisma.trip_drivers.create({
      data: { trip_id: trip05b.id, driver_id: drvWaitingFee.id, assigned_time: new Date(now.getTime() - 115 * 60000) },
    });
    const arrivedAt5b = new Date(now.getTime() - 95 * 60000); // Đã chờ 95 phút (> 60p miễn phí => 2 block 30p = 200.000đ)
    const stop05bPickup = await prisma.trip_stops.create({
      data: {
        trip_id: trip05b.id,
        sequence: 1,
        stop_type: 'Pickup',
        location_id: locNoiBai.id,
        order_id: dm05b.order.id,
        planned_arrival: new Date(now.getTime() - 100 * 60000),
        actual_arrival: arrivedAt5b,
        status: 'Arrived',
      },
    });
    await prisma.trip_stops.create({
      data: {
        trip_id: trip05b.id,
        sequence: 2,
        stop_type: 'Drop-off',
        location_id: locThangLong.id,
        order_id: dm05b.order.id,
        planned_arrival: new Date(now.getTime() + 30 * 60000),
        status: 'Pending',
      },
    });
    await prisma.trip_events.create({
      data: {
        client_action_id: crypto.randomUUID(),
        trip_id: trip05b.id,
        trip_stop_id: stop05bPickup.id,
        driver_id: drvWaitingFee.id,
        event_type: 'Arrived',
        phone_time: arrivedAt5b,
      },
    });
    await prisma.trucks.update({
      where: { id: trkWaitingFee.id },
      data: { status: 'On Trip', updated_at: now },
    });
    await prisma.driver_profiles.update({
      where: { id: drvWaitingFee.id },
      data: { status: 'On Trip', updated_at: now },
    });
    summary.push({
      flow: 'Luồng 5B: Xe đến lấy -> Khách bận chờ 95p (>60p -> gợi ý phí chờ 200k)',
      orderCode: 'NEX-DM05B',
      tripCode: 'TRIP-DM05B',
      status: 'ACCEPTED (Pickup Arrived 95p)',
      driver: `${drvWaitingFee.users?.username} (${drvWaitingFee.users?.full_name})`,
      truck: trkWaitingFee.plate_number,
    });

    console.log('\n=== SEED THÀNH CÔNG 5 ĐƠN DEMO (ALL UNDER dispatcher1) ===');
    console.table(summary);

    const finalOrderCounts = await prisma.orders.groupBy({ by: ['status'], _count: { _all: true } });
    console.log('Tổng hợp trạng thái đơn hàng hiện tại trong DB:', finalOrderCounts);
  } catch (err) {
    console.error('SETUP_DEFENSE_DEMO_ERROR:', err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
    process.exit(process.exitCode || 0);
  }
})();
