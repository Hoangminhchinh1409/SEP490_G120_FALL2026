const jwt = require('jsonwebtoken');
const prisma = require('../config/prisma');
const userModel = require('../models/userModel');
const { onModelWrite } = require('../utils/dbWriteEvents');

let maintenanceCache = {
    value: false,
    timestamp: 0
};

const sessionStateCache = new Map();
const SESSION_STATE_TTL_MS = 15000;
// Sau khi bảng users / system_settings bị ghi (khoá tài khoản, đổi role, đổi mật khẩu, bật bảo trì),
// bỏ cache và tạm không cache: ghi trong transaction phát sự kiện trước khi commit.
const AUTH_CACHE_COOLDOWN_MS = 5000;
let sessionCacheDisabledUntil = 0;

onModelWrite(({ model }) => {
    if (model === 'users' || model === 'roles') {
        sessionStateCache.clear();
        sessionCacheDisabledUntil = Date.now() + AUTH_CACHE_COOLDOWN_MS;
    }
    if (model === 'system_settings') {
        maintenanceCache = { value: false, timestamp: 0, disabledUntil: Date.now() + AUTH_CACHE_COOLDOWN_MS };
    }
});

const getCachedSessionState = async (userId, expectedPwdv) => {
    const key = String(userId);
    const now = Date.now();
    const cached = now >= sessionCacheDisabledUntil ? sessionStateCache.get(key) : null;
    if (cached && cached.expiresAt > now) {
        const cachedPwdv = cached.state?.password_changed_at
            ? new Date(cached.state.password_changed_at).getTime()
            : 0;
        if (Number(expectedPwdv || 0) === cachedPwdv) {
            return cached.state;
        }
    }
    const state = await userModel.getAuthSessionState(userId);
    if (Date.now() < sessionCacheDisabledUntil) {
        return state;
    }
    if (sessionStateCache.size > 500) {
        const oldestKey = sessionStateCache.keys().next().value;
        sessionStateCache.delete(oldestKey);
    }
    sessionStateCache.set(key, { state, expiresAt: now + SESSION_STATE_TTL_MS });
    return state;
};

const isMaintenanceActive = async () => {
    const now = Date.now();
    const cacheAllowed = now >= (maintenanceCache.disabledUntil || 0);
    if (cacheAllowed && now - maintenanceCache.timestamp < 30000) {
        return maintenanceCache.value;
    }
    try {
        const setting = await prisma.system_settings.findUnique({
            where: { key: "maintenance_mode" },
            select: { value: true }
        });
        maintenanceCache.value = Boolean(setting && (setting.value === "true" || setting.value === true));
        maintenanceCache.timestamp = now;
        return maintenanceCache.value;
    } catch (err) {
        return false;
    }
};

const requireAuth = async (req, res, next) => {
    let decoded;
    try {
        let token = req.cookies?.token;

        if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
            token = req.headers.authorization.split(' ')[1];
        }

        if (!token) {
            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );
    } catch (error) {
        return res.status(401).json({
            message: 'Invalid or expired token'
        });
    }

    try {
        const sessionState = await getCachedSessionState(decoded.id, decoded.pwdv);
        const passwordChangedAt = sessionState?.password_changed_at
            ? new Date(sessionState.password_changed_at).getTime()
            : 0;

        if (
            !sessionState ||
            String(sessionState.status).toUpperCase() !== 'ACTIVE' ||
            Number(decoded.pwdv || 0) !== passwordChangedAt
        ) {
            return res.status(401).json({
                message: 'Invalid or expired token'
            });
        }

        // Kiểm tra nếu vai trò đã bị thay đổi trong DB so với token JWT (BUG-ADM-18)
        const dbRoleId = Number(sessionState.role_id);
        const tokenRoleId = Number(decoded.role_id);
        if (dbRoleId && dbRoleId !== tokenRoleId) {
            return res.status(401).json({
                message: "User role has been updated. Please log in again.",
                code: "ROLE_CHANGED"
            });
        }

        // Kiểm tra chế độ bảo trì hệ thống (BR-34, MSG56)
        if (dbRoleId !== 1) {
            const maintenance = await isMaintenanceActive();
            if (maintenance) {
                return res.status(403).json({
                    message: "Hệ thống đang bảo trì. Vui lòng quay lại sau.",
                    code: "MSG56"
                });
            }
        }

        req.user = {
            ...decoded,
            role_id: dbRoleId || tokenRoleId,
            role: sessionState.role?.name || decoded.role
        };
        return next();
    } catch (error) {
        console.error('Authentication session check failed:', {
            name: error.name,
            code: error.code || null
        });
        return res.status(500).json({
            message: 'Internal server error'
        });
    }
};

const requireRole = (roles, permissionKey = null) => {
    return async (req, res, next) => {
        if (!req.user) {
            return res.status(403).json({ message: "Forbidden: No user in request" });
        }
        
        const userRoleId = Number(req.user.role_id);
        if (userRoleId === 1) return next(); // Administrator luôn có toàn quyền

        const roleMap = {
            1: "ADMINISTRATOR",
            2: "MANAGER",
            3: "DISPATCHER",
            4: "DRIVER"
        };
        const userRoleName = roleMap[userRoleId] || req.user.role || "";
        
        const normalizedRoles = Array.isArray(roles) ? roles : [roles];
        
        const hasPermission = normalizedRoles.some(r => {
            if (typeof r === "number") return r === userRoleId;
            if (String(r).toUpperCase() === "ADMIN" && (userRoleId === 1 || userRoleName === "ADMINISTRATOR")) return true;
            return String(r).toUpperCase() === userRoleName.toUpperCase();
        });

        if (hasPermission) {
            return next();
        }

        // Kiểm tra quyền xem chéo (Read-Only) đối với phương thức đọc (GET / HEAD)
        if (permissionKey && (req.method === 'GET' || req.method === 'HEAD')) {
            try {
                const keys = Array.isArray(permissionKey) ? permissionKey : [permissionKey];
                const rolePerms = await prisma.role_permissions.findMany({
                    where: {
                        role_id: BigInt(userRoleId),
                        permissions: {
                            key: { in: keys }
                        }
                    },
                    select: { permission_id: true }
                });

                if (rolePerms && rolePerms.length > 0) {
                    req.isReadOnly = true;
                    return next();
                }
            } catch (permErr) {
                console.warn('Cross-role permission check error:', permErr.message);
            }
        }
        
        return res.status(403).json({
            message: "Forbidden: You do not have permission to access this resource",
            code: "MSG30"
        });
    };
};

module.exports = { requireAuth, requireRole };
