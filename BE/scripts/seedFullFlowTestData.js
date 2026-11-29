require('dotenv').config();
const crypto = require('crypto');
const prisma = require('../config/prisma');
const {
  generateTrackingToken,
  ensureNexOrderCode,
  saveOrderMeta
} = require('../services/orderHelperService');

const dt = (iso) => new Date(iso);
const makeToken43 = () => {
  const raw = String(generateTrackingToken() || '').trim();
  return raw.length === 43 ? raw : crypto.randomBytes(32).toString('base64url').slice(0, 43);
};

async function clearOperationalData() {
  await prisma.$transaction(async (tx) => {
    await tx.compensation_claims.deleteMany();
    await tx.delivery_evidences.deleteMany();
    await tx.incidents.deleteMany();
    await tx.waybills.deleteMany();
    await tx.trip_events.deleteMany();
    await tx.trip_track_points.deleteMany();
    await tx.trip_status_history.deleteMany();
    await tx.trip_trucks.deleteMany();
    await tx.trip_drivers.deleteMany();
    await tx.trip_stops.deleteMany();
    await tx.extra_fees.deleteMany();
    await tx.customer_documents.deleteMany();
    await tx.order_cargos.deleteMany();
    await tx.order_notes.deleteMany();
    await tx.order_status_history.deleteMany();
    await tx.trips.deleteMany();
    await tx.orders.deleteMany();
    await tx.notifications.deleteMany({
      where: {
        target_type: {
          in: ['ORDER', 'TRIP', 'INCIDENT', 'CLAIM', 'Order', 'Trip', 'Incident', 'Claim']
        }
      }
    });
    await tx.trucks.updateMany({
      where: {
        deleted_at: null,
        status: { notIn: ['MAINTENANCE', 'INACTIVE'] }
      },
      data: { status: 'AVAILABLE', updated_at: new Date() }
    });
    await tx.driver_profiles.updateMany({
      where: { status: { notIn: ['INACTIVE', 'SUSPENDED', 'LEAVE'] } },
      data: { status: 'ACTIVE', last_trip_ended_at: null, updated_at: new Date() }
    });
  }, { maxWait: 10000, timeout: 60000 });
}

async function createOrderWithCargo({
  order_code,
  order_type = 'Import',
  customer_id,
  pickup_location_id,
  delivery_location_id,
  receiver_name,
  receiver_phone,
  source = 'Web',
  agreed_price,
  customer_agrees_to_grouping = false,
  responsible_dispatcher_id = 1,
  contract_id = null,
  vendor_id = null,
  vendor_tracking_code = null,
  vendor_pod_file = null,
  refusal_reason = null,
  refusal_photo = null,
  document_status = 'Approved',
  cancellation_reason = null,
  cancellation_fee = null,
  is_closed = false,
  status,
  created_at,
  updated_at,
  requested_pickup_date,
  ready_for_planning_at = null,
  truck_type_requested = 'TRUCK_2.5T',
  waiting_too_long = false,
  late_risk = false,
  cargo = {},
  status_history = [],
  meta = {}
}) {
  const safeCode = ensureNexOrderCode(order_code);
  const order = await prisma.orders.create({
    data: {
      order_code: safeCode,
      hawb_number: `HAWB-${safeCode.replace('NEX-', '')}`,
      customer_id: BigInt(customer_id),
      pickup_location_id: BigInt(pickup_location_id),
      delivery_location_id: BigInt(delivery_location_id),
      receiver_name,
      receiver_phone,
      source,
      agreed_price: BigInt(agreed_price),
      customer_agrees_to_grouping,
      responsible_dispatcher_id: BigInt(responsible_dispatcher_id),
      contract_id: contract_id ? BigInt(contract_id) : null,
      vendor_id: vendor_id ? BigInt(vendor_id) : null,
      vendor_tracking_code,
      vendor_pod_file,
      refusal_reason,
      refusal_photo,
      tracking_token: makeToken43(),
      tracking_token_expiry: dt('2026-12-31T23:59:59+07:00'),
      document_status,
      cancellation_reason,
      cancellation_fee: cancellation_fee !== null ? BigInt(cancellation_fee) : null,
      is_closed,
      status,
      created_by: BigInt(responsible_dispatcher_id),
      created_at,
      updated_at: updated_at || created_at,
      order_type,
      requested_pickup_date,
      ready_for_planning_at,
      truck_type_requested,
      waiting_too_long,
      late_risk
    }
  });

  await prisma.order_cargos.create({
    data: {
      order_id: order.id,
      cargo_type: cargo.cargo_type || 'General Cargo',
      cargo_name: cargo.cargo_name || 'Linh kiện điện tử đóng kiện',
      quantity: cargo.quantity || 10,
      unit: cargo.unit || 'Kiện',
      actual_weight_kg: cargo.actual_weight_kg || 1200,
      length_cm: cargo.length_cm || 120,
      width_cm: cargo.width_cm || 100,
      height_cm: cargo.height_cm || 90,
      specification: cargo.specification || 'Pallet gỗ chuẩn hàng không',
      stackable: cargo.stackable !== undefined ? cargo.stackable : true,
      chargeable_weight_kg: cargo.chargeable_weight_kg || cargo.actual_weight_kg || 1200,
      declared_value: BigInt(cargo.declared_value || 50000000),
      special_request_note: cargo.special_request_note || null
    }
  });

  if (status_history.length > 0) {
    await prisma.order_status_history.createMany({
      data: status_history.map((h) => ({
        order_id: order.id,
        status: h.status,
        changed_by: BigInt(h.changed_by || responsible_dispatcher_id),
        changed_at: h.changed_at
      }))
    });
  }

  await saveOrderMeta(order.id, {
    shipping_direction: order_type === 'Export' ? 'EXPORT' : 'IMPORT',
    vehicle_type_required: truck_type_requested,
    ...meta
  });

  return order;
}

