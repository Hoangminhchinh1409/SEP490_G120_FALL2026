const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');

const prisma = require('../config/prisma');
const { getIncidentById } = require('../controllers/incident/incidentQueryController');

const origIncFindUnique = prisma.incidents.findUnique;
const origOrdersFindUnique = prisma.orders.findUnique;
const origContractsFindUnique = prisma.transport_contracts.findUnique;
const origContractsFindFirst = prisma.transport_contracts.findFirst;
const origEvidencesFindMany = prisma.delivery_evidences.findMany;
const origTripEventsFindMany = prisma.trip_events.findMany;
const origLogsFindMany = prisma.activity_logs.findMany;
const origTripStopsFindUnique = prisma.trip_stops.findUnique;
const origTripStopsFindMany = prisma.trip_stops.findMany;

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

describe('incidentQueryController.getIncidentById data accuracy', () => {
  after(async () => {
    prisma.incidents.findUnique = origIncFindUnique;
    prisma.orders.findUnique = origOrdersFindUnique;
    prisma.transport_contracts.findUnique = origContractsFindUnique;
    prisma.transport_contracts.findFirst = origContractsFindFirst;
    prisma.delivery_evidences.findMany = origEvidencesFindMany;
    prisma.trip_events.findMany = origTripEventsFindMany;
    prisma.activity_logs.findMany = origLogsFindMany;
    prisma.trip_stops.findUnique = origTripStopsFindUnique;
    prisma.trip_stops.findMany = origTripStopsFindMany;
    await prisma.$disconnect().catch(() => {});
  });

  it('uses claim.order_id, sums multi-cargo declared_value, maps driver evidence types, and resolves source_display', async () => {
    let queriedOrderId = null;

    prisma.incidents.findUnique = async () => ({
      id: 10n,
      trip_id: 5n,
      trip_stop_id: null,
      type: 'Cargo Damage',
      description: 'Móp thùng hàng',
      photos: ['https://cdn.example/inc1.jpg'],
      fault: null,
      status: 'IN_PROGRESS',
      reported_by: null,
      reported_time: new Date('2026-12-01T08:00:00Z'),
      escalated_by: 3n,
      escalated_time: new Date('2026-12-01T09:00:00Z'),
      escalation_reason: 'Hàng hỏng cần duyệt bồi thường',
      cargo_affected: true,
      resolution_note: null,
      resolved_by: null,
      resolved_time: null,
      created_at: new Date('2026-12-01T08:00:00Z'),
      updated_at: new Date('2026-12-01T09:00:00Z'),
      damage_percentage: null,
      goods_handling_method: null,
      contract_clause_ref: null,
      proposed_compensation_amount: 0n,
      approved_compensation_amount: 0n,
      rejection_reason: null,
      contact_hotline: '1900 1234',
      payment_proof_url: null,
      incident_lat: 21.2113,
      incident_lng: 105.834,
      is_on_route: true,
      route_deviation_km: 0,
      closed_by: null,
      closed_at: null,
      trip_stops: null,
      trips: {
        id: 5n,
        trip_code: 'TRIP-2026-005',
        status: 'In Progress',
        trip_trucks: [{ released_time: null, trucks: { id: 1n, plate_number: '29C-123.45' } }],
        trip_drivers: [{ released_time: null, driver_profiles: { id: 2n, users: { id: 20n, full_name: 'Nguyễn Văn A', phone: '0901112222' } } }]
      },
      driver_profiles: null,
      compensation_claims: [
        {
          id: 99n,
          order_id: 777n,
          amount: 15000000n,
          approved_amount: null,
          status: 'NEED_INFO',
          source: 'CUSTOMER_CLAIM',
          review_comment: 'Cần bổ sung hóa đơn VAT',
          assessment_result: null
        }
      ]
    });

    prisma.orders.findUnique = async ({ where }) => {
      queriedOrderId = Number(where.id);
      return {
        id: 777n,
        order_code: 'NEX-777',
        order_type: 'IMPORT',
        status: 'IN_DELIVERY',
        agreed_price: 5000000n,
        customer_id: 30n,
        contract_id: 40n,
        signed_order_contract_file: null,
        receiver_name: 'Trần Thị Nhận',
        receiver_phone: '0988777666',
        locations_orders_pickup_location_idTolocations: { id: 1n, name: 'Nội Bài', address: 'HN' },
        locations_orders_delivery_location_idTolocations: { id: 2n, name: 'VSIP', address: 'BN' },
        order_notes: [],
        customers: {
          id: 30n,
          company_name: 'Công ty ABC',
          contact_person: 'Ông Giám Đốc',
          phone: '0243123456',
          email: 'abc@example.com',
          tax_code: '0101234567'
        },
        order_cargos: [
          { cargo_name: 'Linh kiện A', quantity: 5, unit: 'kiện', actual_weight_kg: 100, declared_value: 20000000 },
          { cargo_name: 'Linh kiện B', quantity: 3, unit: 'thùng', actual_weight_kg: 50, declared_value: 15000000 }
        ]
      };
    };

    prisma.transport_contracts.findUnique = async () => ({
      id: 40n,
      contract_number: 'HD-2026-40',
      liability_cap: 300000000n,
      attachment_link: 'https://cdn.example/hd40.pdf',
      compensation_terms: 'Điều khoản bồi thường thực tế',
      terms_and_responsibilities: 'Trách nhiệm hai bên thực tế'
    });

    prisma.delivery_evidences.findMany = async () => [
      { id: 1n, type: 'CargoPhoto', file_link: 'https://cdn.example/cargo.jpg', seal_number: 'SEAL-01', receiver_name: null, captured_time: new Date() },
      { id: 2n, type: 'LoadedCargo', file_link: 'https://cdn.example/loaded.jpg', seal_number: 'SEAL-01', receiver_name: null, captured_time: new Date() },
      { id: 3n, type: 'Seal', file_link: 'https://cdn.example/seal.jpg', seal_number: 'SEAL-01', receiver_name: null, captured_time: new Date() },
      { id: 4n, type: 'TransitSeal', file_link: 'https://cdn.example/tseal.jpg', seal_number: 'SEAL-02', receiver_name: null, captured_time: new Date() },
      { id: 5n, type: 'POD', file_link: 'https://cdn.example/pod.jpg', seal_number: null, receiver_name: 'Trần Thị Nhận', captured_time: new Date() },
      { id: 6n, type: 'Unloaded', file_link: 'https://cdn.example/unloaded.jpg', seal_number: null, receiver_name: null, captured_time: new Date() }
    ];

    prisma.trip_events.findMany = async () => [];
    prisma.activity_logs.findMany = async () => [];

    const res = mockRes();
    await getIncidentById({ params: { id: '10' } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(queriedOrderId, 777);
    const inc = res.body.incident;
    assert.equal(inc.order.order_code, 'NEX-777');
    assert.equal(inc.order.declared_value, 35000000);
    assert.equal(inc.order.cargo_description, 'Linh kiện A - 5 kiện - 100 kg; Linh kiện B - 3 thùng - 50 kg');
    assert.equal(inc.order.receiver_phone, '0988777666');
    assert.deepEqual(inc.pickup_photos, ['https://cdn.example/cargo.jpg', 'https://cdn.example/loaded.jpg']);
    assert.deepEqual(inc.seal_photos, ['https://cdn.example/seal.jpg', 'https://cdn.example/tseal.jpg']);
    assert.deepEqual(inc.delivery_photos, ['https://cdn.example/pod.jpg', 'https://cdn.example/unloaded.jpg']);
    assert.equal(inc.source_display, 'Khách hàng khiếu nại (Trang tra cứu)');
    assert.equal(inc.claim_review_comment, 'Cần bổ sung hóa đơn VAT');
    assert.equal(inc.contract.attachment_link, 'https://cdn.example/hd40.pdf');
  });
});
