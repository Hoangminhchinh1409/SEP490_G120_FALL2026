const prisma = require('../config/prisma');
const crypto = require('crypto');
const cloudinaryService = require('./cloudinaryService');
const { toBigInt } = require('../utils/prismaHelper');

const META_NOTE_PREFIX = '[META_JSON]:';
const META_CHUNK_PREFIX = '[META_CHUNK_';
// Cột content của bảng order_notes là VARCHAR(500), giới hạn mỗi phần <= 450 ký tự để an toàn tuyệt đối
const MAX_NOTE_CHUNK_LEN = 450;

// Đẩy các tệp đính kèm Data URI lên Cloudinary thay vì lưu file tạm cục bộ
const uploadMetaAttachmentsToCloudinary = async (orderId, metaObj) => {
  if (!orderId || !metaObj) return metaObj;
  const clone = JSON.parse(JSON.stringify(metaObj));
  const folder = `nexlog/orders/${orderId}`;

  if (typeof clone.contract_file_data === 'string' && clone.contract_file_data.trim().startsWith('data:')) {
    clone.contract_file_data = await cloudinaryService.uploadDataUriIfNeeded(clone.contract_file_data, `${folder}/contract`);
  }

  if (
    typeof clone.web_workflow?.signed_contract?.signature_data === 'string' &&
    clone.web_workflow.signed_contract.signature_data.trim().startsWith('data:')
  ) {
    clone.web_workflow.signed_contract.signature_data = await cloudinaryService.uploadDataUriIfNeeded(
      clone.web_workflow.signed_contract.signature_data,
      `${folder}/contract`
    );
  }

  const processDocsArray = async (arr) => {
    if (!Array.isArray(arr)) return;
    for (const doc of arr) {
      if (!doc) continue;
      if (typeof doc.file_url === 'string' && doc.file_url.trim().startsWith('data:')) {
        const uploadedUrl = await cloudinaryService.uploadDataUriIfNeeded(doc.file_url, `${folder}/docs`);
        doc.file_url = uploadedUrl;
        doc.file_data = uploadedUrl;
      } else if (typeof doc.file_data === 'string' && doc.file_data.trim().startsWith('data:')) {
        const uploadedUrl = await cloudinaryService.uploadDataUriIfNeeded(doc.file_data, `${folder}/docs`);
        doc.file_data = uploadedUrl;
        if (!doc.file_url) doc.file_url = uploadedUrl;
      }
    }
  };

  await processDocsArray(clone.documents);
  await processDocsArray(clone.web_workflow?.documents);
  await processDocsArray(clone.web_workflow?.approved_documents);

  return clone;
};