async function createCompletedTripWithEvents({
  trip_code,
  planned_start,
  planned_distance = 28.5,
  planned_duration = 55,
  actual_distance = 29.2,
  actual_duration = 58,
  created_by,
  truck_id,
  driver_id,
  stops,
  completed_at,
  waybill_number,
  extra_truck_replacement = null
}) {
  const trip = await prisma.trips.create({
    data: {
      trip_code,
      planned_start,
      planned_distance,
      planned_duration,
      actual_distance,
      actual_duration,
      status: 'Completed',
      created_by: BigInt(created_by),
      created_at: planned_start,
      updated_at: completed_at
    }
  });

  await prisma.trip_drivers.create({
    data: {
      trip_id: trip.id,
      driver_id: BigInt(driver_id),
      driver_role: 'Primary',
      assignment_type: 'Original',
      assigned_time: planned_start,
      released_time: completed_at
    }
  });

  if (extra_truck_replacement) {
    await prisma.trip_trucks.create({
      data: {
        trip_id: trip.id,
        truck_id: BigInt(extra_truck_replacement.old_truck_id),
        assignment_type: 'Original',
        assigned_time: planned_start,
        released_time: extra_truck_replacement.replaced_at,
        replacement_reason: extra_truck_replacement.reason
      }
    });
    await prisma.trip_trucks.create({
      data: {
        trip_id: trip.id,
        truck_id: BigInt(truck_id),
        assignment_type: 'Replacement',
        assigned_time: extra_truck_replacement.replaced_at,
        released_time: completed_at
      }
    });
  } else {
    await prisma.trip_trucks.create({
      data: {
        trip_id: trip.id,
        truck_id: BigInt(truck_id),
        assignment_type: 'Original',
        assigned_time: planned_start,
        released_time: completed_at
      }
    });
  }

  const createdStops = [];
  for (let i = 0; i < stops.length; i += 1) {
    const s = stops[i];
    const stopRow = await prisma.trip_stops.create({
      data: {
        trip_id: trip.id,
        order_id: s.order_id,
        sequence: i + 1,
        stop_type: s.stop_type,
        location_id: BigInt(s.location_id),
        planned_arrival: s.planned_arrival,
        actual_arrival: s.actual_arrival || s.planned_arrival,
        distance_from_previous_stop: i === 0 ? 0 : 18.5,
        status: 'Completed'
      }
    });
    createdStops.push(stopRow);

    const baseTime = new Date(s.planned_arrival).getTime();
    const events = ['ARRIVED', 'LOADING', 'LOADED', 'DEPARTED'];
    for (let eIdx = 0; eIdx < events.length; eIdx += 1) {
      const evTime = new Date(baseTime + eIdx * 8 * 60 * 1000);
      await prisma.trip_events.create({
        data: {
          client_action_id: crypto.randomUUID(),
          trip_id: trip.id,
          trip_stop_id: stopRow.id,
          driver_id: BigInt(driver_id),
          event_type: events[eIdx],
          phone_time: evTime,
          received_time: evTime,
          latitude: 21.2187 + i * 0.02,
          longitude: 105.8042 + i * 0.03
        }
      });
    }

    await prisma.delivery_evidences.create({
      data: {
        trip_stop_id: stopRow.id,
        order_id: s.order_id,
        type: s.stop_type === 'Pickup' ? 'Seal' : 'POD',
        file_link: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
        file_type: 'jpg',
        file_size: 245000,
        seal_number: s.stop_type === 'Pickup' ? `SEAL-${trip_code}` : null,
        receiver_name: s.stop_type === 'Delivery' ? s.receiver_name || 'Người nhận' : null,
        captured_time: new Date(baseTime + 20 * 60 * 1000),
        latitude: 21.2187 + i * 0.02,
        longitude: 105.8042 + i * 0.03
      }
    });
  }

  await prisma.trip_status_history.createMany({
    data: [
      { trip_id: trip.id, status: 'Assigned', changed_by: BigInt(created_by), changed_at: planned_start },
      { trip_id: trip.id, status: 'Accepted', changed_by: BigInt(created_by), changed_at: new Date(planned_start.getTime() + 10 * 60000) },
      { trip_id: trip.id, status: 'In Progress', changed_by: BigInt(created_by), changed_at: new Date(planned_start.getTime() + 20 * 60000) },
      { trip_id: trip.id, status: 'Completed', changed_by: BigInt(created_by), changed_at: completed_at }
    ]
  });

  if (extra_truck_replacement) {
    await prisma.waybills.create({
      data: {
        trip_id: trip.id,
        waybill_number: `${waybill_number}-V1`,
        issue_time: planned_start,
        issued_by: BigInt(created_by),
        status: 'Superseded',
        trip_data_snapshot: { trip_code, version: 1, truck_id: extra_truck_replacement.old_truck_id }
      }
    });
  }

  await prisma.waybills.create({
    data: {
      trip_id: trip.id,
      waybill_number,
      issue_time: extra_truck_replacement ? extra_truck_replacement.replaced_at : planned_start,
      issued_by: BigInt(created_by),
      status: 'Valid',
      trip_data_snapshot: { trip_code, version: extra_truck_replacement ? 2 : 1, truck_id }
    }
  });

  return { trip, createdStops };
}

