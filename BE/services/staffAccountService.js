const bcrypt = require("bcrypt");
const crypto = require("crypto");
const prisma = require("../config/prisma");
const staffAccountModel = require("../models/staffAccountModel");
const userModel = require("../models/userModel");
const notificationModel = require("../models/notificationModel");
const tripService = require("./tripService");
const leaveModel = require("../models/leaveModel");
const { toBigInt } = require("../utils/prismaHelper");

// Role IDs hợp lệ theo quy định hệ thống: Chỉ Dispatcher (3) và Driver (4)
const ALLOWED_STAFF_ROLE_IDS = [3, 4];
const ALLOWED_STAFF_STATUSES = ["ACTIVE", "LOCKED"];
const VALID_LICENSE_CLASSES = ["B2", "C", "FC"];
const LICENSE_RANK = { B2: 1, C: 2, D: 3, E: 4, FC: 5 };
const HANDOVER_REASON_MIN_LENGTH = 5;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_BYTES = 72;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]+$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+() -]{9,15}$/;

const ROLE_NAME_TO_ID = {
  DISPATCHER: 3,
  DRIVER: 4,
};
const ROLE_ID_TO_NAME = {
  3: "DISPATCHER",
  4: "DRIVER",
};

const createHttpError = (message, statusCode = 400, extra = null) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (extra && typeof extra === "object") {
    if (extra.code) err.code = extra.code;
    if (extra.details) err.details = extra.details;
  }
  return err;
};

const assertNoActiveWork = async (existing, actionVerb = "khóa tài khoản") => {
  const roleId = Number(existing.role_id);

  if (roleId === 3) {
    const activeOrders = await staffAccountModel.findActiveOrdersForDispatcher(existing.id);
    if (activeOrders.length > 0) {
      throw createHttpError(
        `Không thể ${actionVerb}: Điều phối viên ${existing.full_name || existing.username} đang phụ trách ${activeOrders.length} đơn hàng chưa hoàn tất. Vui lòng chuyển giao toàn bộ đơn hàng trước.`,
        409,
        {
          code: "ACCOUNT_HAS_ACTIVE_WORK",
          details: {
            blocking_type: "DISPATCHER_ACTIVE_ORDERS",
            blocking_count: activeOrders.length,
          },
        },
      );
    }
    return;
  }

  if (roleId === 4 && existing.driver_profiles?.id) {
    const activeTrips = await staffAccountModel.findActiveTripsForDriver(existing.driver_profiles.id);
    if (activeTrips.length > 0) {
      throw createHttpError(
        `Không thể ${actionVerb}: Tài xế ${existing.full_name || existing.username} đang thực hiện ${activeTrips.length} chuyến vận đơn chưa hoàn tất. Vui lòng đổi tài xế thay thế trước.`,
        409,
        {
          code: "ACCOUNT_HAS_ACTIVE_WORK",
          details: {
            blocking_type: "DRIVER_ACTIVE_TRIPS",
            blocking_count: activeTrips.length,
          },
        },
      );
    }
  }
};

const getTodayGMT7Str = () =>
  new Date(Date.now() + 7 * 3600 * 1000).toISOString().split("T")[0];

const parseValidDateStr = (val, label = "Ngày", { mustBeFutureOrToday = true } = {}) => {
  if (typeof val !== "string" || !val.trim()) {
    throw createHttpError(`${label} là bắt buộc và phải là chuỗi ngày hợp lệ.`, 400);
  }
  const trimmed = val.trim();
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  let isoDate;
  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const m = Number(ymdMatch[2]);
    const d = Number(ymdMatch[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
      throw createHttpError(`${label} không đúng định dạng ngày hợp lệ.`, 400);
    }
    isoDate = trimmed;
  } else {
    const parsedMs = Date.parse(trimmed);
    if (Number.isNaN(parsedMs)) {
      throw createHttpError(`${label} không đúng định dạng ngày hợp lệ.`, 400);
    }
    isoDate = new Date(parsedMs).toISOString().split("T")[0];
  }

  if (mustBeFutureOrToday && isoDate < getTodayGMT7Str()) {
    throw createHttpError(`${label} không được nằm trong quá khứ.`, 400);
  }
  return isoDate;
};

