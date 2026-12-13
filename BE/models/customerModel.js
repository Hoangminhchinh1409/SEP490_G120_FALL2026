const prisma = require('../config/prisma');

const toPlainNumber = (val) => (val !== null && val !== undefined ? Number(val) : null);

const mapContract = (c) => {
  if (!c) return null;
  const { customers, vendors, users: rawUser, contract_cancellation_tiers: rawTiers, ...rest } = c;

  const customer = customers ? {
    id: toPlainNumber(customers.id),
    company_name: customers.company_name,
    tax_code: customers.tax_code,
    email: customers.email
  } : null;

  const vendor = vendors ? {
    id: toPlainNumber(vendors.id),
    company_name: vendors.company_name,
    phone: vendors.phone
  } : null;

  const users = rawUser ? {
    id: toPlainNumber(rawUser.id),
    full_name: rawUser.full_name
  } : null;

  const contract_cancellation_tiers = Array.isArray(rawTiers)
    ? rawTiers.map((t) => ({
        ...t,
        id: toPlainNumber(t.id),
        contract_id: toPlainNumber(t.contract_id),
        fee_percent: toPlainNumber(t.fee_percent),
        penalty_percent: toPlainNumber(t.penalty_percent ?? t.fee_percent)
      }))
    : undefined;

  return {
    ...rest,
    id: toPlainNumber(c.id),
    customer_id: toPlainNumber(c.customer_id),
    vendor_id: toPlainNumber(c.vendor_id),
    created_by: toPlainNumber(c.created_by),
    waiting_fee_rate: toPlainNumber(c.waiting_fee_rate),
    waiting_fee_per_hour: toPlainNumber(c.waiting_fee_rate ?? c.waiting_fee_per_hour),
    liability_cap: toPlainNumber(c.liability_cap),
    customer,
    vendor,
    ...(users ? { users } : {}),
    ...(contract_cancellation_tiers !== undefined ? { contract_cancellation_tiers } : {})
  };
};

const mapCustomer = (c) => {
  if (!c) return null;
  return {
    ...c,
    id: toPlainNumber(c.id),
    created_by: toPlainNumber(c.created_by)
  };
};

const findAllContracts = async () => {
  const contracts = await prisma.transport_contracts.findMany({
    include: {
      customers: {
        select: { id: true, company_name: true, tax_code: true, email: true }
      },
      vendors: {
        select: { id: true, company_name: true, phone: true }
      },
      users: {
        select: { id: true, full_name: true }
      },
      contract_cancellation_tiers: {
        orderBy: { hours_from: 'asc' }
      }
    },
    orderBy: { id: 'desc' }
  });
  return contracts.map(mapContract);
};

const seedDefaultContracts = async () => {
  const customers = await prisma.customers.findMany({
    take: 3,
    select: { id: true, company_name: true, tax_code: true }
  });
  if (customers && customers.length > 0) {
    const seedPayload = customers.map((c, i) => ({
      contract_number: `NEX/2026/HDVT-${c.company_name.slice(0, 5).toUpperCase().replace(/[^A-Z]/g, '') || 'CUST'}-0${i + 1}`,
      contract_type: 'Customer',
      customer_id: c.id,
      terms_and_responsibilities: 'Vận chuyển hàng hóa nguyên chuyến có bảo hiểm và kẹp chì điện tử',
      pricing_conditions: 'Bảng cước cố định năm 2026 theo hợp đồng nguyên tắc',
      compensation_terms: 'Bồi thường 100% giá trị hàng hóa theo hạn mức nếu hư hỏng hoặc mất seal',
      free_waiting_time: 60,
      waiting_fee_rate: 150000,
      liability_cap: 200000000,
      valid_from: new Date('2026-01-01'),
      valid_to: new Date('2026-12-31'),
      status: 'ACTIVE'
    }));

    await prisma.transport_contracts.createMany({
      data: seedPayload,
      skipDuplicates: true
    });
    return await findAllContracts();
  }
  return [];
};

const createContract = async (contractData) => {
  const data = { ...contractData };
  delete data.id;
  delete data.signed_on;
  if (data.customer_id) data.customer_id = BigInt(data.customer_id);
  if (data.vendor_id) data.vendor_id = BigInt(data.vendor_id);
  if (data.created_by) data.created_by = BigInt(data.created_by);
  if (data.valid_from) data.valid_from = new Date(data.valid_from);
  if (data.valid_to) data.valid_to = new Date(data.valid_to);

  const created = await prisma.transport_contracts.create({
    data
  });
  return mapContract(created);
};

const findAllCustomers = async () => {
  const customers = await prisma.customers.findMany({
    orderBy: { id: 'desc' }
  });
  return customers.map(mapCustomer);
};

module.exports = {
  findAllContracts,
  seedDefaultContracts,
  createContract,
  findAllCustomers
};