// Helper map status từ DB sang chuẩn trạng thái Figure 20 (không còn NEGOTIATING)
const mapDbStatusToFe = (dbStatus, order, meta = null) => {
  const upperStatus = (dbStatus || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');

  if (upperStatus === 'CLOSED') {
    return 'CLOSED';
  }
  if (
    upperStatus === 'CANCELLED' ||
    upperStatus === 'CANCELED' ||
    upperStatus === 'CANCELLED_RETURNING' ||
    (order?.cancelled_at && order?.cancel_reason)
  ) {
    return order?.is_closed ? 'CLOSED' : 'CANCELLED';
  }
  if (
    upperStatus === 'DELIVERED_EXCEPTION' ||
    upperStatus === 'DELIVERED_EXCEPTION_'
  ) {
    return order?.is_closed ? 'CLOSED' : 'DELIVERED_EXCEPTION';
  }
  if (upperStatus === 'CUSTOMS_HOLD') {
    return 'CUSTOMS_HOLD';
  }
  if (upperStatus === 'DELIVERY_WAITING') {
    return 'DELIVERY_WAITING';
  }
  if (upperStatus === 'STORED_IN_WAREHOUSE') {
    return 'STORED_IN_WAREHOUSE';
  }
  if (upperStatus === 'DELIVERED') {
    return order?.is_closed ? 'CLOSED' : 'DELIVERED';
  }
  if (upperStatus === 'HANDED_OVER_VENDOR' || upperStatus === 'HANDED_OVER_TO_VENDOR') {
    return 'HANDED_OVER_VENDOR';
  }
  if (upperStatus === 'IN_TRANSIT' || upperStatus === 'IN_PROGRESS') {
    return 'IN_TRANSIT';
  }
  if (upperStatus === 'PICKED_UP') {
    return 'PICKED_UP';
  }
  if (upperStatus === 'ACCEPTED') {
    return 'ACCEPTED';
  }
  if (upperStatus === 'PLANNED' || upperStatus === 'ASSIGNED' || upperStatus === 'DISPATCHED') {
    return 'ASSIGNED';
  }
  if (upperStatus === 'READY_FOR_PLANNING') {
    return 'READY_FOR_PLANNING';
  }

  const resolvedMeta = meta || parseOrderMeta(order);

  const isDocsApprovedForReady =
    String(order?.document_status || '').trim().toUpperCase() === 'APPROVED' ||
    Boolean(resolvedMeta?.web_workflow?.docs_approved_at);

  if (
    Boolean(order?.ready_for_planning_at) ||
    (resolvedMeta?.web_workflow?.stage === 'CONTRACT_SIGNED' && isDocsApprovedForReady)
  ) {
    return 'READY_FOR_PLANNING';
  }

  const hasValidAgreedPrice = Number(order?.agreed_price || 0) > 0;

  switch (upperStatus) {
    case 'CONFIRMED':
      return 'CONFIRMED';
    case 'WAITING_FOR_DOCUMENTS':
    case 'PENDING_DOCUMENTS':
      if (!hasValidAgreedPrice) {
        return 'DRAFT';
      }
      return 'CONFIRMED';
    default:
      if (!hasValidAgreedPrice) {
        return 'DRAFT';
      }
      if (
        resolvedMeta?.web_workflow?.stage === 'CUSTOMER_CONFIRMED' ||
        resolvedMeta?.web_workflow?.stage === 'DOCS_UPLOADED' ||
        resolvedMeta?.web_workflow?.stage === 'DOCS_REJECTED' ||
        resolvedMeta?.web_workflow?.stage === 'DOCS_APPROVED' ||
        resolvedMeta?.web_workflow?.stage === 'CONTRACT_SENT' ||
        (Array.isArray(resolvedMeta?.web_workflow?.documents) &&
          resolvedMeta.web_workflow.documents.some((d) => d.file && d.file !== 'Chờ tải lên'))
      ) {
        return 'CONFIRMED';
      }
      return 'DRAFT';
  }
};

// Helper sinh tracking token 43 ký tự
const generateTrackingToken = () => {
  return crypto.randomBytes(32).toString('base64url').padEnd(43, 'x').slice(0, 43);
};

// Kiểm tra locationId có hợp lệ và thuộc hệ thống kho ALS thực tế hay không
const resolveAlsLocationIdIfValid = async (locationId, db = prisma) => {
  const numericId = Number(locationId);
  if (!Number.isInteger(numericId) || numericId <= 0) return null;
  try {
    const loc = await db.locations.findFirst({
      where: { id: BigInt(numericId), customer_id: null },
      select: { id: true, type: true, customer_id: true }
    });
    if (!loc) return null;
    const normalizedType = String(loc.type || '').trim().toUpperCase().replace(/\s+/g, '_');
    return normalizedType === 'ALS_WAREHOUSE' ? Number(loc.id) : null;
  } catch {
    return null;
  }
};

// Helper tìm hoặc tạo Location theo chuẩn schema mới (locations)
// Nhận diện Tỉnh/Thành từ địa chỉ. Ưu tiên đoạn cuối "Tỉnh X" / "Thành phố X"; sau đó dò danh sách
// tỉnh (cả tên trước sáp nhập 2025 vẫn xuất hiện trong địa chỉ), lấy tên đứng gần cuối địa chỉ nhất.
const UNKNOWN_PROVINCE = 'Chưa xác định';
const PROVINCE_NAMES = [
  'Hà Nội', 'Hồ Chí Minh', 'Hải Phòng', 'Đà Nẵng', 'Cần Thơ', 'Huế', 'Thừa Thiên Huế',
  'An Giang', 'Bà Rịa - Vũng Tàu', 'Bà Rịa Vũng Tàu', 'Bạc Liêu', 'Bắc Giang', 'Bắc Kạn', 'Bắc Ninh', 'Bến Tre',
  'Bình Dương', 'Bình Định', 'Bình Phước', 'Bình Thuận', 'Cà Mau', 'Cao Bằng', 'Đắk Lắk', 'Đắk Nông',
  'Điện Biên', 'Đồng Nai', 'Đồng Tháp', 'Gia Lai', 'Hà Giang', 'Hà Nam', 'Hà Tĩnh', 'Hải Dương',
  'Hậu Giang', 'Hòa Bình', 'Hưng Yên', 'Khánh Hòa', 'Kiên Giang', 'Kon Tum', 'Lai Châu', 'Lâm Đồng',
  'Lạng Sơn', 'Lào Cai', 'Long An', 'Nam Định', 'Nghệ An', 'Ninh Bình', 'Ninh Thuận', 'Phú Thọ',
  'Phú Yên', 'Quảng Bình', 'Quảng Nam', 'Quảng Ngãi', 'Quảng Ninh', 'Quảng Trị', 'Sóc Trăng', 'Sơn La',
  'Tây Ninh', 'Thái Bình', 'Thái Nguyên', 'Thanh Hóa', 'Tiền Giang', 'Trà Vinh', 'Tuyên Quang',
  'Vĩnh Long', 'Vĩnh Phúc', 'Yên Bái',
];
const PROVINCE_ALIASES = [
  ['tp.hcm', 'Hồ Chí Minh'], ['tp hcm', 'Hồ Chí Minh'], ['tphcm', 'Hồ Chí Minh'], ['sài gòn', 'Hồ Chí Minh'],
  ['thanh hoá', 'Thanh Hóa'], ['hoà bình', 'Hòa Bình'], ['khánh hoà', 'Khánh Hòa'],
];
const canonicalProvince = (raw) => {
  const lower = String(raw || '').trim().toLowerCase();
  if (!lower) return null;
  const alias = PROVINCE_ALIASES.find(([a]) => lower === a);
  if (alias) return alias[1];
  const exact = PROVINCE_NAMES.find((p) => p.toLowerCase() === lower);
  if (!exact) return null;
  return exact === 'Thừa Thiên Huế' ? 'Huế' : exact.replace('Bà Rịa Vũng Tàu', 'Bà Rịa - Vũng Tàu');
};
const detectProvinceFromAddress = (address) => {
  const text = String(address || '').normalize('NFC').trim();
  if (!text) return UNKNOWN_PROVINCE;
  const lastPart = text.split(',').map((p) => p.trim()).filter(Boolean).pop() || '';
  const prefixed = /^(?:tỉnh|thành phố|tp\.?)\s+(.+)$/i.exec(lastPart);
  const fromSuffix = canonicalProvince(prefixed ? prefixed[1] : lastPart);
  if (fromSuffix) return fromSuffix;

  // So khớp không dấu để nhận cả địa chỉ gõ không dấu ("KCN Tien Son, Bac Ninh")
  const stripMarks = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const lower = stripMarks(text);
  // Khớp nguyên từ: tránh "Cục Thuế" → Huế, "Sơn Lâm" → Sơn La, "Xuân Giang" → An Giang
  const lastWordMatch = (needle) => {
    const esc = stripMarks(needle).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[^a-z0-9])(${esc})(?=$|[^a-z0-9])`, 'g');
    let pos = -1;
    let m;
    while ((m = re.exec(lower)) !== null) {
      pos = m.index + m[0].length - m[1].length;
      re.lastIndex = m.index + 1;
    }
    return pos;
  };
  let best = null;
  let bestPos = -1;
  for (const name of PROVINCE_NAMES) {
    const pos = lastWordMatch(name);
    if (pos > bestPos) { best = name; bestPos = pos; }
  }
  for (const [alias, name] of PROVINCE_ALIASES) {
    const pos = lastWordMatch(alias);
    if (pos > bestPos) { best = name; bestPos = pos; }
  }
  return best ? canonicalProvince(best) || best : UNKNOWN_PROVINCE;
};

const getOrCreateLocation = async ({
  name,
  address,
  customerId,
  type = 'CUSTOMER_SITE',
  lat,
  lng,
  contactName,
  contactPhone,
  isNewCustomer = false,
  db = prisma,
  throwOnError = false
}) => {
  try {
    const cleanAddr = (address || '').trim();
    const bigCustomerId = customerId ? toBigInt(customerId) : null;

    // 1. Kiểm tra xem địa chỉ này có thuộc 6 kho thực tế của ALS hay không
    const cleanAddrLower = cleanAddr.toLowerCase();
    if (
      cleanAddrLower.includes('nhà ga hàng hóa als nội bài') ||
      cleanAddrLower.includes('ga hàng hóa als') ||
      cleanAddrLower.includes('als nội bài') ||
      cleanAddrLower.includes('cảng hkqt nội bài') ||
      cleanAddrLower.includes('cảng hàng không quốc tế nội bài') ||
      cleanAddrLower.includes('sân bay quốc tế nội bài') ||
      cleanAddrLower.includes('alsc')
    ) {
      const alsNb = await db.locations.findFirst({
        where: { id: 1n, type: 'ALS Warehouse', customer_id: null },
        select: { id: true }
      });
      if (alsNb) return Number(alsNb.id);
    }
    if (cleanAddrLower.includes('als bắc ninh') || cleanAddrLower.includes('alsb') || (cleanAddrLower.includes('yên phong') && cleanAddrLower.includes('als'))) {
      const alsBn = await db.locations.findFirst({
        where: { type: 'ALS Warehouse', customer_id: null, name: { contains: 'ALSB', mode: 'insensitive' } },
        select: { id: true }
      });
      if (alsBn) return Number(alsBn.id);
    }
    if (cleanAddrLower.includes('als đông hà nội') || cleanAddrLower.includes('alse') || (cleanAddrLower.includes('vsip') && cleanAddrLower.includes('als'))) {
      const alsDn = await db.locations.findFirst({
        where: { type: 'ALS Warehouse', customer_id: null, name: { contains: 'ALSE', mode: 'insensitive' } },
        select: { id: true }
      });
      if (alsDn) return Number(alsDn.id);
    }
    if (cleanAddrLower.includes('als thái nguyên') || cleanAddrLower.includes('alst') || (cleanAddrLower.includes('yên bình') && cleanAddrLower.includes('als'))) {
      const alsTn = await db.locations.findFirst({
        where: { type: 'ALS Warehouse', customer_id: null, name: { contains: 'ALST', mode: 'insensitive' } },
        select: { id: true }
      });
      if (alsTn) return Number(alsTn.id);
    }
    if (cleanAddrLower.includes('mỹ đình') && (cleanAddrLower.includes('icd') || cleanAddrLower.includes('als'))) {
      const alsMd = await db.locations.findFirst({
        where: { type: 'ALS Warehouse', customer_id: null, name: { contains: 'Mỹ Đình', mode: 'insensitive' } },
        select: { id: true }
      });
      if (alsMd) return Number(alsMd.id);
    }
    if ((cleanAddrLower.includes('gia lâm') && cleanAddrLower.includes('als')) || (cleanAddrLower.includes('nguyễn sơn') && cleanAddrLower.includes('als')) || cleanAddrLower.includes('als long biên')) {
      const alsGl = await db.locations.findFirst({
        where: { type: 'ALS Warehouse', customer_id: null, name: { contains: 'Gia Lâm', mode: 'insensitive' } },
        select: { id: true }
      });
      if (alsGl) return Number(alsGl.id);
    }

    // 2. Tự động bóc tách Tỉnh/Thành từ địa chỉ (không mặc định Hà Nội khi không nhận diện được)
    const detectedProvince = detectProvinceFromAddress(cleanAddr);
    const provinceKnown = detectedProvince !== UNKNOWN_PROVINCE;

    // 3. Kiểm tra xem địa chỉ này đã tồn tại trong database chưa (với cùng khách hàng hoặc chung)
    if (cleanAddr) {
      const matchedLoc = await db.locations.findFirst({
        where: {
          address: cleanAddr,
          ...(bigCustomerId !== null
            ? { OR: [{ customer_id: bigCustomerId }, { customer_id: null }] }
            : {})
        },
        select: { id: true, name: true, customer_id: true, latitude: true, longitude: true, province: true }
      });

      if (matchedLoc) {
        const updateFields = {};
        if (lat && lng && (!matchedLoc.latitude || !matchedLoc.longitude)) {
          updateFields.latitude = parseFloat(lat);
          updateFields.longitude = parseFloat(lng);
        }
        if (provinceKnown && matchedLoc.province !== detectedProvince) {
          updateFields.province = detectedProvince;
        }
        if (Object.keys(updateFields).length > 0) {
          await db.locations.update({
            where: { id: matchedLoc.id },
            data: updateFields
          });
        }
        return Number(matchedLoc.id);
      }
    }

    let cleanName = (name || '').trim();
    cleanName = cleanName
      .replace(/^Điểm (lấy|giao)\s*-\s*/i, '')
      .replace(/\s*\((Điểm gửi|Điểm nhận|Điểm lấy|Điểm giao)\)/gi, '')
      .trim();

    const fallbackName = cleanName || (cleanAddr || 'Địa chỉ khách hàng');
    const latNum = parseFloat(lat);
    const lngNum = parseFloat(lng);
    const hasValidCoords = Number.isFinite(latNum) && Number.isFinite(lngNum) && latNum !== 0 && lngNum !== 0;

    const newLoc = await db.locations.create({
      data: {
        name: fallbackName.slice(0, 100),
        type: 'Customer Site',
        customer_id: bigCustomerId,
        address: (cleanAddr || 'Hà Nội').slice(0, 255),
        province: detectedProvince,
        // MSG38: không có toạ độ thì lưu trống, không dùng toạ độ mặc định (trung tâm Hà Nội)
        latitude: hasValidCoords ? parseFloat(lat) : null,
        longitude: hasValidCoords ? parseFloat(lng) : null,
        contact_name: contactName ? String(contactName).trim().slice(0, 100) : null,
        contact_phone: contactPhone ? String(contactPhone).trim().slice(0, 15) : null,
        created_by: 1n
      },
      select: { id: true }
    });

    if (newLoc) {
      return Number(newLoc.id);
    }

    return 1;
  } catch (err) {
    console.error('getOrCreateLocation error:', err);
    if (throwOnError) {
      throw err;
    }
    return 1;
  }
};

// Ghép các mảnh [META_CHUNK_i]: hoặc [META_JSON]: từ danh sách order_notes
const assembleMetaFromNotes = (notesList) => {
  if (!Array.isArray(notesList) || notesList.length === 0) return {};

  // Kiểm tra các mảnh [META_CHUNK_0]:, [META_CHUNK_1]:...
  const chunkNotes = notesList
    .filter((n) => typeof n?.content === 'string' && n.content.startsWith(META_CHUNK_PREFIX))
    .map((n) => {
      const match = n.content.match(/^\[META_CHUNK_(\d+)\]:(.*)$/s);
      if (!match) return null;
      return { index: parseInt(match[1], 10), body: match[2], id: n.id || 0 };
    })
    .filter(Boolean);

  if (chunkNotes.length > 0) {
    // Lấy bộ chunk mới nhất theo index tăng dần
    const byIndex = new Map();
    chunkNotes.sort((a, b) => Number(a.id) - Number(b.id));
    chunkNotes.forEach((c) => byIndex.set(c.index, c.body));
    const sortedIndices = [...byIndex.keys()].sort((a, b) => a - b);
    const fullJson = sortedIndices.map((idx) => byIndex.get(idx)).join('');
    try {
      return JSON.parse(fullJson);
    } catch (e) {
      // fallback bên dưới
    }
  }

  // Fallback [META_JSON]: đơn lẻ
  const metaNote = [...notesList]
    .reverse()
    .find((n) => typeof n?.content === 'string' && n.content.startsWith(META_NOTE_PREFIX));

  if (metaNote) {
    try {
      return JSON.parse(metaNote.content.slice(META_NOTE_PREFIX.length));
    } catch (e) {
      // ignore
    }
  }

  return {};
};

// Đọc metadata từ order (ưu tiên ai_input_text nếu có, hoặc ghép từ order_notes)
const parseOrderMeta = (order) => {
  if (!order) return {};
  let meta = {};

  if (order.ai_input_text) {
    try {
      meta = JSON.parse(order.ai_input_text);
    } catch (e) {
      meta = {};
    }
  } else if (Array.isArray(order.order_notes)) {
    meta = assembleMetaFromNotes(order.order_notes);
  }

  return meta;
};

// Tải metadata từ DB theo orderId
const loadOrderMeta = async (orderId, orderObj = null) => {
  if (orderObj && Array.isArray(orderObj.order_notes) && orderObj.order_notes.length > 0) {
    return parseOrderMeta(orderObj);
  }

  if (!orderId) return {};
  try {
    const notes = await prisma.order_notes.findMany({
      where: { order_id: toBigInt(orderId) },
      select: { id: true, content: true, created_at: true },
      orderBy: { id: 'asc' }
    });

    if (notes && notes.length > 0) {
      return parseOrderMeta({ id: orderId, order_notes: notes });
    }
  } catch (e) {
    // ignore
  }
  return {};
};

// Lưu metadata vào order_notes (tự động chia nhỏ <= 450 ký tự/dòng để tương thích cột VARCHAR(500))
const saveOrderMeta = async (orderId, meta, createdBy = 1n, txClient = null) => {
  if (!orderId || !meta) return;
  try {
    const db = txClient || prisma;
    const bigOrderId = toBigInt(orderId);
    const creatorId = createdBy ? toBigInt(createdBy) : 1n;
    const allNotes = await db.order_notes.findMany({
      where: { order_id: bigOrderId },
      select: { id: true, content: true, created_at: true },
      orderBy: { id: 'asc' }
    });

    const existingMeta = parseOrderMeta({ id: orderId, order_notes: allNotes || [] });
    const mergedMeta = {
      ...existingMeta,
      ...meta,
      web_workflow: {
        ...(existingMeta.web_workflow || {}),
        ...(meta.web_workflow || {})
      }
    };

    const lightweightMeta = await uploadMetaAttachmentsToCloudinary(orderId, mergedMeta);
    const jsonStr = JSON.stringify(lightweightMeta);

    const oldMetaIds = (allNotes || [])
      .filter(
        (n) =>
          typeof n?.content === 'string' &&
          (n.content.startsWith(META_NOTE_PREFIX) || n.content.startsWith(META_CHUNK_PREFIX))
      )
      .map((n) => n.id);

    const writeMetaNotes = async (executor) => {
      if (oldMetaIds.length > 0) {
        await executor.order_notes.deleteMany({
          where: { id: { in: oldMetaIds } }
        });
      }

      if (META_NOTE_PREFIX.length + jsonStr.length <= 490) {
        await executor.order_notes.create({
          data: {
            order_id: bigOrderId,
            content: `${META_NOTE_PREFIX}${jsonStr}`,
            created_by: creatorId
          }
        });
      } else {
        const chunks = [];
        for (let i = 0, idx = 0; i < jsonStr.length; i += MAX_NOTE_CHUNK_LEN, idx++) {
          const piece = jsonStr.slice(i, i + MAX_NOTE_CHUNK_LEN);
          chunks.push({
            order_id: bigOrderId,
            content: `[META_CHUNK_${idx}]:${piece}`,
            created_by: creatorId
          });
        }
        await executor.order_notes.createMany({ data: chunks });
      }
    };

    if (txClient) {
      await writeMetaNotes(txClient);
    } else {
      await prisma.$transaction(writeMetaNotes);
    }
  } catch (err) {
    if (txClient) {
      throw err;
    }
    if (err?.statusCode) {
      throw err;
    }
    console.warn('saveOrderMeta warning:', err.message);
  }
};

/**
 * Thuật toán Phân bổ Đơn Web Xoay vòng (Least Loaded Round-Robin):
 * 1. Lọc tất cả Điều phối viên đang ACTIVE (role_id = 3).
 * 2. Đếm số đơn đang hoạt động (Draft, Confirmed, Ready for Planning, Assigned, In Transit).
 * 3. Tìm nhóm Điều phối viên có ít đơn nhất (Least Loaded).
 * 4. Nếu có nhiều người cùng có số đơn ít nhất bằng nhau, thực hiện Xoay vòng (Round-Robin)
 *    dựa trên người phụ trách đơn Web gần nhất để đảm bảo phân bổ đều đặn, công bằng.
 */
const getNextDispatcherForWebOrder = async (dbClient = null) => {
  try {
    const db = dbClient || require('../config/prisma');
    if (dbClient && typeof db.$executeRaw === 'function') {
      try {
        await db.$executeRaw`SELECT pg_advisory_xact_lock(990001)`;
      } catch {
        // Fallback an toàn nếu mock DB hoặc pooler không hỗ trợ advisory lock trong transaction
      }
    }
    const activeDispatchers = await db.users.findMany({
      where: { role_id: 3n, status: { in: ['ACTIVE', 'Active'] } },
      select: { id: true, full_name: true, username: true },
      orderBy: { id: 'asc' }
    });

    if (!activeDispatchers || activeDispatchers.length === 0) {
      const noDispErr = new Error('Hiện không có Điều phối viên khả dụng để tiếp nhận đơn hàng. Vui lòng thử lại sau.');
      noDispErr.statusCode = 503;
      throw noDispErr;
    }

    const dispIds = activeDispatchers.map((d) => d.id);
    const closedOrFinalStatuses = [
      'CANCELLED',
      'Cancelled',
      'CLOSED',
      'Closed',
      'DELIVERED',
      'Delivered',
      'DELIVERED_EXCEPTION',
      'Delivered Exception',
      'COMPLETED',
      'Completed'
    ];

    const activeOrders = await db.orders.findMany({
      where: {
        responsible_dispatcher_id: { in: dispIds },
        is_closed: false,
        status: { notIn: closedOrFinalStatuses }
      },
      select: { id: true, responsible_dispatcher_id: true }
    });

    const counts = {};
    dispIds.forEach((id) => {
      counts[id.toString()] = 0;
    });
    activeOrders.forEach((o) => {
      if (o.responsible_dispatcher_id) {
        const k = o.responsible_dispatcher_id.toString();
        counts[k] = (counts[k] || 0) + 1;
      }
    });

    const minCount = Math.min(...dispIds.map((id) => counts[id.toString()]));
    const candidateDispatchers = activeDispatchers.filter(
      (d) => counts[d.id.toString()] === minCount
    );

    if (candidateDispatchers.length === 1) {
      return Number(candidateDispatchers[0].id);
    }

    // Nếu nhiều điều phối viên có cùng số đơn ít nhất, xoay vòng theo đơn gần nhất (không phân biệt nguồn)
    const lastAssignedOrder = await db.orders.findFirst({
      where: {
        responsible_dispatcher_id: { in: candidateDispatchers.map((d) => d.id) }
      },
      orderBy: { id: 'desc' },
      select: { id: true, responsible_dispatcher_id: true }
    });

    if (!lastAssignedOrder || !lastAssignedOrder.responsible_dispatcher_id) {
      return Number(candidateDispatchers[0].id);
    }

    const lastId = lastAssignedOrder.responsible_dispatcher_id;
    const lastIndex = candidateDispatchers.findIndex((d) => d.id === lastId);
    const nextIndex = (lastIndex + 1) % candidateDispatchers.length;
    return Number(candidateDispatchers[nextIndex].id);
  } catch (err) {
    console.error('Error in getNextDispatcherForWebOrder:', err.message);
    throw err;
  }
};

const ORDER_CODE_PREFIX = 'NEX-';

const generateNexOrderCode = () =>
  `${ORDER_CODE_PREFIX}${Math.floor(100000 + Math.random() * 900000)}`;

const ensureNexOrderCode = (code) => {
  const clean = String(code ?? '').trim().toUpperCase();
  if (!clean) return generateNexOrderCode();
  let normalized;
  if (clean.startsWith(ORDER_CODE_PREFIX)) {
    normalized = clean;
  } else if (clean.startsWith('ORD-')) {
    normalized = `${ORDER_CODE_PREFIX}${clean.slice(4)}`;
  } else {
    normalized = `${ORDER_CODE_PREFIX}${clean}`;
  }
  return normalized.slice(0, 20);
};

// Ghi 1 dòng lịch sử trạng thái đơn (SDS: mọi lần đổi trạng thái đơn đều ghi order_status_history).
// changedBy = null cho thao tác của khách (Guest). Truyền `db` = tx để ghi trong cùng transaction.
const recordOrderStatusHistory = async (orderId, status, changedBy = null, db = prisma) => {
  return db.order_status_history.create({
    data: {
      order_id: BigInt(orderId),
      status: String(status).toUpperCase(),
      changed_by: changedBy ? BigInt(changedBy) : null,
    },
  });
};

module.exports = {
  detectProvinceFromAddress,
  recordOrderStatusHistory,
  ORDER_CODE_PREFIX,
  generateNexOrderCode,
  ensureNexOrderCode,
  META_NOTE_PREFIX,
  META_CHUNK_PREFIX,
  mapDbStatusToFe,
  generateTrackingToken,
  resolveAlsLocationIdIfValid,
  getOrCreateLocation,
  parseOrderMeta,
  loadOrderMeta,
  saveOrderMeta,
  getNextDispatcherForWebOrder
};