const validatePasswordPolicy = (password) => {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    throw createHttpError(`Mật khẩu phải có ít nhất ${PASSWORD_MIN_LENGTH} ký tự.`, 400);
  }
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
    throw createHttpError(`Mật khẩu không được vượt quá ${PASSWORD_MAX_BYTES} byte.`, 400);
  }
  return password;
};

const isUniqueViolation = (err) => err && err.code === "P2002";

const validateDriverLicensePayload = async (
  { license_number, license_class, license_expiry, expiry },
  { excludeProfileId = null } = {},
) => {
  if (typeof license_number !== "string" || !license_number.trim()) {
    throw createHttpError(
      "Số giấy phép lái xe (license_number) là bắt buộc khi tạo hoặc chuyển sang vai trò Tài xế.",
      400,
    );
  }
  const cleanLicNum = license_number.trim();
  if (cleanLicNum.length > 20) {
    throw createHttpError(
      "Số giấy phép lái xe (license_number) không được vượt quá 20 ký tự.",
      400,
    );
  }

  let cleanLicClass = "C";
  if (license_class !== undefined) {
    if (typeof license_class !== "string" || !license_class.trim()) {
      throw createHttpError("Hạng bằng lái không hợp lệ (chỉ chấp nhận B2, C, FC).", 400);
    }
    cleanLicClass = license_class.trim().toUpperCase();
    if (!VALID_LICENSE_CLASSES.includes(cleanLicClass)) {
      throw createHttpError("Hạng bằng lái không hợp lệ (chỉ chấp nhận B2, C, FC).", 400);
    }
  }

  const rawExpiry = license_expiry !== undefined ? license_expiry : expiry;
  const cleanExpiry = parseValidDateStr(rawExpiry, "Ngày hết hạn GPLX", {
    mustBeFutureOrToday: true,
  });

  const dupLicense = await prisma.driver_profiles.findFirst({
    where: {
      license_number: cleanLicNum,
      ...(excludeProfileId ? { id: { not: toBigInt(excludeProfileId) } } : {}),
    },
    select: { id: true },
  });
  if (dupLicense) {
    throw createHttpError(`Số giấy phép lái xe ${cleanLicNum} đã tồn tại trong hệ thống.`, 409);
  }

  return {
    license_number: cleanLicNum,
    license_class: cleanLicClass,
    license_expiry: cleanExpiry,
  };
};

const formatStaffAccount = (acc) => ({
  id: acc.id,
  username: acc.username,
  full_name: acc.full_name,
  email: acc.email,
  phone: acc.phone || "",
  role_id: acc.role_id,
  role: acc.roles?.name || ROLE_ID_TO_NAME[acc.role_id] || "STAFF",
  status: acc.status,
  driver_profile: acc.driver_profiles || null,
  created_at: acc.created_at,
  updated_at: acc.updated_at,
  last_login_at: acc.last_login_at,
});