async function main() {
  console.log('1. Clearing existing operational data...');
  await clearOperationalData();

  console.log('2. Seeding Wave 1 (Early Nov: 02/11 - 08/11)...');
  // 3 CLOSED orders with e-Invoices + 1 COMPLETED + 1 CANCELLED
  const o110101 = await createOrderWithCargo({
    order_code: 'NEX-110101',
    order_type: 'Import',
    customer_id: 16, // MST 0101234567
    pickup_location_id: 1,
    delivery_location_id: 23,
    receiver_name: 'Trần Minh Quang',
    receiver_phone: '0912001101',
    agreed_price: 8500000,
    responsible_dispatcher_id: 1,
    contract_id: 9,
    is_closed: true,
    status: 'CLOSED',
    created_at: dt('2026-11-02T08:30:00+07:00'),
    updated_at: dt('2026-11-03T16:45:00+07:00'),
    requested_pickup_date: dt('2026-11-03T08:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-02T14:00:00+07:00'),
    truck_type_requested: 'TRUCK_2.5T',
    cargo: { cargo_name: 'Thiết bị bán dẫn Cleanroom', actual_weight_kg: 1850, quantity: 12, declared_value: 250000000 },
    status_history: [
      { status: 'DRAFT', changed_at: dt('2026-11-02T08:30:00+07:00') },
      { status: 'CONFIRMED', changed_at: dt('2026-11-02T11:00:00+07:00') },
      { status: 'READY_FOR_PLANNING', changed_at: dt('2026-11-02T14:00:00+07:00') },
      { status: 'ASSIGNED', changed_at: dt('2026-11-02T16:00:00+07:00') },
      { status: 'IN_TRANSIT', changed_at: dt('2026-11-03T08:30:00+07:00') },
      { status: 'DELIVERED', changed_at: dt('2026-11-03T11:30:00+07:00') },
      { status: 'CLOSED', changed_at: dt('2026-11-03T16:45:00+07:00') }
    ],
    meta: {
      invoice_status: 'ISSUED_TO_ACCOUNTING',
      invoice_number: 'HD-2026-11001',
      invoice_issued_at: '2026-11-03T16:45:00.000Z',
      authorized_bank: 'Vietcombank',
      accounting_email: 'customer@abc.vn',
      invoice: {
        invoice_number: 'HD-2026-11001',
        vat_rate: 8,
        vat_amount: 704000,
        total_amount: 9504000,
        authorized_bank: 'Vietcombank',
        accounting_email: 'customer@abc.vn',
        issued_at: '2026-11-03T16:45:00.000Z',
        issued_by: 'Bộ phận Điều phối / Kế toán vận tải',
        status: 'ISSUED_TO_ACCOUNTING',
        notes: 'Cước vận chuyển + 300.000 VNĐ phụ phí chờ kho'
      }
    }
  });
  const t1101 = await createCompletedTripWithEvents({
    trip_code: 'TRIP-1101',
    planned_start: dt('2026-11-03T08:00:00+07:00'),
    completed_at: dt('2026-11-03T11:30:00+07:00'),
    created_by: 1,
    truck_id: 26,
    driver_id: 6,
    waybill_number: 'WB-2026-1101',
    stops: [
      { order_id: o110101.id, stop_type: 'Pickup', location_id: 1, planned_arrival: dt('2026-11-03T08:15:00+07:00') },
      { order_id: o110101.id, stop_type: 'Delivery', location_id: 23, planned_arrival: dt('2026-11-03T11:00:00+07:00'), receiver_name: 'Trần Minh Quang' }
    ]
  });
  await prisma.extra_fees.create({
    data: {
      order_id: o110101.id,
      trip_id: t1101.trip.id,
      fee_type: 'Waiting',
      amount: BigInt(300000),
      reason: 'Chờ làm thủ tục hải quan tại cổng KCN Thăng Long 90 phút',
      recorded_by: BigInt(1),
      confirmed_by: BigInt(1),
      confirmed_time: dt('2026-11-03T14:00:00+07:00'),
      created_at: dt('2026-11-03T12:00:00+07:00'),
      status: 'Confirmed'
    }
  });

  const o110102 = await createOrderWithCargo({
    order_code: 'NEX-110102',
    order_type: 'Export',
    customer_id: 22, // MST 0900111222
    pickup_location_id: 25,
    delivery_location_id: 29,
    receiver_name: 'Kho ALS Bắc Ninh',
    receiver_phone: '0912001102',
    agreed_price: 6200000,
    responsible_dispatcher_id: 19,
    contract_id: 10,
    is_closed: true,
    status: 'CLOSED',
    created_at: dt('2026-11-04T09:00:00+07:00'),
    updated_at: dt('2026-11-05T15:00:00+07:00'),
    requested_pickup_date: dt('2026-11-05T07:30:00+07:00'),
    ready_for_planning_at: dt('2026-11-04T15:00:00+07:00'),
    truck_type_requested: 'TRUCK_3.5T',
    cargo: { cargo_name: 'Linh kiện màn hình OLED', actual_weight_kg: 2400, quantity: 16, declared_value: 180000000 },
    meta: {
      invoice_status: 'ISSUED_TO_ACCOUNTING',
      invoice_number: 'HD-2026-11002',
      invoice_issued_at: '2026-11-05T15:00:00.000Z',
      invoice: {
        invoice_number: 'HD-2026-11002',
        vat_rate: 8,
        vat_amount: 496000,
        total_amount: 6696000,
        authorized_bank: 'Techcombank',
        accounting_email: 'ba.test@example.com',
        issued_at: '2026-11-05T15:00:00.000Z',
        issued_by: 'Bộ phận Điều phối / Kế toán vận tải',
        status: 'ISSUED_TO_ACCOUNTING',
        notes: 'Hóa đơn tuyến Quế Võ - ALSB'
      }
    }
  });
  await createCompletedTripWithEvents({
    trip_code: 'TRIP-1102',
    planned_start: dt('2026-11-05T07:30:00+07:00'),
    completed_at: dt('2026-11-05T11:00:00+07:00'),
    created_by: 19,
    truck_id: 28,
    driver_id: 15,
    waybill_number: 'WB-2026-1102',
    stops: [
      { order_id: o110102.id, stop_type: 'Pickup', location_id: 25, planned_arrival: dt('2026-11-05T07:45:00+07:00') },
      { order_id: o110102.id, stop_type: 'Delivery', location_id: 29, planned_arrival: dt('2026-11-05T10:30:00+07:00'), receiver_name: 'Thủ kho ALSB' }
    ]
  });

  const o110103 = await createOrderWithCargo({
    order_code: 'NEX-110103',
    order_type: 'Import',
    customer_id: 23, // MST 0987654321
    pickup_location_id: 1,
    delivery_location_id: 28,
    receiver_name: 'Lê Thu Hà',
    receiver_phone: '0912001103',
    agreed_price: 11200000,
    responsible_dispatcher_id: 21,
    contract_id: 11,
    is_closed: true,
    status: 'CLOSED',
    created_at: dt('2026-11-06T08:00:00+07:00'),
    updated_at: dt('2026-11-07T17:30:00+07:00'),
    requested_pickup_date: dt('2026-11-07T08:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-06T14:00:00+07:00'),
    truck_type_requested: 'TRUCK_5T',
    cargo: { cargo_name: 'Máy đo kiểm công nghiệp chính xác', actual_weight_kg: 3800, quantity: 6, declared_value: 420000000 },
    meta: {
      invoice_status: 'ISSUED_TO_ACCOUNTING',
      invoice_number: 'HD-2026-11003',
      invoice_issued_at: '2026-11-07T17:30:00.000Z',
      invoice: {
        invoice_number: 'HD-2026-11003',
        vat_rate: 8,
        vat_amount: 896000,
        total_amount: 12096000,
        authorized_bank: 'BIDV',
        accounting_email: 'tester.senior@nexlog.vn',
        issued_at: '2026-11-07T17:30:00.000Z',
        issued_by: 'Bộ phận Điều phối / Kế toán vận tải',
        status: 'ISSUED_TO_ACCOUNTING',
        notes: 'Vận chuyển thiết bị nặng từ ALSC đi KCN Tiên Sơn'
      }
    }
  });
  await createCompletedTripWithEvents({
    trip_code: 'TRIP-1103',
    planned_start: dt('2026-11-07T08:00:00+07:00'),
    completed_at: dt('2026-11-07T12:15:00+07:00'),
    created_by: 21,
    truck_id: 14,
    driver_id: 16,
    waybill_number: 'WB-2026-1103',
    stops: [
      { order_id: o110103.id, stop_type: 'Pickup', location_id: 1, planned_arrival: dt('2026-11-07T08:15:00+07:00') },
      { order_id: o110103.id, stop_type: 'Delivery', location_id: 28, planned_arrival: dt('2026-11-07T11:45:00+07:00'), receiver_name: 'Lê Thu Hà' }
    ]
  });

  // Order DELIVERED waiting to be invoiced & closed
  const o110104 = await createOrderWithCargo({
    order_code: 'NEX-110104',
    order_type: 'Import',
    customer_id: 21, // MST 1203914810
    pickup_location_id: 30,
    delivery_location_id: 22,
    receiver_name: 'Hoàng Minh Chính',
    receiver_phone: '0902288358',
    agreed_price: 7400000,
    responsible_dispatcher_id: 22,
    contract_id: 10,
    is_closed: false,
    status: 'DELIVERED',
    created_at: dt('2026-11-07T09:00:00+07:00'),
    updated_at: dt('2026-11-08T16:00:00+07:00'),
    requested_pickup_date: dt('2026-11-08T08:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-07T14:00:00+07:00'),
    truck_type_requested: 'TRUCK_2.5T',
    cargo: { cargo_name: 'Phụ tùng tự động hóa', actual_weight_kg: 1450, quantity: 8, declared_value: 95000000 }
  });
  await createCompletedTripWithEvents({
    trip_code: 'TRIP-1104',
    planned_start: dt('2026-11-08T08:00:00+07:00'),
    completed_at: dt('2026-11-08T15:30:00+07:00'),
    created_by: 22,
    truck_id: 27,
    driver_id: 17,
    waybill_number: 'WB-2026-1104',
    stops: [
      { order_id: o110104.id, stop_type: 'Pickup', location_id: 30, planned_arrival: dt('2026-11-08T08:30:00+07:00') },
      { order_id: o110104.id, stop_type: 'Delivery', location_id: 22, planned_arrival: dt('2026-11-08T15:00:00+07:00'), receiver_name: 'Hoàng Minh Chính' }
    ]
  });

  // Cancelled order with contract tier fee
  await createOrderWithCargo({
    order_code: 'NEX-110105',
    order_type: 'Export',
    customer_id: 16,
    pickup_location_id: 23,
    delivery_location_id: 1,
    receiver_name: 'Kho ALSC Nội Bài',
    receiver_phone: '0912001105',
    agreed_price: 5000000,
    responsible_dispatcher_id: 1,
    contract_id: 9,
    cancellation_reason: 'Khách hàng hoãn lịch bay xuất khẩu trước giờ xe lăn bánh 6 giờ',
    cancellation_fee: 1000000,
    status: 'CANCELLED',
    created_at: dt('2026-11-05T10:00:00+07:00'),
    updated_at: dt('2026-11-06T07:00:00+07:00'),
    requested_pickup_date: dt('2026-11-06T13:00:00+07:00'),
    cargo: { cargo_name: 'Hàng mẫu may mặc xuất khẩu', actual_weight_kg: 650, quantity: 20, declared_value: 30000000 }
  });

  console.log('3. Seeding Wave 2 (Mid Nov: 12/11 - 18/11)...');
  // 2 grouped orders for same customer (16) delivered 15/11 (within 14-day claim window)
  const o110201 = await createOrderWithCargo({
    order_code: 'NEX-110201',
    order_type: 'Import',
    customer_id: 16,
    pickup_location_id: 1,
    delivery_location_id: 23,
    receiver_name: 'Phạm Quốc Bảo',
    receiver_phone: '0912002201',
    agreed_price: 4800000,
    customer_agrees_to_grouping: true,
    responsible_dispatcher_id: 19,
    contract_id: 9,
    status: 'DELIVERED',
    created_at: dt('2026-11-12T08:00:00+07:00'),
    updated_at: dt('2026-11-15T16:00:00+07:00'),
    requested_pickup_date: dt('2026-11-14T08:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-12T15:00:00+07:00'),
    truck_type_requested: 'TRUCK_3.5T',
    cargo: { cargo_name: 'Cảm biến quang học (Lô A)', actual_weight_kg: 1100, quantity: 10, declared_value: 140000000 }
  });
  const o110202 = await createOrderWithCargo({
    order_code: 'NEX-110202',
    order_type: 'Import',
    customer_id: 16,
    pickup_location_id: 29,
    delivery_location_id: 25,
    receiver_name: 'Nguyễn Thị Lan',
    receiver_phone: '0912002202',
    agreed_price: 4200000,
    customer_agrees_to_grouping: true,
    responsible_dispatcher_id: 19,
    contract_id: 9,
    status: 'DELIVERED',
    created_at: dt('2026-11-12T09:30:00+07:00'),
    updated_at: dt('2026-11-15T17:30:00+07:00'),
    requested_pickup_date: dt('2026-11-14T10:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-12T15:30:00+07:00'),
    truck_type_requested: 'TRUCK_3.5T',
    cargo: { cargo_name: 'Bo mạch điều khiển (Lô B)', actual_weight_kg: 950, quantity: 8, declared_value: 110000000 }
  });

  // Grouped trip with breakdown + vehicle swap
  const t1105 = await createCompletedTripWithEvents({
    trip_code: 'TRIP-1105',
    planned_start: dt('2026-11-14T08:00:00+07:00'),
    completed_at: dt('2026-11-15T17:00:00+07:00'),
    created_by: 19,
    truck_id: 29,
    driver_id: 20,
    waybill_number: 'WB-2026-1105',
    extra_truck_replacement: {
      old_truck_id: 28,
      replaced_at: dt('2026-11-14T12:30:00+07:00'),
      reason: 'Sự cố lốp & cảm biến áp suất giữa cao tốc Nội Bài - Bắc Ninh'
    },
    stops: [
      { order_id: o110201.id, stop_type: 'Pickup', location_id: 1, planned_arrival: dt('2026-11-14T08:30:00+07:00') },
      { order_id: o110201.id, stop_type: 'Delivery', location_id: 23, planned_arrival: dt('2026-11-14T10:30:00+07:00'), receiver_name: 'Phạm Quốc Bảo' },
      { order_id: o110202.id, stop_type: 'Pickup', location_id: 29, planned_arrival: dt('2026-11-15T13:30:00+07:00') },
      { order_id: o110202.id, stop_type: 'Delivery', location_id: 25, planned_arrival: dt('2026-11-15T16:30:00+07:00'), receiver_name: 'Nguyễn Thị Lan' }
    ]
  });

  await prisma.incidents.create({
    data: {
      trip_id: t1105.trip.id,
      trip_stop_id: t1105.createdStops[2].id,
      type: 'Breakdown',
      description: 'Xe 29H-995.72 nổ lốp sau bên phụ khi di chuyển sang Bắc Ninh, yêu cầu đổi xe dự phòng 29H-996.88.',
      photos: ['https://res.cloudinary.com/demo/image/upload/sample.jpg'],
      fault: 'Carrier',
      status: 'Resolved',
      reported_by: BigInt(20),
      reported_time: dt('2026-11-14T11:45:00+07:00'),
      resolution_note: 'Đã điều xe 29H-996.88 sang tải và cấp vận đơn WB-2026-1105 phiên bản mới.',
      resolved_by: BigInt(19),
      resolved_time: dt('2026-11-14T12:40:00+07:00'),
      incident_lat: 21.1782,
      incident_lng: 105.9845,
      is_on_route: true
    }
  });

  // Split parent + 2 child orders
  const o110203 = await createOrderWithCargo({
    order_code: 'NEX-110203',
    order_type: 'Import',
    customer_id: 22,
    pickup_location_id: 1,
    delivery_location_id: 25,
    receiver_name: 'Đỗ Hoàng Nam',
    receiver_phone: '0912002203',
    agreed_price: 9600000,
    responsible_dispatcher_id: 21,
    contract_id: 10,
    status: 'CANCELLED',
    cancellation_reason: 'Đã tách thành 2 đơn xe nhỏ NEX-110203-1, NEX-110203-2 do đường nội bộ KCN hạn chế tải 2.5T',
    created_at: dt('2026-11-14T08:00:00+07:00'),
    updated_at: dt('2026-11-14T11:00:00+07:00'),
    requested_pickup_date: dt('2026-11-15T08:00:00+07:00'),
    cargo: { cargo_name: 'Khuôn ép nhựa công nghiệp', actual_weight_kg: 3600, quantity: 4, declared_value: 220000000 },
    meta: {
      split_into_orders: [{ order_code: 'NEX-110203-1' }, { order_code: 'NEX-110203-2' }]
    }
  });

  const o110203_1 = await createOrderWithCargo({
    order_code: 'NEX-110203-1',
    order_type: 'Import',
    customer_id: 22,
    pickup_location_id: 1,
    delivery_location_id: 25,
    receiver_name: 'Đỗ Hoàng Nam',
    receiver_phone: '0912002203',
    agreed_price: 4800000,
    responsible_dispatcher_id: 21,
    contract_id: 10,
    is_closed: true,
    status: 'CLOSED',
    created_at: dt('2026-11-14T11:05:00+07:00'),
    updated_at: dt('2026-11-17T18:00:00+07:00'),
    requested_pickup_date: dt('2026-11-16T08:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-14T11:05:00+07:00'),
    truck_type_requested: 'TRUCK_2.5T',
    cargo: { cargo_name: 'Khuôn ép nhựa (Xe 1)', actual_weight_kg: 1800, quantity: 2, declared_value: 110000000 },
    meta: { parent_order_id: Number(o110203.id), parent_order_code: 'NEX-110203', split_index: 1, split_total: 2 }
  });
  const o110203_2 = await createOrderWithCargo({
    order_code: 'NEX-110203-2',
    order_type: 'Import',
    customer_id: 22,
    pickup_location_id: 1,
    delivery_location_id: 25,
    receiver_name: 'Đỗ Hoàng Nam',
    receiver_phone: '0912002203',
    agreed_price: 4800000,
    responsible_dispatcher_id: 21,
    contract_id: 10,
    is_closed: true,
    status: 'CLOSED',
    created_at: dt('2026-11-14T11:05:00+07:00'),
    updated_at: dt('2026-11-16T17:00:00+07:00'),
    requested_pickup_date: dt('2026-11-16T08:30:00+07:00'),
    ready_for_planning_at: dt('2026-11-14T11:05:00+07:00'),
    truck_type_requested: 'TRUCK_2.5T',
    cargo: { cargo_name: 'Khuôn ép nhựa (Xe 2)', actual_weight_kg: 1800, quantity: 2, declared_value: 110000000 },
    meta: { parent_order_id: Number(o110203.id), parent_order_code: 'NEX-110203', split_index: 2, split_total: 2 }
  });

  const t1106 = await createCompletedTripWithEvents({
    trip_code: 'TRIP-1106',
    planned_start: dt('2026-11-16T08:00:00+07:00'),
    completed_at: dt('2026-11-16T14:00:00+07:00'),
    created_by: 21,
    truck_id: 27,
    driver_id: 16,
    waybill_number: 'WB-2026-1106',
    stops: [
      { order_id: o110203_1.id, stop_type: 'Pickup', location_id: 1, planned_arrival: dt('2026-11-16T08:20:00+07:00') },
      { order_id: o110203_1.id, stop_type: 'Delivery', location_id: 25, planned_arrival: dt('2026-11-16T13:30:00+07:00'), receiver_name: 'Đỗ Hoàng Nam' }
    ]
  });
  await createCompletedTripWithEvents({
    trip_code: 'TRIP-1107',
    planned_start: dt('2026-11-16T08:30:00+07:00'),
    completed_at: dt('2026-11-16T14:30:00+07:00'),
    created_by: 21,
    truck_id: 30,
    driver_id: 17,
    waybill_number: 'WB-2026-1107',
    stops: [
      { order_id: o110203_2.id, stop_type: 'Pickup', location_id: 1, planned_arrival: dt('2026-11-16T08:50:00+07:00') },
      { order_id: o110203_2.id, stop_type: 'Delivery', location_id: 25, planned_arrival: dt('2026-11-16T14:00:00+07:00'), receiver_name: 'Đỗ Hoàng Nam' }
    ]
  });

  // Escalated incident + Pending compensation claim for Manager approval
  const inc2 = await prisma.incidents.create({
    data: {
      trip_id: t1106.trip.id,
      trip_stop_id: t1106.createdStops[1].id,
      type: 'Cargo Damaged',
      description: 'Móp vỏ thùng gỗ kiện số 2 khi hạ bửng nâng tại điểm giao KCN Quế Võ.',
      photos: ['https://res.cloudinary.com/demo/image/upload/sample.jpg'],
      fault: 'Carrier',
      status: 'Escalated',
      reported_by: BigInt(16),
      reported_time: dt('2026-11-16T13:45:00+07:00'),
      escalated_by: BigInt(21),
      escalated_time: dt('2026-11-17T09:15:00+07:00'),
      escalation_reason: 'Giá trị hư hỏng ước tính vượt hạn mức tự xử lý của điều phối viên, trình Quản lý duyệt bồi thường.',
      damage_percentage: 15,
      proposed_compensation_amount: BigInt(4500000),
      incident_lat: 21.1489,
      incident_lng: 106.1532,
      is_on_route: true
    }
  });
  await prisma.compensation_claims.create({
    data: {
      order_id: o110203_1.id,
      incident_id: inc2.id,
      amount: BigInt(4500000),
      reason: 'Yêu cầu bồi thường hư hỏng vỏ kiện khuôn ép nhựa (15% mức độ hư hại bề mặt)',
      evidence: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
      status: 'Pending',
      created_by: BigInt(21),
      created_time: dt('2026-11-17T09:20:00+07:00'),
      source: 'Incident',
      claim_type: 'Damage'
    }
  });

  // 2 Vendor orders
  await createOrderWithCargo({
    order_code: 'NEX-110204',
    order_type: 'Import',
    customer_id: 23,
    pickup_location_id: 1,
    delivery_location_id: 31,
    receiver_name: 'Chi cục Hải quan Hữu Nghị',
    receiver_phone: '0912002204',
    agreed_price: 15500000,
    responsible_dispatcher_id: 22,
    contract_id: 12,
    vendor_id: 3,
    vendor_tracking_code: 'HT-2026-8812',
    vendor_pod_file: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
    is_closed: true,
    status: 'CLOSED',
    created_at: dt('2026-11-15T09:00:00+07:00'),
    updated_at: dt('2026-11-18T17:00:00+07:00'),
    requested_pickup_date: dt('2026-11-16T06:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-15T14:00:00+07:00'),
    truck_type_requested: 'TRUCK_5T',
    cargo: { cargo_name: 'Máy nén khí trục vít', actual_weight_kg: 3900, quantity: 2, declared_value: 310000000 }
  });
  await createOrderWithCargo({
    order_code: 'NEX-110205',
    order_type: 'Export',
    customer_id: 21,
    pickup_location_id: 22,
    delivery_location_id: 1,
    receiver_name: 'Kho ALSC Nội Bài',
    receiver_phone: '0912002205',
    agreed_price: 8900000,
    responsible_dispatcher_id: 1,
    contract_id: 12,
    vendor_id: 4,
    vendor_tracking_code: 'ASIA-2026-4419',
    status: 'HANDED_OVER_VENDOR',
    created_at: dt('2026-11-18T08:30:00+07:00'),
    updated_at: dt('2026-11-19T10:00:00+07:00'),
    requested_pickup_date: dt('2026-11-25T10:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-18T14:00:00+07:00'),
    truck_type_requested: 'TRUCK_3.5T',
    cargo: { cargo_name: 'Vật tư y tế tiệt trùng', actual_weight_kg: 2100, quantity: 40, declared_value: 165000000 }
  });

  console.log('4. Seeding Wave 3 (Last Week: 20/11 - 23/11)...');
  // DRAFT awaiting quote
  await createOrderWithCargo({
    order_code: 'NEX-110301',
    order_type: 'Import',
    customer_id: 16,
    pickup_location_id: 1,
    delivery_location_id: 23,
    receiver_name: 'Vũ Thị Mai',
    receiver_phone: '0912003301',
    source: 'Web',
    agreed_price: 0,
    responsible_dispatcher_id: 1,
    document_status: 'Pending Documents',
    status: 'DRAFT',
    created_at: dt('2026-11-20T10:15:00+07:00'),
    requested_pickup_date: dt('2026-11-27T08:00:00+07:00'),
    truck_type_requested: 'TRUCK_2.5T',
    cargo: { cargo_name: 'Thiết bị phòng lab', actual_weight_kg: 1100, quantity: 5, declared_value: 190000000 }
  });

  // CONFIRMED awaiting docs approval
  const o110302 = await createOrderWithCargo({
    order_code: 'NEX-110302',
    order_type: 'Export',
    customer_id: 22,
    pickup_location_id: 25,
    delivery_location_id: 1,
    receiver_name: 'Kho ALSC Nội Bài',
    receiver_phone: '0912003302',
    source: 'Web',
    agreed_price: 5900000,
    responsible_dispatcher_id: 19,
    document_status: 'Pending Documents',
    status: 'CONFIRMED',
    created_at: dt('2026-11-21T09:00:00+07:00'),
    updated_at: dt('2026-11-22T11:00:00+07:00'),
    requested_pickup_date: dt('2026-11-26T09:00:00+07:00'),
    truck_type_requested: 'TRUCK_2.5T',
    cargo: { cargo_name: 'Hàng điện tử xuất khẩu', actual_weight_kg: 1600, quantity: 14, declared_value: 230000000 }
  });
  await prisma.customer_documents.createMany({
    data: [
      {
        order_id: o110302.id,
        document_type: 'Commercial Invoice',
        is_required: true,
        file_link: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
        file_type: 'pdf',
        file_size: 184000,
        required_by: BigInt(19),
        uploaded_time: dt('2026-11-22T10:30:00+07:00'),
        status: 'Uploaded'
      },
      {
        order_id: o110302.id,
        document_type: 'Packing List',
        is_required: true,
        required_by: BigInt(19),
        status: 'Required'
      }
    ]
  });

  // 2 READY_FOR_PLANNING orders (ready for 3D load planning & dispatch checks)
  await createOrderWithCargo({
    order_code: 'NEX-110303',
    order_type: 'Import',
    customer_id: 23,
    pickup_location_id: 1,
    delivery_location_id: 28,
    receiver_name: 'Lê Thu Hà',
    receiver_phone: '0912003303',
    source: 'Direct',
    agreed_price: 9200000,
    responsible_dispatcher_id: 21,
    document_status: 'Approved',
    status: 'READY_FOR_PLANNING',
    created_at: dt('2026-11-22T14:00:00+07:00'),
    updated_at: dt('2026-11-23T16:00:00+07:00'),
    requested_pickup_date: dt('2026-11-26T08:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-23T16:00:00+07:00'),
    truck_type_requested: 'TRUCK_5T',
    cargo: { cargo_name: 'Tủ điều khiển PLC công nghiệp', actual_weight_kg: 3200, quantity: 6, declared_value: 350000000 },
    meta: { contract_uploaded: true, contract_hardcopy_received: true }
  });
  await createOrderWithCargo({
    order_code: 'NEX-110304',
    order_type: 'Export',
    customer_id: 16,
    pickup_location_id: 23,
    delivery_location_id: 1,
    receiver_name: 'Kho ALSC Nội Bài',
    receiver_phone: '0912003304',
    source: 'Direct',
    agreed_price: 5200000,
    responsible_dispatcher_id: 22,
    document_status: 'Approved',
    customer_agrees_to_grouping: true,
    status: 'READY_FOR_PLANNING',
    created_at: dt('2026-11-23T09:30:00+07:00'),
    updated_at: dt('2026-11-23T17:00:00+07:00'),
    requested_pickup_date: dt('2026-11-26T13:30:00+07:00'),
    ready_for_planning_at: dt('2026-11-23T17:00:00+07:00'),
    truck_type_requested: 'TRUCK_1.25T',
    cargo: { cargo_name: 'Linh kiện cơ khí chính xác', actual_weight_kg: 900, quantity: 9, declared_value: 80000000 },
    meta: { contract_uploaded: true }
  });

  // Refusal exception order
  await createOrderWithCargo({
    order_code: 'NEX-110305',
    order_type: 'Import',
    customer_id: 21,
    pickup_location_id: 1,
    delivery_location_id: 22,
    receiver_name: 'Hoàng Minh Chính',
    receiver_phone: '0902288358',
    agreed_price: 7800000,
    responsible_dispatcher_id: 1,
    refusal_reason: 'Người nhận báo sai quy cách đóng gói và từ chối ký nhận tại cổng kho Hưng Yên',
    refusal_photo: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
    status: 'DELIVERED_EXCEPTION',
    created_at: dt('2026-11-21T08:00:00+07:00'),
    updated_at: dt('2026-11-23T15:00:00+07:00'),
    requested_pickup_date: dt('2026-11-22T08:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-21T14:00:00+07:00'),
    truck_type_requested: 'TRUCK_2.5T',
    cargo: { cargo_name: 'Cuộn màng công nghiệp', actual_weight_kg: 1700, quantity: 12, declared_value: 120000000 }
  });

  console.log('5. Seeding Wave 4 (Live Operations: 24/11 - 25/11)...');
  // Live Trip 1 (In Progress, truck 26 On Trip, driver 6, GPS track points, late_risk + waiting_too_long)
  const o110401 = await createOrderWithCargo({
    order_code: 'NEX-110401',
    order_type: 'Import',
    customer_id: 16,
    pickup_location_id: 1,
    delivery_location_id: 23,
    receiver_name: 'Trần Minh Quang',
    receiver_phone: '0912004401',
    agreed_price: 8900000,
    responsible_dispatcher_id: 1,
    contract_id: 9,
    waiting_too_long: true,
    late_risk: true,
    status: 'IN_TRANSIT',
    created_at: dt('2026-11-24T14:00:00+07:00'),
    updated_at: dt('2026-11-25T10:30:00+07:00'),
    requested_pickup_date: dt('2026-11-25T08:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-24T17:00:00+07:00'),
    truck_type_requested: 'TRUCK_2.5T',
    cargo: { cargo_name: 'Module camera công nghiệp', actual_weight_kg: 1950, quantity: 18, declared_value: 320000000 }
  });
  const t1108 = await prisma.trips.create({
    data: {
      trip_code: 'TRIP-1108',
      planned_start: dt('2026-11-25T08:00:00+07:00'),
      planned_distance: 16.4,
      planned_duration: 35,
      status: 'In Progress',
      created_by: BigInt(1),
      created_at: dt('2026-11-24T17:30:00+07:00'),
      updated_at: dt('2026-11-25T10:30:00+07:00')
    }
  });
  await prisma.trip_drivers.create({
    data: { trip_id: t1108.id, driver_id: BigInt(6), driver_role: 'Primary', assignment_type: 'Original', assigned_time: dt('2026-11-24T17:30:00+07:00') }
  });
  await prisma.trip_trucks.create({
    data: { trip_id: t1108.id, truck_id: BigInt(26), assignment_type: 'Original', assigned_time: dt('2026-11-24T17:30:00+07:00') }
  });
  await prisma.trucks.update({
    where: { id: BigInt(26) },
    data: { status: 'On Trip', last_lat: 21.1452, last_lng: 105.7865, last_located_at: dt('2026-11-25T10:30:00+07:00') }
  });
  const s1108_1 = await prisma.trip_stops.create({
    data: {
      trip_id: t1108.id,
      order_id: o110401.id,
      sequence: 1,
      stop_type: 'Pickup',
      location_id: 1,
      planned_arrival: dt('2026-11-25T08:15:00+07:00'),
      actual_arrival: dt('2026-11-25T08:20:00+07:00'),
      distance_from_previous_stop: 0,
      status: 'Completed'
    }
  });
  await prisma.trip_stops.create({
    data: {
      trip_id: t1108.id,
      order_id: o110401.id,
      sequence: 2,
      stop_type: 'Delivery',
      location_id: 23,
      planned_arrival: dt('2026-11-25T09:10:00+07:00'),
      distance_from_previous_stop: 16.4,
      status: 'Pending'
    }
  });
  const trackPoints1108 = [
    [21.2187, 105.8042, '2026-11-25T08:50:00+07:00'],
    [21.2015, 105.7980, '2026-11-25T09:05:00+07:00'],
    [21.1860, 105.7920, '2026-11-25T09:20:00+07:00'],
    [21.1705, 105.7890, '2026-11-25T09:40:00+07:00'],
    [21.1580, 105.7875, '2026-11-25T10:05:00+07:00'],
    [21.1452, 105.7865, '2026-11-25T10:30:00+07:00']
  ];
  await prisma.trip_track_points.createMany({
    data: trackPoints1108.map(([lat, lng, t]) => ({
      trip_id: t1108.id,
      latitude: lat,
      longitude: lng,
      recorded_time: dt(t)
    }))
  });
  await prisma.trip_events.create({
    data: {
      client_action_id: crypto.randomUUID(),
      trip_id: t1108.id,
      trip_stop_id: s1108_1.id,
      driver_id: BigInt(6),
      event_type: 'DEPARTED',
      phone_time: dt('2026-11-25T08:50:00+07:00'),
      received_time: dt('2026-11-25T08:50:00+07:00'),
      latitude: 21.2187,
      longitude: 105.8042
    }
  });
  await prisma.waybills.create({
    data: {
      trip_id: t1108.id,
      waybill_number: 'WB-2026-1108',
      issue_time: dt('2026-11-24T17:35:00+07:00'),
      issued_by: BigInt(1),
      status: 'Valid',
      trip_data_snapshot: { trip_code: 'TRIP-1108', truck_id: 26, driver_id: 6 }
    }
  });

  // Live Trip 2 (In Progress, truck 28 On Trip, driver 15 + new Reported incident today)
  const o110402 = await createOrderWithCargo({
    order_code: 'NEX-110402',
    order_type: 'Export',
    customer_id: 22,
    pickup_location_id: 25,
    delivery_location_id: 1,
    receiver_name: 'Kho ALSC Nội Bài',
    receiver_phone: '0912004402',
    agreed_price: 9400000,
    responsible_dispatcher_id: 19,
    contract_id: 10,
    status: 'IN_TRANSIT',
    created_at: dt('2026-11-24T15:00:00+07:00'),
    updated_at: dt('2026-11-25T11:15:00+07:00'),
    requested_pickup_date: dt('2026-11-25T09:00:00+07:00'),
    ready_for_planning_at: dt('2026-11-24T18:00:00+07:00'),
    truck_type_requested: 'TRUCK_3.5T',
    cargo: { cargo_name: 'Bo mạch chủ Server AI', actual_weight_kg: 2650, quantity: 24, declared_value: 450000000 }
  });
  const t1109 = await prisma.trips.create({
    data: {
      trip_code: 'TRIP-1109',
      planned_start: dt('2026-11-25T09:00:00+07:00'),
      planned_distance: 42.0,
      planned_duration: 65,
      status: 'In Progress',
      created_by: BigInt(19),
      created_at: dt('2026-11-24T18:10:00+07:00'),
      updated_at: dt('2026-11-25T11:15:00+07:00')
    }
  });
  await prisma.trip_drivers.create({
    data: { trip_id: t1109.id, driver_id: BigInt(15), driver_role: 'Primary', assignment_type: 'Original', assigned_time: dt('2026-11-24T18:10:00+07:00') }
  });
  await prisma.trip_trucks.create({
    data: { trip_id: t1109.id, truck_id: BigInt(28), assignment_type: 'Original', assigned_time: dt('2026-11-24T18:10:00+07:00') }
  });
  await prisma.trucks.update({
    where: { id: BigInt(28) },
    data: { status: 'On Trip', last_lat: 21.1890, last_lng: 105.9820, last_located_at: dt('2026-11-25T11:15:00+07:00') }
  });
  await prisma.trip_stops.create({
    data: {
      trip_id: t1109.id,
      order_id: o110402.id,
      sequence: 1,
      stop_type: 'Pickup',
      location_id: 25,
      planned_arrival: dt('2026-11-25T09:15:00+07:00'),
      actual_arrival: dt('2026-11-25T09:20:00+07:00'),
      distance_from_previous_stop: 0,
      status: 'Completed'
    }
  });
  const s1109_2 = await prisma.trip_stops.create({
    data: {
      trip_id: t1109.id,
      order_id: o110402.id,
      sequence: 2,
      stop_type: 'Delivery',
      location_id: 1,
      planned_arrival: dt('2026-11-25T11:00:00+07:00'),
      distance_from_previous_stop: 42.0,
      status: 'Pending'
    }
  });
  await prisma.trip_track_points.createMany({
    data: [
      [21.1489, 106.1532, '2026-11-25T09:50:00+07:00'],
      [21.1620, 106.1100, '2026-11-25T10:15:00+07:00'],
      [21.1750, 106.0500, '2026-11-25T10:45:00+07:00'],
      [21.1890, 105.9820, '2026-11-25T11:15:00+07:00']
    ].map(([lat, lng, t]) => ({
      trip_id: t1109.id,
      latitude: lat,
      longitude: lng,
      recorded_time: dt(t)
    }))
  });
  await prisma.incidents.create({
    data: {
      trip_id: t1109.id,
      trip_stop_id: s1109_2.id,
      type: 'Traffic Jam',
      description: 'Ùn tắc kéo dài trên QL18 đoạn nút giao Yên Phong do tai nạn làn ngoài, dự kiến trễ 40 phút.',
      photos: ['https://res.cloudinary.com/demo/image/upload/sample.jpg'],
      fault: 'Force Majeure',
      status: 'Reported',
      reported_by: BigInt(15),
      reported_time: dt('2026-11-25T11:20:00+07:00'),
      incident_lat: 21.1890,
      incident_lng: 105.9820,
      is_on_route: true
    }
  });
  await prisma.waybills.create({
    data: {
      trip_id: t1109.id,
      waybill_number: 'WB-2026-1109',
      issue_time: dt('2026-11-24T18:15:00+07:00'),
      issued_by: BigInt(19),
      status: 'Valid',
      trip_data_snapshot: { trip_code: 'TRIP-1109', truck_id: 28, driver_id: 15 }
    }
  });

  // Assigned trip for ba_driver (id = 17) scheduled this afternoon
  const o110403 = await createOrderWithCargo({
    order_code: 'NEX-110403',
    order_type: 'Import',
    customer_id: 23,
    pickup_location_id: 1,
    delivery_location_id: 28,
    receiver_name: 'Lê Thu Hà',
    receiver_phone: '0912004403',
    agreed_price: 10500000,
    responsible_dispatcher_id: 21,
    contract_id: 11,
    status: 'ASSIGNED',
    created_at: dt('2026-11-25T08:00:00+07:00'),
    updated_at: dt('2026-11-25T12:00:00+07:00'),
    requested_pickup_date: dt('2026-11-25T16:30:00+07:00'),
    ready_for_planning_at: dt('2026-11-25T10:00:00+07:00'),
    truck_type_requested: 'TRUCK_5T',
    cargo: { cargo_name: 'Thiết bị y tế chuẩn đoán hình ảnh', actual_weight_kg: 3400, quantity: 4, declared_value: 520000000 }
  });
  const t1110 = await prisma.trips.create({
    data: {
      trip_code: 'TRIP-1110',
      planned_start: dt('2026-11-25T16:30:00+07:00'),
      planned_distance: 34.0,
      planned_duration: 55,
      status: 'Assigned',
      created_by: BigInt(21),
      created_at: dt('2026-11-25T12:00:00+07:00'),
      updated_at: dt('2026-11-25T12:00:00+07:00')
    }
  });
  await prisma.trip_drivers.create({
    data: { trip_id: t1110.id, driver_id: BigInt(17), driver_role: 'Primary', assignment_type: 'Original', assigned_time: dt('2026-11-25T12:00:00+07:00') }
  });
  await prisma.trip_trucks.create({
    data: { trip_id: t1110.id, truck_id: BigInt(14), assignment_type: 'Original', assigned_time: dt('2026-11-25T12:00:00+07:00') }
  });
  await prisma.trip_stops.createMany({
    data: [
      { trip_id: t1110.id, order_id: o110403.id, sequence: 1, stop_type: 'Pickup', location_id: 1, planned_arrival: dt('2026-11-25T16:30:00+07:00'), status: 'Pending' },
      { trip_id: t1110.id, order_id: o110403.id, sequence: 2, stop_type: 'Delivery', location_id: 28, planned_arrival: dt('2026-11-25T17:30:00+07:00'), status: 'Pending' }
    ]
  });
  await prisma.waybills.create({
    data: {
      trip_id: t1110.id,
      waybill_number: 'WB-2026-1110',
      issue_time: dt('2026-11-25T12:05:00+07:00'),
      issued_by: BigInt(21),
      status: 'Valid',
      trip_data_snapshot: { trip_code: 'TRIP-1110', truck_id: 14, driver_id: 17 }
    }
  });

  const summary = {
    orders: await prisma.orders.count(),
    trips: await prisma.trips.count(),
    incidents: await prisma.incidents.count(),
    claims: await prisma.compensation_claims.count(),
    extra_fees: await prisma.extra_fees.count(),
    waybills: await prisma.waybills.count(),
    customer_documents: await prisma.customer_documents.count(),
    track_points: await prisma.trip_track_points.count()
  };
  console.log('SEED_COMPLETE', JSON.stringify(summary));
}

main()
  .catch((err) => {
    console.error('SEED_ERROR:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
