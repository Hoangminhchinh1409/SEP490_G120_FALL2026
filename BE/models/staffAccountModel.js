const prisma = require("../config/prisma");
const { serializePrisma, toBigInt, toNum, formatDateOnly } = require("../utils/prismaHelper");
const workloadFlags = require("../services/oversight/orderWorkloadFlags");

const CLOSED_TRIP_STATUSES = ["COMPLETED", "CANCELLED", "CANCELED", "DELIVERED", "CLOSED"];

const normalizeTripStatus = (status) =>
  String(status || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

const isTripActiveStatus = (status) => {
  const norm = normalizeTripStatus(status);
  return Boolean(norm) && !CLOSED_TRIP_STATUSES.includes(norm);
};

const formatRouteSummary = (stops = []) => {
  const sorted = [...(stops || [])].sort((a, b) => (Number(a.sequence) || 0) - (Number(b.sequence) || 0));
  const firstLoc = sorted[0]?.locations?.name || sorted[0]?.locations?.address || null;
  const lastLoc =
    sorted.length > 1
      ? sorted[sorted.length - 1]?.locations?.name || sorted[sorted.length - 1]?.locations?.address || null
      : null;
  if (firstLoc && lastLoc) return `${firstLoc} → ${lastLoc}`;
  if (firstLoc) return firstLoc;
  return sorted.length > 0 ? `${sorted.length} điểm dừng` : "Chưa có điểm dừng";
};

const getTodayGMT7Str = () =>
  new Date(Date.now() + 7 * 3600 * 1000).toISOString().split("T")[0];

const DRIVER_PROFILE_SELECT = {
  id: true,
  license_number: true,
  license_class: true,
  license_expiry: true,
  status: true,
};

const STAFF_ACCOUNT_SELECT = {
  id: true,
  username: true,
  full_name: true,
  email: true,
  phone: true,
  role_id: true,
  status: true,
  created_at: true,
  updated_at: true,
  last_login_at: true,
  roles: {
    select: {
      id: true,
      name: true,
    },
  },
  driver_profiles: {
    select: DRIVER_PROFILE_SELECT,
  },
};

// Chuẩn hoá kết quả Prisma: BigInt/Date -> JSON thuần, license_expiry -> YYYY-MM-DD
const serializeStaffRow = (row) => {
  if (!row) return row;
  const out = serializePrisma(row);
  if (row.driver_profiles) {
    out.driver_profiles = {
      ...out.driver_profiles,
      license_expiry: formatDateOnly(row.driver_profiles.license_expiry),
    };
  } else {
    out.driver_profiles = null;
  }
  return out;
};

/**
 * Model quản lý tài khoản nhân viên (Dispatcher & Driver)
 * Chỉ truy vấn các tài khoản có role_id = 3 (DISPATCHER) hoặc role_id = 4 (DRIVER)
 */
const staffAccountModel = {
  // 1. Lấy danh sách tài khoản nhân viên (hỗ trợ tìm kiếm, lọc theo role và status)
  findStaffAccounts: async ({ search, roleId, status }) => {
    const numericRoleId = roleId !== undefined && roleId !== null ? Number(roleId) : null;
    const safeRoleFilter = [3, 4].includes(numericRoleId) ? toBigInt(numericRoleId) : { in: [3n, 4n] };
    const where = {
      role_id: safeRoleFilter,
    };

    if (status) {
      where.status = status;
    }

    if (search && search.trim() !== "") {
      const s = search.trim();
      where.OR = [
        { username: { contains: s, mode: "insensitive" } },
        { full_name: { contains: s, mode: "insensitive" } },
        { email: { contains: s, mode: "insensitive" } },
      ];
    }

    const rows = await prisma.users.findMany({
      where,
      select: STAFF_ACCOUNT_SELECT,
      orderBy: { id: "desc" },
    });

    return (rows || []).map(serializeStaffRow);
  },

  // 2. Lấy chi tiết một tài khoản nhân viên
  findStaffAccountById: async (id) => {
    const userId = toBigInt(id);
    if (userId === null) return null;

    const row = await prisma.users.findFirst({
      where: {
        id: userId,
        role_id: { in: [3n, 4n] },
      },
      select: STAFF_ACCOUNT_SELECT,
    });

    return serializeStaffRow(row);
  },

  // 3. Kiểm tra xem username hoặc email đã tồn tại hay chưa
  checkDuplicate: async ({ username, email, excludeId }) => {
    const excludeBigId = excludeId ? toBigInt(excludeId) : null;

    const userByUsername = await prisma.users.findFirst({
      where: {
        username,
        ...(excludeBigId ? { id: { not: excludeBigId } } : {}),
      },
      select: { id: true, username: true, email: true },
    });

    if (userByUsername) {
      return {
        exists: true,
        field: "username",
        message: "Tên đăng nhập (Username) đã tồn tại trong hệ thống.",
      };
    }

    const userByEmail = await prisma.users.findFirst({
      where: {
        email,
        ...(excludeBigId ? { id: { not: excludeBigId } } : {}),
      },
      select: { id: true, username: true, email: true },
    });

    if (userByEmail) {
      return {
        exists: true,
        field: "email",
        message: "Email đã tồn tại trong hệ thống.",
      };
    }

    return { exists: false };
  },

  // 4. Tạo mới tài khoản nhân viên
  createStaffAccount: async (payload) => {
    const created = await prisma.users.create({
      data: {
        username: payload.username,
        password_hash: payload.password_hash,
        full_name: payload.full_name,
        email: payload.email,
        phone: payload.phone || null,
        role_id: toBigInt(payload.role_id),
        status: payload.status || "ACTIVE",
      },
      select: STAFF_ACCOUNT_SELECT,
    });

    return serializeStaffRow(created);
  },

  // 4b. Tạo tài khoản + hồ sơ tài xế trong CÙNG MỘT transaction (all-or-nothing)
  createStaffAccountWithDriverProfile: async (payload, profile) => {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.users.create({
        data: {
          username: payload.username,
          password_hash: payload.password_hash,
          full_name: payload.full_name,
          email: payload.email,
          phone: payload.phone || null,
          role_id: toBigInt(payload.role_id),
          status: payload.status || "ACTIVE",
        },
        select: { id: true },
      });

      await tx.driver_profiles.create({
        data: {
          user_account_id: user.id,
          license_number: profile.license_number,
          license_class: profile.license_class,
          license_expiry: new Date(`${profile.license_expiry}T00:00:00.000Z`),
          status: profile.status || "ACTIVE",
        },
      });

      return tx.users.findUnique({
        where: { id: user.id },
        select: STAFF_ACCOUNT_SELECT,
      });
    }, { maxWait: 10000, timeout: 15000 });

    return serializeStaffRow(created);
  },

  // 5. Cập nhật thông tin tài khoản nhân viên
  updateStaffAccount: async (id, payload) => {
    const userId = toBigInt(id);
    const existing = await prisma.users.findFirst({
      where: { id: userId, role_id: { in: [3n, 4n] } },
      select: { id: true },
    });
    if (!existing) {
      const err = new Error("Không tìm thấy tài khoản nhân viên để cập nhật.");
      err.statusCode = 404;
      throw err;
    }

    const updateData = {
      updated_at: new Date(),
    };

    if (payload.full_name !== undefined) updateData.full_name = payload.full_name;
    if (payload.email !== undefined) updateData.email = payload.email;
    if (payload.phone !== undefined) updateData.phone = payload.phone;
    if (payload.role_id !== undefined) updateData.role_id = toBigInt(payload.role_id);
    if (payload.status !== undefined) updateData.status = payload.status;
    if (payload.password_hash) updateData.password_hash = payload.password_hash;
    if (payload.password_changed_at !== undefined) {
      updateData.password_changed_at = payload.password_changed_at
        ? new Date(payload.password_changed_at)
        : null;
    }

    const updated = await prisma.users.update({
      where: { id: userId },
      data: updateData,
      select: STAFF_ACCOUNT_SELECT,
    });

    return serializeStaffRow(updated);
  },

  // 5b. Cập nhật tài khoản + đồng bộ hồ sơ tài xế trong CÙNG MỘT transaction
  // driverOp: { type: 'create' | 'update' | 'deactivate', profileId?, data? } | null
  updateStaffAccountWithDriverSync: async (id, payload, driverOp) => {
    const userId = toBigInt(id);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.users.findFirst({
        where: { id: userId, role_id: { in: [3n, 4n] } },
        select: { id: true },
      });
      if (!existing) {
        const err = new Error("Không tìm thấy tài khoản nhân viên để cập nhật.");
        err.statusCode = 404;
        throw err;
      }

      const updateData = { updated_at: new Date() };
      if (payload.full_name !== undefined) updateData.full_name = payload.full_name;
      if (payload.email !== undefined) updateData.email = payload.email;
      if (payload.phone !== undefined) updateData.phone = payload.phone;
      if (payload.role_id !== undefined) updateData.role_id = toBigInt(payload.role_id);
      if (payload.status !== undefined) updateData.status = payload.status;
      if (payload.password_hash) updateData.password_hash = payload.password_hash;
      if (payload.password_changed_at !== undefined) {
        updateData.password_changed_at = payload.password_changed_at
          ? new Date(payload.password_changed_at)
          : null;
      }

      await tx.users.update({ where: { id: userId }, data: updateData });

      if (driverOp) {
        const toDate = (s) => new Date(`${s}T00:00:00.000Z`);
        if (driverOp.type === "create") {
          await tx.driver_profiles.create({
            data: {
              user_account_id: userId,
              license_number: driverOp.data.license_number,
              license_class: driverOp.data.license_class,
              license_expiry: toDate(driverOp.data.license_expiry),
              status: driverOp.data.status || "ACTIVE",
            },
          });
        } else if (driverOp.type === "update") {
          const data = { updated_at: new Date() };
          if (driverOp.data.license_number !== undefined) data.license_number = driverOp.data.license_number;
          if (driverOp.data.license_class !== undefined) data.license_class = driverOp.data.license_class;
          if (driverOp.data.license_expiry !== undefined) data.license_expiry = toDate(driverOp.data.license_expiry);
          if (driverOp.data.status !== undefined) data.status = driverOp.data.status;
          await tx.driver_profiles.update({ where: { id: toBigInt(driverOp.profileId) }, data });
        } else if (driverOp.type === "deactivate") {
          await tx.driver_profiles.update({
            where: { id: toBigInt(driverOp.profileId) },
            data: { status: "INACTIVE", updated_at: new Date() },
          });
        }
      }

      return tx.users.findUnique({ where: { id: userId }, select: STAFF_ACCOUNT_SELECT });
    }, { maxWait: 10000, timeout: 15000 });

    return serializeStaffRow(updated);
  },

  // 6. Cập nhật trạng thái khóa/mở khóa (đồng bộ driver_profiles.status nếu là Tài xế)
  updateAccountStatus: async (id, status) => {
    const userId = toBigInt(id);
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.users.findFirst({
        where: { id: userId, role_id: { in: [3n, 4n] } },
        select: { id: true, role_id: true, driver_profiles: { select: { id: true } } },
      });
      if (!existing) {
        const err = new Error("Không tìm thấy tài khoản nhân viên để cập nhật trạng thái.");
        err.statusCode = 404;
        throw err;
      }

      const now = new Date();
      const userRow = await tx.users.update({
        where: { id: userId },
        data: {
          status,
          updated_at: now,
        },
        select: {
          id: true,
          username: true,
          full_name: true,
          status: true,
          updated_at: true,
        },
      });

      if (Number(existing.role_id) === 4 && existing.driver_profiles?.id) {
        await tx.driver_profiles.update({
          where: { id: existing.driver_profiles.id },
          data: {
            status: status === "LOCKED" ? "INACTIVE" : "ACTIVE",
            updated_at: now,
          },
        });
      }

      return userRow;
    }, { maxWait: 10000, timeout: 15000 });

    return serializePrisma(updated);
  },

  // 7. Lấy danh sách đơn hàng chưa hoàn tất mà Điều phối viên đang phụ trách
  findActiveOrdersForDispatcher: async (userId) => {
    const bigUserId = toBigInt(userId);
    if (bigUserId === null) return [];

    const rows = await prisma.orders.findMany({
      where: {
        responsible_dispatcher_id: bigUserId,
        is_closed: false,
      },
      select: {
        id: true,
        order_code: true,
        order_type: true,
        status: true,
        document_status: true,
        is_closed: true,
        agreed_price: true,
        receiver_name: true,
        created_at: true,
        updated_at: true,
        customers: { select: { company_name: true } },
        locations_orders_pickup_location_idTolocations: { select: { name: true, address: true } },
        locations_orders_delivery_location_idTolocations: { select: { name: true, address: true } },
      },
      orderBy: { id: "desc" },
    });

    return (rows || [])
      .filter((o) => {
        const norm = workloadFlags.normalizeStatus(o.status);
        return !o.is_closed && !workloadFlags.CLOSED_STATUSES.includes(norm);
      })
      .map((o) => ({
        id: toNum(o.id),
        order_code: o.order_code,
        order_type: o.order_type || "Import",
        status: o.status,
        status_key: workloadFlags.normalizeStatus(o.status),
        document_status: o.document_status || "PENDING",
        customer_name: o.customers?.company_name || o.receiver_name || "Khách hàng",
        pickup_address:
          o.locations_orders_pickup_location_idTolocations?.name ||
          o.locations_orders_pickup_location_idTolocations?.address ||
          "—",
        delivery_address:
          o.locations_orders_delivery_location_idTolocations?.name ||
          o.locations_orders_delivery_location_idTolocations?.address ||
          "—",
        agreed_price: toNum(o.agreed_price),
        created_at: o.created_at,
        updated_at: o.updated_at,
      }));
  },

  // 8. Lấy danh sách Điều phối viên đang hoạt động có thể nhận bàn giao đơn
  findReplacementDispatchers: async (excludeUserId) => {
    const excludeBigId = toBigInt(excludeUserId);
    const [dispatchersRaw, openOrdersRaw] = await Promise.all([
      prisma.users.findMany({
        where: {
          role_id: 3n,
          status: "ACTIVE",
          ...(excludeBigId !== null ? { id: { not: excludeBigId } } : {}),
        },
        select: {
          id: true,
          username: true,
          full_name: true,
          email: true,
          phone: true,
          status: true,
        },
        orderBy: { id: "asc" },
      }),
      prisma.orders.findMany({
        where: { is_closed: false },
        select: { responsible_dispatcher_id: true, status: true, is_closed: true },
      }),
    ]);

    const activeCountByDisp = new Map();
    for (const o of openOrdersRaw || []) {
      const norm = workloadFlags.normalizeStatus(o.status);
      if (o.is_closed || workloadFlags.CLOSED_STATUSES.includes(norm)) continue;
      const dId = toNum(o.responsible_dispatcher_id);
      if (dId) activeCountByDisp.set(dId, (activeCountByDisp.get(dId) || 0) + 1);
    }

    return (dispatchersRaw || [])
      .map((d) => {
        const id = toNum(d.id);
        const activeOrders = activeCountByDisp.get(id) || 0;
        const load = workloadFlags.evaluateDispatcherLoad(activeOrders);
        return {
          id,
          username: d.username,
          full_name: d.full_name || d.username,
          email: d.email,
          phone: d.phone || "",
          active_orders: activeOrders,
          load_capacity: load.capacity,
          workload_level: load.level,
          workload_badge: load.label,
        };
      })
      .sort((a, b) => a.active_orders - b.active_orders || a.id - b.id);
  },

  // 9. Lấy danh sách chuyến vận đơn đang hoạt động của Tài xế
  findActiveTripsForDriver: async (driverProfileId) => {
    const bigDriverId = toBigInt(driverProfileId);
    if (bigDriverId === null) return [];

    const rows = await prisma.trip_drivers.findMany({
      where: {
        driver_id: bigDriverId,
        released_time: null,
      },
      select: {
        id: true,
        trip_id: true,
        driver_role: true,
        assignment_type: true,
        assigned_time: true,
        trips: {
          select: {
            id: true,
            trip_code: true,
            status: true,
            planned_start: true,
            planned_distance: true,
            planned_duration: true,
            trip_trucks: {
              select: {
                released_time: true,
                trucks: {
                  select: {
                    id: true,
                    plate_number: true,
                    model: true,
                    required_license_class: true,
                  },
                },
              },
            },
            trip_stops: {
              select: {
                id: true,
                sequence: true,
                stop_type: true,
                order_id: true,
                orders: { select: { id: true, order_code: true, status: true } },
                locations: { select: { name: true, address: true } },
              },
            },
          },
        },
      },
      orderBy: { assigned_time: "desc" },
    });

    const active = [];
    for (const row of rows || []) {
      const trip = row.trips;
      if (!trip || !isTripActiveStatus(trip.status)) continue;

      const truckAssigns = trip.trip_trucks || [];
      const activeTruck =
        truckAssigns.find((ta) => !ta.released_time && ta.trucks) ||
        truckAssigns[0] ||
        null;

      const orderCodeSet = new Set();
      for (const st of trip.trip_stops || []) {
        if (st.orders?.order_code) orderCodeSet.add(st.orders.order_code);
      }

      active.push({
        trip_driver_id: toNum(row.id),
        trip_id: toNum(trip.id),
        trip_code: trip.trip_code || `TRIP-${toNum(trip.id)}`,
        status: trip.status,
        status_key: normalizeTripStatus(trip.status),
        driver_role: row.driver_role || "Primary",
        planned_start: trip.planned_start,
        planned_distance: trip.planned_distance !== null && trip.planned_distance !== undefined ? Number(trip.planned_distance) : null,
        planned_duration: trip.planned_duration !== null && trip.planned_duration !== undefined ? Number(trip.planned_duration) : null,
        plate_number: activeTruck?.trucks?.plate_number || "Chưa gắn xe",
        truck_model: activeTruck?.trucks?.model || "",
        required_license_class: activeTruck?.trucks?.required_license_class || null,
        route_summary: formatRouteSummary(trip.trip_stops || []),
        order_codes: [...orderCodeSet],
      });
    }

    return active;
  },

  // 10. Lấy danh sách Tài xế khả dụng để thay thế trên chuyến
  findReplacementDrivers: async (excludeDriverProfileId) => {
    const excludeBigId = toBigInt(excludeDriverProfileId);
    const todayStr = getTodayGMT7Str();

    const [driversRaw, openAssignmentsRaw] = await Promise.all([
      prisma.driver_profiles.findMany({
        where: {
          ...(excludeBigId !== null ? { id: { not: excludeBigId } } : {}),
          users: { status: "ACTIVE" },
        },
        select: {
          id: true,
          user_account_id: true,
          license_number: true,
          license_class: true,
          license_expiry: true,
          status: true,
          users: {
            select: {
              id: true,
              username: true,
              full_name: true,
              phone: true,
              status: true,
            },
          },
        },
        orderBy: { id: "asc" },
      }),
      prisma.trip_drivers.findMany({
        where: { released_time: null },
        select: {
          driver_id: true,
          trips: { select: { id: true, trip_code: true, status: true } },
        },
      }),
    ]);

    const activeTripsByDriver = new Map();
    for (const a of openAssignmentsRaw || []) {
      if (!a.trips || !isTripActiveStatus(a.trips.status)) continue;
      const dId = toNum(a.driver_id);
      if (!activeTripsByDriver.has(dId)) activeTripsByDriver.set(dId, []);
      activeTripsByDriver.get(dId).push(a.trips.trip_code || `TRIP-${toNum(a.trips.id)}`);
    }

    return (driversRaw || [])
      .map((d) => {
        const id = toNum(d.id);
        const activeTripCodes = activeTripsByDriver.get(id) || [];
        const expiryStr = formatDateOnly(d.license_expiry);
        const licenseExpired = Boolean(expiryStr && expiryStr < todayStr);
        const profileStatus = String(d.status || "ACTIVE").trim().toUpperCase();
        const isProfileReady = ["ACTIVE", "AVAILABLE"].includes(profileStatus);

        return {
          id,
          user_account_id: toNum(d.user_account_id),
          username: d.users?.username || "",
          full_name: d.users?.full_name || d.users?.username || `Tài xế #${id}`,
          phone: d.users?.phone || "",
          license_number: d.license_number || "",
          license_class: String(d.license_class || "C").trim().toUpperCase(),
          license_expiry: expiryStr,
          license_expired: licenseExpired,
          status: profileStatus,
          is_profile_ready: isProfileReady,
          active_trips_count: activeTripCodes.length,
          active_trip_codes: activeTripCodes,
          is_busy: activeTripCodes.length > 0,
        };
      })
      .sort((a, b) => {
        const aReady = a.is_profile_ready && !a.is_busy && !a.license_expired ? 0 : 1;
        const bReady = b.is_profile_ready && !b.is_busy && !b.license_expired ? 0 : 1;
        if (aReady !== bReady) return aReady - bReady;
        return a.active_trips_count - b.active_trips_count || a.id - b.id;
      });
  },

  // 11. Bàn giao 1 hoặc nhiều đơn hàng từ Điều phối viên sắp khóa sang Điều phối viên khác (atomic)
  reassignOrdersTransaction: async ({ orderIds, oldDispatcherId, newDispatcherId, managerId, reason }) => {
    const bigOrderIds = orderIds.map((oid) => toBigInt(oid)).filter((x) => x !== null);
    const bigOldDisp = toBigInt(oldDispatcherId);
    const bigNewDisp = toBigInt(newDispatcherId);
    const bigManager = toBigInt(managerId);
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const targetOrders = await tx.orders.findMany({
        where: {
          id: { in: bigOrderIds },
          responsible_dispatcher_id: bigOldDisp,
          is_closed: false,
        },
        select: { id: true, order_code: true, status: true, is_closed: true },
      });

      const eligible = (targetOrders || []).filter((o) => {
        const norm = workloadFlags.normalizeStatus(o.status);
        return !o.is_closed && !workloadFlags.CLOSED_STATUSES.includes(norm);
      });

      if (eligible.length === 0) {
        const err = new Error("Không tìm thấy đơn hàng đang xử lý nào hợp lệ để chuyển giao.");
        err.statusCode = 400;
        throw err;
      }

      const eligibleIds = eligible.map((o) => o.id);
      await tx.orders.updateMany({
        where: { id: { in: eligibleIds } },
        data: {
          responsible_dispatcher_id: bigNewDisp,
          updated_at: now,
        },
      });

      await tx.activity_logs.createMany({
        data: eligible.map((o) => ({
          actor_id: bigManager,
          actor_type: "MANAGER",
          action: "REASSIGN_ORDER",
          target_type: "ORDER",
          target_id: o.id,
          changes: {
            old_dispatcher_id: Number(oldDispatcherId),
            new_dispatcher_id: Number(newDispatcherId),
            context: "ACCOUNT_LOCK_HANDOVER",
          },
          reason,
          created_time: now,
        })),
      });

      return eligible.map((o) => ({ id: toNum(o.id), order_code: o.order_code }));
    }, { maxWait: 10000, timeout: 15000 });
  },

  // 12. Đổi tài xế trên một chuyến vận đơn trước khi khóa tài khoản (chỉ giải phóng đúng tài xế bị khóa)
  reassignTripDriverTransaction: async ({
    tripId,
    oldDriverProfileId,
    newDriverProfileId,
    newDriverName,
    managerId,
    reason,
  }) => {
    const bigTripId = toBigInt(tripId);
    const bigOldDriver = toBigInt(oldDriverProfileId);
    const bigNewDriver = toBigInt(newDriverProfileId);
    const bigManager = toBigInt(managerId);
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const currentAssignment = await tx.trip_drivers.findFirst({
        where: {
          trip_id: bigTripId,
          driver_id: bigOldDriver,
          released_time: null,
        },
        select: { id: true, driver_role: true },
      });

      if (!currentAssignment) {
        const err = new Error("Tài xế này không còn được phân công trên chuyến xe đã chọn.");
        err.statusCode = 400;
        throw err;
      }

      await tx.trip_drivers.update({
        where: { id: currentAssignment.id },
        data: {
          released_time: now,
          replacement_reason: reason,
        },
      });

      await tx.trip_drivers.create({
        data: {
          trip_id: bigTripId,
          driver_id: bigNewDriver,
          driver_role: currentAssignment.driver_role || "Primary",
          assignment_type: "Replacement",
          assigned_time: now,
          replacement_reason: reason,
        },
      });

      await tx.trips.update({
        where: { id: bigTripId },
        data: { updated_at: now },
      });

      await tx.activity_logs.create({
        data: {
          actor_id: bigManager,
          actor_type: "MANAGER",
          action: "MANAGER_REASSIGN_TRIP_DRIVER",
          target_type: "TRIP",
          target_id: bigTripId,
          changes: {
            trip_id: Number(tripId),
            old_driver_id: Number(oldDriverProfileId),
            new_driver_id: Number(newDriverProfileId),
            new_driver_name: newDriverName,
            driver_role: currentAssignment.driver_role || "Primary",
            context: "ACCOUNT_LOCK_HANDOVER",
          },
          reason,
          created_time: now,
        },
      });

      return { driver_role: currentAssignment.driver_role || "Primary" };
    }, { maxWait: 10000, timeout: 15000 });
  },
};

module.exports = staffAccountModel;