const staffAccountService = {
  // 1. Lấy danh sách tài khoản nhân viên kèm tìm kiếm & bộ lọc
  getStaffAccounts: async ({ search, role, status }) => {
    let roleId = null;
    if (role && role !== "ALL") {
      if (typeof role === "number") {
        roleId = role;
      } else if (ROLE_NAME_TO_ID[String(role).toUpperCase()]) {
        roleId = ROLE_NAME_TO_ID[String(role).toUpperCase()];
      }
    }

    const accounts = await staffAccountModel.findStaffAccounts({
      search,
      roleId,
      status: status && status !== "ALL" ? String(status).toUpperCase() : null,
    });

    return accounts.map(formatStaffAccount);
  },

  // 2. Lấy chi tiết tài khoản nhân viên
  getStaffAccountById: async (id) => {
    const acc = await staffAccountModel.findStaffAccountById(id);
    if (!acc) {
      throw createHttpError(
        "Không tìm thấy tài khoản nhân viên hoặc bạn không có quyền truy cập.",
        404,
      );
    }
    return formatStaffAccount(acc);
  },

  // 3. Tạo mới tài khoản nhân viên
  createStaffAccount: async (payload) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw createHttpError("Dữ liệu yêu cầu không hợp lệ.", 400);
    }

    const {
      username,
      full_name,
      email,
      phone,
      role,
      password,
      status = "ACTIVE",
      license_number,
      license_class,
      license_expiry,
      expiry,
    } = payload;

    // Validation kiểu dữ liệu & trường bắt buộc (BUG-MGR-07)
    if (typeof username !== "string" || !username.trim()) {
      throw createHttpError("Tên đăng nhập (Username) là bắt buộc.", 400);
    }
    const cleanUsername = username.trim();
    if (
      cleanUsername.length < 3 ||
      cleanUsername.length > 50 ||
      !USERNAME_REGEX.test(cleanUsername)
    ) {
      throw createHttpError(
        "Tên đăng nhập phải từ 3-50 ký tự và chỉ gồm chữ cái, số, dấu chấm, gạch dưới, gạch ngang.",
        400,
      );
    }

    if (typeof full_name !== "string" || !full_name.trim()) {
      throw createHttpError("Họ và tên (full_name) là bắt buộc.", 400);
    }
    const cleanFullName = full_name.trim();
    if (cleanFullName.length > 100) {
      throw createHttpError("Họ và tên không được vượt quá 100 ký tự.", 400);
    }

    if (typeof email !== "string" || !email.trim()) {
      throw createHttpError("Email là bắt buộc.", 400);
    }
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail.length > 100 || !EMAIL_REGEX.test(cleanEmail)) {
      throw createHttpError("Định dạng email không hợp lệ.", 400);
    }

    let cleanPhone = "";
    if (phone !== undefined && phone !== "") {
      if (typeof phone !== "string") {
        throw createHttpError("Số điện thoại phải là chuỗi ký tự hợp lệ.", 400);
      }
      cleanPhone = phone.trim();
      if (cleanPhone && !PHONE_REGEX.test(cleanPhone)) {
        throw createHttpError("Số điện thoại không hợp lệ.", 400);
      }
    }

    // Kiểm tra Role theo quy tắc
    let targetRoleId = null;
    if (typeof role === "number") {
      targetRoleId = role;
    } else if (typeof role === "string" && ROLE_NAME_TO_ID[role.trim().toUpperCase()]) {
      targetRoleId = ROLE_NAME_TO_ID[role.trim().toUpperCase()];
    }

    if (!targetRoleId || !ALLOWED_STAFF_ROLE_IDS.includes(targetRoleId)) {
      throw createHttpError(
        "Lỗi: Quản lý chỉ được phép tạo tài khoản có vai trò là Điều phối viên hoặc Tài xế.",
        403,
      );
    }

    // Kiểm tra Status chặt chẽ (BUG-MGR-05)
    if (typeof status !== "string" || !status.trim()) {
      throw createHttpError("Trạng thái không hợp lệ (chỉ chấp nhận ACTIVE hoặc LOCKED).", 400);
    }
    const normalizedStatus = status.trim().toUpperCase();
    if (!ALLOWED_STAFF_STATUSES.includes(normalizedStatus)) {
      throw createHttpError("Trạng thái không hợp lệ (chỉ chấp nhận ACTIVE hoặc LOCKED).", 400);
    }

    // Chính sách mật khẩu & không dùng mật khẩu hard-code (BUG-MGR-06)
    let rawPassword;
    if (password !== undefined && password !== null && password !== "") {
      rawPassword = validatePasswordPolicy(password);
    } else {
      rawPassword = crypto.randomBytes(12).toString("base64url");
    }
    const password_hash = await bcrypt.hash(rawPassword, 10);

    // Vai trò Driver: bắt buộc dữ liệu GPLX thật (BUG-MGR-04)
    let validatedLicense = null;
    if (targetRoleId === 4) {
      validatedLicense = await validateDriverLicensePayload({
        license_number,
        license_class,
        license_expiry,
        expiry,
      });
    }

    // Kiểm tra trùng lặp Username & Email
    const dupCheck = await staffAccountModel.checkDuplicate({
      username: cleanUsername,
      email: cleanEmail,
    });
    if (dupCheck.exists) {
      throw createHttpError(dupCheck.message, 409);
    }

    const accountPayload = {
      username: cleanUsername,
      password_hash,
      full_name: cleanFullName,
      email: cleanEmail,
      phone: cleanPhone,
      role_id: targetRoleId,
      status: normalizedStatus,
    };

    let newAccount;
    try {
      if (targetRoleId === 4) {
        // Tạo user + driver_profiles trong 1 transaction: lỗi thì rollback toàn bộ, không để lại tài khoản mồ côi
        newAccount = await staffAccountModel.createStaffAccountWithDriverProfile(accountPayload, {
          ...validatedLicense,
          status: normalizedStatus === "LOCKED" ? "INACTIVE" : "ACTIVE",
        });
      } else {
        newAccount = await staffAccountModel.createStaffAccount(accountPayload);
      }
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw createHttpError(
          "Thông tin bị trùng (tên đăng nhập, email hoặc số GPLX đã tồn tại).",
          409,
        );
      }
      throw err;
    }

    return {
      ...newAccount,
      role: newAccount.roles?.name || ROLE_ID_TO_NAME[newAccount.role_id] || "STAFF",
      driver_profile: newAccount.driver_profiles || null,
    };
  },

  // 4. Cập nhật thông tin tài khoản nhân viên
  updateStaffAccount: async (id, payload) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw createHttpError("Dữ liệu cập nhật không hợp lệ.", 400);
    }

    const existing = await staffAccountModel.findStaffAccountById(id);
    if (!existing) {
      throw createHttpError(
        "Không tìm thấy tài khoản nhân viên hoặc bạn không có quyền cập nhật tài khoản này.",
        404,
      );
    }

    const {
      full_name,
      email,
      phone,
      role,
      status,
      password,
      license_number,
      license_class,
      license_expiry,
      expiry,
    } = payload;
    const updateData = {};

    // Validation kiểu dữ liệu (BUG-MGR-07)
    if (full_name !== undefined) {
      if (typeof full_name !== "string" || !full_name.trim()) {
        throw createHttpError("Họ và tên không được để trống và phải là chuỗi hợp lệ.", 400);
      }
      const cleanName = full_name.trim();
      if (cleanName.length > 100) {
        throw createHttpError("Họ và tên không được vượt quá 100 ký tự.", 400);
      }
      updateData.full_name = cleanName;
    }

    if (phone !== undefined) {
      if (phone === "") {
        updateData.phone = null;
      } else {
        if (typeof phone !== "string") {
          throw createHttpError("Số điện thoại phải là chuỗi ký tự hợp lệ.", 400);
        }
        const cleanPhone = phone.trim();
        if (cleanPhone && !PHONE_REGEX.test(cleanPhone)) {
          throw createHttpError("Số điện thoại không hợp lệ.", 400);
        }
        updateData.phone = cleanPhone || null;
      }
    }

    if (email !== undefined) {
      if (typeof email !== "string" || !email.trim()) {
        throw createHttpError("Email không hợp lệ.", 400);
      }
      const cleanEmail = email.trim().toLowerCase();
      if (cleanEmail.length > 100 || !EMAIL_REGEX.test(cleanEmail)) {
        throw createHttpError("Định dạng email không hợp lệ.", 400);
      }
      updateData.email = cleanEmail;

      const dupCheck = await staffAccountModel.checkDuplicate({
        username: existing.username,
        email: updateData.email,
        excludeId: id,
      });
      if (dupCheck.exists && dupCheck.field === "email") {
        throw createHttpError(dupCheck.message, 409);
      }
    }

    let targetRoleId = Number(existing.role_id);
    if (role !== undefined) {
      let parsedRoleId = null;
      if (typeof role === "number") parsedRoleId = role;
      else if (typeof role === "string" && ROLE_NAME_TO_ID[role.trim().toUpperCase()]) {
        parsedRoleId = ROLE_NAME_TO_ID[role.trim().toUpperCase()];
      }

      if (!parsedRoleId || !ALLOWED_STAFF_ROLE_IDS.includes(parsedRoleId)) {
        throw createHttpError("Lỗi: Quản lý chỉ được phép gán vai trò Điều phối viên hoặc Tài xế.", 403);
      }
      targetRoleId = parsedRoleId;
      if (targetRoleId !== Number(existing.role_id)) {
        updateData.role_id = targetRoleId;
        updateData.password_changed_at = new Date().toISOString();
      }
    }

    // Kiểm tra Status chặt chẽ (BUG-MGR-05)
    if (status !== undefined) {
      if (typeof status !== "string" || !status.trim()) {
        throw createHttpError("Trạng thái không hợp lệ (chỉ chấp nhận ACTIVE hoặc LOCKED).", 400);
      }
      const normalizedStatus = status.trim().toUpperCase();
      if (!ALLOWED_STAFF_STATUSES.includes(normalizedStatus)) {
        throw createHttpError("Trạng thái không hợp lệ (chỉ chấp nhận ACTIVE hoặc LOCKED).", 400);
      }
      updateData.status = normalizedStatus;
    }

    // Chính sách mật khẩu >= 8 ký tự (BUG-MGR-06)
    if (password !== undefined && password !== null && password !== "") {
      const validPwd = validatePasswordPolicy(password);
      updateData.password_hash = await bcrypt.hash(validPwd, 10);
      updateData.password_changed_at = new Date().toISOString();
    }

    // Đồng bộ hồ sơ tài xế theo vai trò mới (BUG-MGR-04)
    const existingProfile = existing.driver_profiles || null;
    const roleChanged = targetRoleId !== Number(existing.role_id);
    const isLocking = updateData.status === "LOCKED" && String(existing.status || "").toUpperCase() !== "LOCKED";

    if (isLocking || roleChanged) {
      await assertNoActiveWork(
        existing,
        roleChanged && !isLocking ? "đổi vai trò tài khoản" : "khóa tài khoản",
      );
    }
    const hasLicensePayload =
      license_number !== undefined ||
      license_class !== undefined ||
      license_expiry !== undefined ||
      expiry !== undefined;

    let driverOp = null;
    if (targetRoleId === 4) {
      const effectiveStatus = updateData.status || existing.status;
      const profileStatus = effectiveStatus === "LOCKED" ? "INACTIVE" : "ACTIVE";

      if (!existingProfile || hasLicensePayload) {
        const validatedLicense = await validateDriverLicensePayload(
          {
            license_number:
              license_number !== undefined ? license_number : existingProfile?.license_number,
            license_class:
              license_class !== undefined ? license_class : existingProfile?.license_class,
            license_expiry:
              license_expiry !== undefined
                ? license_expiry
                : expiry !== undefined
                  ? expiry
                  : existingProfile?.license_expiry,
          },
          { excludeProfileId: existingProfile?.id || null },
        );
        if (!existingProfile) {
          driverOp = { type: "create", data: { ...validatedLicense, status: profileStatus } };
        } else {
          driverOp = {
            type: "update",
            profileId: existingProfile.id,
            data: {
              ...validatedLicense,
              ...(roleChanged || updateData.status !== undefined ? { status: profileStatus } : {}),
            },
          };
        }
      } else if (roleChanged || updateData.status !== undefined) {
        driverOp = { type: "update", profileId: existingProfile.id, data: { status: profileStatus } };
      }
    } else if (roleChanged && Number(existing.role_id) === 4 && existingProfile) {
      driverOp = { type: "deactivate", profileId: existingProfile.id };
    }

    let updated;
    try {
      updated = await staffAccountModel.updateStaffAccountWithDriverSync(id, updateData, driverOp);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw createHttpError("Thông tin bị trùng (email hoặc số GPLX đã tồn tại).", 409);
      }
      throw err;
    }

    userModel.invalidateAuthSessionCache(id);
    return {
      ...updated,
      role: updated.roles?.name || ROLE_ID_TO_NAME[updated.role_id] || "STAFF",
      driver_profile: updated.driver_profiles || null,
    };
  },

  // 5. Cập nhật trạng thái Khóa / Mở khóa tài khoản
  toggleStaffAccountStatus: async (id, status) => {
    const existing = await staffAccountModel.findStaffAccountById(id);
    if (!existing) {
      throw createHttpError(
        "Không tìm thấy tài khoản nhân viên hoặc bạn không có quyền cập nhật tài khoản này.",
        404,
      );
    }

    let newStatus;
    if (status !== undefined && status !== null && status !== "") {
      if (typeof status !== "string") {
        throw createHttpError("Trạng thái không hợp lệ (chỉ chấp nhận ACTIVE hoặc LOCKED).", 400);
      }
      newStatus = status.trim().toUpperCase();
    } else {
      newStatus = existing.status === "ACTIVE" ? "LOCKED" : "ACTIVE";
    }

    if (!ALLOWED_STAFF_STATUSES.includes(newStatus)) {
      throw createHttpError("Trạng thái không hợp lệ (chỉ chấp nhận ACTIVE hoặc LOCKED).", 400);
    }

    if (newStatus === "LOCKED") {
      await assertNoActiveWork(existing, "khóa tài khoản");
    }

    const updated = await staffAccountModel.updateAccountStatus(id, newStatus);
    userModel.invalidateAuthSessionCache(id);
    return {
      id: updated.id,
      username: updated.username,
      full_name: updated.full_name,
      status: updated.status,
      message:
        newStatus === "LOCKED"
          ? `Đã khóa tài khoản ${updated.username} thành công.`
          : `Đã mở khóa tài khoản ${updated.username} thành công.`,
    };
  },

  // 6. Kiểm tra điều kiện khóa tài khoản (đơn hàng đang xử lý / vận đơn đang chạy)
  getAccountLockCheck: async (id) => {
    const existing = await staffAccountModel.findStaffAccountById(id);
    if (!existing) {
      throw createHttpError(
        "Không tìm thấy tài khoản nhân viên hoặc bạn không có quyền truy cập.",
        404,
      );
    }

    const roleId = Number(existing.role_id);
    let activeOrders = [];
    let replacementDispatchers = [];
    let activeTrips = [];
    let replacementDrivers = [];

    if (roleId === 3) {
      [activeOrders, replacementDispatchers] = await Promise.all([
        staffAccountModel.findActiveOrdersForDispatcher(existing.id),
        staffAccountModel.findReplacementDispatchers(existing.id),
      ]);
    } else if (roleId === 4) {
      const driverProfileId = existing.driver_profiles?.id || null;
      [activeTrips, replacementDrivers] = await Promise.all([
        driverProfileId ? staffAccountModel.findActiveTripsForDriver(driverProfileId) : Promise.resolve([]),
        staffAccountModel.findReplacementDrivers(driverProfileId),
      ]);
    }

    const blockingCount = roleId === 3 ? activeOrders.length : activeTrips.length;
    const canLock = blockingCount === 0;
    const blockingType = canLock
      ? null
      : roleId === 3
        ? "DISPATCHER_ACTIVE_ORDERS"
        : "DRIVER_ACTIVE_TRIPS";

    return {
      can_lock: canLock,
      blocking_type: blockingType,
      blocking_count: blockingCount,
      account: formatStaffAccount(existing),
      active_orders: activeOrders,
      replacement_dispatchers: replacementDispatchers,
      active_trips: activeTrips,
      replacement_drivers: replacementDrivers,
    };
  },

  // 7. Chuyển giao 1 hoặc nhiều đơn hàng của Điều phối viên trước khi khóa tài khoản
  reassignDispatcherOrdersBeforeLock: async (accountId, { orderIds, newDispatcherId, reason, managerId } = {}) => {
    const existing = await staffAccountModel.findStaffAccountById(accountId);
    if (!existing) {
      throw createHttpError("Không tìm thấy tài khoản điều phối viên.", 404);
    }
    if (Number(existing.role_id) !== 3) {
      throw createHttpError("Thao tác chuyển giao đơn chỉ áp dụng cho tài khoản Điều phối viên.", 400);
    }

    const targetDispId = Number(newDispatcherId);
    if (!Number.isInteger(targetDispId) || targetDispId <= 0) {
      throw createHttpError("Vui lòng chọn điều phối viên nhận bàn giao hợp lệ.", 400);
    }
    if (Number(existing.id) === targetDispId) {
      throw createHttpError("Không thể chuyển đơn cho chính điều phối viên đang bị khóa.", 400);
    }

    // Lý do bắt buộc: không tự điền lý do mặc định
    const cleanReason = typeof reason === "string" ? reason.trim() : "";
    if (!cleanReason) {
      throw createHttpError("Vui lòng nhập lý do chuyển giao đơn hàng.", 400);
    }
    if (cleanReason.length < HANDOVER_REASON_MIN_LENGTH) {
      throw createHttpError(
        `Lý do chuyển giao cần tối thiểu ${HANDOVER_REASON_MIN_LENGTH} ký tự.`,
        400,
      );
    }

    const targetDisp = await staffAccountModel.findStaffAccountById(targetDispId);
    if (!targetDisp || Number(targetDisp.role_id) !== 3) {
      throw createHttpError("Không tìm thấy điều phối viên nhận bàn giao.", 404);
    }
    if (String(targetDisp.status || "").toUpperCase() !== "ACTIVE") {
      throw createHttpError("Không thể chuyển đơn cho điều phối viên đang bị khóa.", 400);
    }

    // Không gửi danh sách = chuyển toàn bộ đơn đang xử lý. Đã gửi thì phải là danh sách mã đơn hợp lệ,
    // mã rác không được lọc bỏ rồi rơi vào "chuyển tất cả".
    let targetOrderIds;
    if (orderIds === undefined || orderIds === null) {
      const currentActive = await staffAccountModel.findActiveOrdersForDispatcher(existing.id);
      targetOrderIds = currentActive.map((o) => o.id);
    } else {
      const parsedIds = Array.isArray(orderIds) ? orderIds.map((x) => Number(x)) : [];
      if (parsedIds.length === 0 || parsedIds.some((n) => !Number.isInteger(n) || n <= 0)) {
        throw createHttpError("Danh sách đơn hàng cần chuyển giao không hợp lệ.", 400);
      }
      targetOrderIds = [...new Set(parsedIds)];
    }

    if (targetOrderIds.length === 0) {
      throw createHttpError("Điều phối viên này không còn đơn hàng nào đang xử lý.", 400);
    }

    const reassignedOrders = await staffAccountModel.reassignOrdersTransaction({
      orderIds: targetOrderIds,
      oldDispatcherId: existing.id,
      newDispatcherId: targetDispId,
      managerId,
      reason: cleanReason.slice(0, 250),
    });

    const targetName = targetDisp.full_name || targetDisp.username;
    const codesPreview = reassignedOrders.map((o) => o.order_code).slice(0, 5).join(", ");
    const extraCount = reassignedOrders.length > 5 ? ` và ${reassignedOrders.length - 5} đơn khác` : "";
    const msg =
      reassignedOrders.length === 1
        ? `Đơn ${codesPreview} đã được chuyển cho ${targetName} phụ trách.`
        : `Đã chuyển ${reassignedOrders.length} đơn hàng (${codesPreview}${extraCount}) cho ${targetName} phụ trách.`;

    try {
      await Promise.all([
        notificationModel.createSystemNotification({
          userAccountId: targetDispId,
          targetType: "ORDER",
          targetId: reassignedOrders[0]?.id || null,
          message: `${msg} Lý do: ${cleanReason}`,
        }),
        notificationModel.createSystemNotification({
          userAccountId: Number(existing.id),
          targetType: "ORDER",
          targetId: reassignedOrders[0]?.id || null,
          message: `${msg} Lý do: ${cleanReason}`,
        }),
      ]);
    } catch (notifErr) {
      console.warn("[staffAccountService] reassignDispatcherOrders notif warning:", notifErr.message);
    }

    const lockCheck = await staffAccountService.getAccountLockCheck(accountId);
    return {
      message: msg,
      reassigned_count: reassignedOrders.length,
      reassigned_orders: reassignedOrders,
      lock_check: lockCheck,
    };
  },

  // 8. Đổi tài xế thay thế cho 1 chuyến vận đơn trước khi khóa tài khoản Tài xế
  reassignTripDriverBeforeLock: async (accountId, { tripId, newDriverId, reason, managerId } = {}) => {
    const existing = await staffAccountModel.findStaffAccountById(accountId);
    if (!existing) {
      throw createHttpError("Không tìm thấy tài khoản tài xế.", 404);
    }
    if (Number(existing.role_id) !== 4 || !existing.driver_profiles?.id) {
      throw createHttpError("Thao tác đổi tài xế chỉ áp dụng cho tài khoản Tài xế có hồ sơ hợp lệ.", 400);
    }

    const numTripId = Number(tripId);
    const numNewDriverId = Number(newDriverId);
    const oldDriverProfileId = Number(existing.driver_profiles.id);

    if (!Number.isInteger(numTripId) || numTripId <= 0) {
      throw createHttpError("Vui lòng chọn chuyến xe hợp lệ.", 400);
    }
    if (!Number.isInteger(numNewDriverId) || numNewDriverId <= 0) {
      throw createHttpError("Vui lòng chọn tài xế thay thế hợp lệ.", 400);
    }
    if (numNewDriverId === oldDriverProfileId) {
      throw createHttpError("Không thể chọn chính tài xế sắp bị khóa làm tài xế thay thế.", 400);
    }

    const cleanReason = String(reason || "Đổi tài xế thay thế trước khi khóa tài khoản tài xế").trim();
    if (cleanReason.length < HANDOVER_REASON_MIN_LENGTH) {
      throw createHttpError(
        `Lý do đổi tài xế cần tối thiểu ${HANDOVER_REASON_MIN_LENGTH} ký tự.`,
        400,
      );
    }

    const activeTrips = await staffAccountModel.findActiveTripsForDriver(oldDriverProfileId);
    const targetTrip = activeTrips.find((t) => Number(t.trip_id) === numTripId);
    if (!targetTrip) {
      throw createHttpError("Chuyến vận đơn này không còn ở trạng thái đang thực hiện của tài xế.", 400);
    }

    const candidates = await staffAccountModel.findReplacementDrivers(oldDriverProfileId);
    const replacement = candidates.find((d) => Number(d.id) === numNewDriverId);
    if (!replacement) {
      throw createHttpError("Không tìm thấy tài xế thay thế hoặc tài khoản tài xế đã bị khóa.", 404);
    }
    if (!replacement.is_profile_ready) {
      throw createHttpError(
        `Tài xế ${replacement.full_name} hiện không ở trạng thái sẵn sàng (${replacement.status}).`,
        400,
      );
    }
    if (replacement.is_busy) {
      throw createHttpError(
        `Tài xế ${replacement.full_name} đang thực hiện chuyến ${replacement.active_trip_codes.join(", ")}, không thể nhận thêm chuyến.`,
        400,
        { code: "MSG26" },
      );
    }
    if (replacement.license_expired) {
      throw createHttpError(
        `Giấy phép lái xe của tài xế ${replacement.full_name} đã hết hạn (${replacement.license_expiry}).`,
        400,
        { code: "MSG35" },
      );
    }

    if (targetTrip.required_license_class) {
      const reqClass = String(targetTrip.required_license_class).trim().toUpperCase();
      const drvClass = String(replacement.license_class || "").trim().toUpperCase();
      const reqRank = LICENSE_RANK[reqClass] || 0;
      const drvRank = LICENSE_RANK[drvClass] || 0;
      if (reqRank > 0 && drvRank < reqRank) {
        throw createHttpError(
          `Tài xế ${replacement.full_name} có bằng hạng ${drvClass || "N/A"} không đủ điều kiện lái xe ${targetTrip.plate_number} (yêu cầu hạng ${reqClass}).`,
          400,
          { code: "MSG35" },
        );
      }
    }

    await staffAccountModel.reassignTripDriverTransaction({
      tripId: numTripId,
      oldDriverProfileId,
      newDriverProfileId: numNewDriverId,
      newDriverName: replacement.full_name,
      managerId,
      reason: cleanReason.slice(0, 250),
    });

    tripService.invalidateTripsCache();
    leaveModel.invalidateLeaveReassignmentCache();

    const msg = `Đã chuyển chuyến ${targetTrip.trip_code} (${targetTrip.plate_number}) sang tài xế ${replacement.full_name}.`;
    try {
      await Promise.all([
        replacement.user_account_id
          ? notificationModel.createSystemNotification({
              userAccountId: replacement.user_account_id,
              targetType: "TRIP",
              targetId: numTripId,
              message: `Bạn được Quản lý điều chuyển thay thế thực hiện chuyến ${targetTrip.trip_code} (${targetTrip.plate_number}). Lý do: ${cleanReason}`,
            })
          : Promise.resolve(),
        notificationModel.createSystemNotification({
          userAccountId: Number(existing.id),
          targetType: "TRIP",
          targetId: numTripId,
          message: `Chuyến ${targetTrip.trip_code} đã được bàn giao cho tài xế ${replacement.full_name}. Lý do: ${cleanReason}`,
        }),
      ]);
    } catch (notifErr) {
      console.warn("[staffAccountService] reassignTripDriver notif warning:", notifErr.message);
    }

    const lockCheck = await staffAccountService.getAccountLockCheck(accountId);
    return {
      message: msg,
      trip_id: numTripId,
      trip_code: targetTrip.trip_code,
      new_driver_id: numNewDriverId,
      new_driver_name: replacement.full_name,
      lock_check: lockCheck,
    };
  },
};

module.exports = staffAccountService;
