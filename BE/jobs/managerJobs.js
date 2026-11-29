const fleetService = require("../services/fleetService");
const claimService = require("../services/claimService");
const cloudinaryService = require("../services/cloudinaryService");
const prisma = require('../config/prisma');
const queueAdapter = require('./queueAdapter');
const { computeContinuousDrivingA7, computeTripDistancesA8 } = require('../utils/drivingMetricsHelper');

const extractCloudinaryPublicId = (fileUrl) => {
  if (!fileUrl || typeof fileUrl !== 'string') return null;
  const idx = fileUrl.indexOf('/upload/');
  if (idx === -1) return null;
  let after = fileUrl.slice(idx + 8);
  after = after.replace(/^v\d+\//, '');
  const dotIdx = after.lastIndexOf('.');
  return dotIdx > 0 ? after.slice(0, dotIdx) : after;
};

const LOCK_KEYS = {
  JOB_01: 1001,
  JOB_02: 1002,
  JOB_03: 1003,
  JOB_04: 1004,
  JOB_06: 1006,
  JOB_07: 1007,
  JOB_08: 1008
};

const readNumericSetting = async (key, defaultValue) => {
  try {
    const setting = await prisma.system_settings.findUnique({
      where: { key },
      select: { value: true }
    });
    if (setting && setting.value !== null && setting.value !== undefined) {
      const rawVal = typeof setting.value === 'object'
        ? (setting.value.days ?? setting.value.value)
        : setting.value;
      const parsed = parseInt(String(rawVal), 10);
      if (Number.isInteger(parsed) && parsed > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn(`[Settings] Không đọc được ${key}, dùng mặc định ${defaultValue}:`, err.message);
  }
  return defaultValue;
};

// JOB-06: Tự động khóa xe hết hạn đăng kiểm (trừ xe đang ON_TRIP) và gửi cảnh báo 30 ngày lúc 06:00 mỗi ngày
const getTodayGMT7Str = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().split('T')[0];

const addDaysToDateStr = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
};

const runJob06_AutoLockExpiredTrucks = async () => {
  try {
    const todayStr = getTodayGMT7Str();
    const todayDate = new Date(`${todayStr}T00:00:00.000Z`);
    const reminderCutoffDate = new Date(`${addDaysToDateStr(todayStr, 30)}T23:59:59.999Z`);

    // 1. Khóa các xe hết hạn đăng kiểm (không khóa xe đang chạy chuyến ON_TRIP/IN_TRANSIT/IN_PROGRESS)
    const expiredTrucks = await prisma.trucks.findMany({
      where: {
        inspection_expiry: { lt: todayDate },
        status: {
          notIn: ['INACTIVE', 'Inactive', 'ON_TRIP', 'On Trip', 'IN_TRANSIT', 'IN_PROGRESS']
        },
        deleted_at: null
      },
      select: { id: true, plate_number: true, inspection_expiry: true, status: true }
    });

    if (expiredTrucks && expiredTrucks.length > 0) {
      await prisma.trucks.updateMany({
        where: { id: { in: expiredTrucks.map((t) => t.id) } },
        data: {
          status: 'INACTIVE',
          updated_at: new Date()
        }
      });
      console.log(`[JOB-06] Đã khóa ${expiredTrucks.length} xe hết hạn đăng kiểm sang INACTIVE:`, expiredTrucks.map((t) => t.plate_number));
    }

    // 2. Cảnh báo giấy tờ sắp hết hạn trong vòng 30 ngày (Đăng kiểm xe, Bảo hiểm xe, GPLX tài xế) - không trùng lặp trong ngày
    const [managers, expiringTrucks, expiringDrivers] = await Promise.all([
      prisma.users.findMany({
        where: { role_id: 2n, status: { in: ['ACTIVE', 'Active'] } },
        select: { id: true }
      }),
      prisma.trucks.findMany({
        where: {
          deleted_at: null,
          status: { notIn: ['INACTIVE', 'Inactive'] },
          OR: [
            { inspection_expiry: { lte: reminderCutoffDate } },
            { insurance_expiry: { lte: reminderCutoffDate } }
          ]
        },
        select: { id: true, plate_number: true, inspection_expiry: true, insurance_expiry: true }
      }),
      prisma.driver_profiles.findMany({
        where: {
          status: { notIn: ['INACTIVE', 'Inactive', 'SUSPENDED'] },
          license_expiry: { lte: reminderCutoffDate }
        },
        select: {
          id: true,
          license_number: true,
          license_expiry: true,
          users: { select: { full_name: true, username: true } }
        }
      })
    ]);

    const alerts = [];
    for (const t of expiringTrucks || []) {
      if (t.inspection_expiry && new Date(t.inspection_expiry) <= reminderCutoffDate) {
        const expStr = new Date(t.inspection_expiry).toISOString().split('T')[0];
        const daysLeft = Math.ceil((new Date(`${expStr}T00:00:00.000Z`) - todayDate) / 86400000);
        alerts.push({
          tag: `[JOB-06 ${todayStr}][TRUCK_INSPECTION:${t.id}]`,
          targetType: 'TRUCK',
          targetId: t.id,
          message: `[JOB-06 ${todayStr}][TRUCK_INSPECTION:${t.id}] Xe ${t.plate_number} ${daysLeft < 0 ? 'đã hết hạn' : `còn ${daysLeft} ngày hết hạn`} đăng kiểm (${expStr}).`
        });
      }
      if (t.insurance_expiry && new Date(t.insurance_expiry) <= reminderCutoffDate) {
        const expStr = new Date(t.insurance_expiry).toISOString().split('T')[0];
        const daysLeft = Math.ceil((new Date(`${expStr}T00:00:00.000Z`) - todayDate) / 86400000);
        alerts.push({
          tag: `[JOB-06 ${todayStr}][TRUCK_INSURANCE:${t.id}]`,
          targetType: 'TRUCK',
          targetId: t.id,
          message: `[JOB-06 ${todayStr}][TRUCK_INSURANCE:${t.id}] Xe ${t.plate_number} ${daysLeft < 0 ? 'đã hết hạn' : `còn ${daysLeft} ngày hết hạn`} bảo hiểm (${expStr}).`
        });
      }
    }

    for (const d of expiringDrivers || []) {
      if (d.license_expiry && new Date(d.license_expiry) <= reminderCutoffDate) {
        const expStr = new Date(d.license_expiry).toISOString().split('T')[0];
        const daysLeft = Math.ceil((new Date(`${expStr}T00:00:00.000Z`) - todayDate) / 86400000);
        const drvName = d.users?.full_name || d.users?.username || `Tài xế #${d.id}`;
        alerts.push({
          tag: `[JOB-06 ${todayStr}][DRIVER_LICENSE:${d.id}]`,
          targetType: 'DRIVER',
          targetId: d.id,
          message: `[JOB-06 ${todayStr}][DRIVER_LICENSE:${d.id}] GPLX ${d.license_number} của ${drvName} ${daysLeft < 0 ? 'đã hết hạn' : `còn ${daysLeft} ngày hết hạn`} (${expStr}).`
        });
      }
    }

    let alertsSent = 0;
    if (alerts.length > 0 && managers.length > 0) {
      const existingToday = await prisma.notifications.findMany({
        where: {
          user_account_id: { in: managers.map((m) => m.id) },
          message: { contains: `[JOB-06 ${todayStr}]` }
        },
        select: { user_account_id: true, message: true }
      });
      const existingKeys = new Set(
        (existingToday || []).map((n) => `${n.user_account_id}:${n.message.slice(0, 48)}`)
      );

      const toInsert = [];
      for (const m of managers) {
        for (const a of alerts) {
          const already = (existingToday || []).some(
            (n) => Number(n.user_account_id) === Number(m.id) && n.message.includes(a.tag)
          );
          const key = `${m.id}:${a.message.slice(0, 48)}`;
          if (!already && !existingKeys.has(key)) {
            toInsert.push({
              user_account_id: m.id,
              target_type: a.targetType,
              target_id: a.targetId,
              message: a.message
            });
          }
        }
      }

      if (toInsert.length > 0) {
        await prisma.notifications.createMany({ data: toInsert });
        alertsSent = toInsert.length;
      }
    }

    console.log(`[JOB-06] Hoàn tất kiểm tra hạn giấy tờ (${todayStr}): khóa ${expiredTrucks.length} xe, gửi ${alertsSent} cảnh báo.`);
    return { lockedCount: expiredTrucks.length, alertsSent, alertItems: alerts.length };
  } catch (err) {
    console.warn('[JOB-06] Lỗi thực thi kiểm tra hạn đăng kiểm:', err.message);
    return { lockedCount: 0, alertsSent: 0, error: true };
  }
};

// JOB-03: Tự động gắn cờ đơn chờ quá lâu (BR-09), chứng từ quá hạn (MSG32) & dừng điểm >60p (MSG68)
const runJob03_FlagOverdueOrders = async () => {
  try {
    const now = new Date();
    const [limitMinutes, waitingHoursThreshold, docDeadlineHours] = await Promise.all([
      readNumericSetting('waiting_too_long_minutes', 60),
      readNumericSetting('waiting_too_long_hours', 4),
      readNumericSetting('document_deadline_hours', 24)
    ]);

    const orders = await prisma.orders.findMany({
      where: {
        status: { in: ['DRAFT', 'CONFIRMED', 'READY_FOR_PLANNING'] },
        is_closed: false
      },
      select: {
        id: true,
        order_code: true,
        status: true,
        document_status: true,
        responsible_dispatcher_id: true,
        created_at: true,
        updated_at: true,
        ready_for_planning_at: true,
        waiting_too_long: true,
        trip_stops: { select: { id: true } }
      }
    });

    for (const o of orders || []) {
      const startTime = new Date(o.created_at);
      const ageHours = (now - startTime) / (1000 * 60 * 60);
      const hasTrip = Array.isArray(o.trip_stops) && o.trip_stops.length > 0;

      let shouldFlag = false;
      if (o.status === 'DRAFT' && ageHours > waitingHoursThreshold) {
        shouldFlag = true;
      } else if (o.status === 'CONFIRMED' && ageHours > waitingHoursThreshold) {
        shouldFlag = true;
      } else if (o.status === 'READY_FOR_PLANNING' && !hasTrip) {
        const readyBase = o.ready_for_planning_at || o.updated_at || o.created_at;
        const readyAgeHours = (now - new Date(readyBase)) / (1000 * 60 * 60);
        if (readyAgeHours > waitingHoursThreshold) {
          shouldFlag = true;
        }
      }

      if (o.status === 'CONFIRMED' && ageHours > docDeadlineHours && String(o.document_status || '').toUpperCase() !== 'APPROVED') {
        shouldFlag = true;
        if (o.responsible_dispatcher_id && prisma.notifications?.findFirst) {
          const msgTag = `[MSG32][ORDER:${o.id}]`;
          const already = await prisma.notifications.findFirst({
            where: {
              user_account_id: o.responsible_dispatcher_id,
              message: { contains: msgTag }
            },
            select: { id: true }
          }).catch(() => null);
          if (!already) {
            await prisma.notifications.create({
              data: {
                user_account_id: o.responsible_dispatcher_id,
                target_type: 'ORDER',
                target_id: o.id,
                message: `${msgTag} Đơn ${o.order_code} đã quá ${docDeadlineHours}h chưa hoàn tất chứng từ.`
              }
            }).catch(() => {});
          }
        }
      }

      if (shouldFlag && !o.waiting_too_long) {
        await prisma.orders.update({
          where: { id: o.id },
          data: { waiting_too_long: true, updated_at: now }
        });
      } else if (!shouldFlag && o.waiting_too_long) {
        await prisma.orders.update({
          where: { id: o.id },
          data: { waiting_too_long: false, updated_at: now }
        });
      }
    }

    // Gỡ cờ đối với đơn đã rời nhóm trạng thái chờ hoặc READY_FOR_PLANNING đã gán chuyến
    const ordersToUnflag = await prisma.orders.findMany({
      where: {
        waiting_too_long: true,
        status: { notIn: ['DRAFT', 'CONFIRMED', 'READY_FOR_PLANNING'] }
      },
      select: { id: true }
    });

    if (ordersToUnflag && ordersToUnflag.length > 0) {
      await prisma.orders.updateMany({
        where: { id: { in: ordersToUnflag.map((lo) => lo.id) } },
        data: { waiting_too_long: false, updated_at: now }
      });
    }

    // MSG68: Cảnh báo Điều phối viên nếu điểm dừng ở trạng thái Arrived quá ngưỡng (60p) chưa Left
    if (prisma.trip_stops?.findMany && prisma.users?.findMany) {
      const waitCutoff = new Date(now.getTime() - limitMinutes * 60000);
      const stalledStops = await prisma.trip_stops.findMany({
        where: {
          status: 'Arrived',
          actual_arrival: { lt: waitCutoff }
        },
        select: { id: true, trip_id: true, sequence: true, order_id: true }
      }).catch(() => []);

      if (stalledStops.length > 0) {
        const dispatchers = await prisma.users.findMany({
          where: { role_id: 3n, status: { in: ['ACTIVE', 'Active'] }, deleted_at: null },
          select: { id: true }
        }).catch(() => []);
        for (const st of stalledStops) {
          const msgTag = `[MSG68][STOP:${st.id}]`;
          for (const disp of dispatchers || []) {
            const exists = await prisma.notifications.findFirst({
              where: { user_account_id: disp.id, message: { contains: msgTag } },
              select: { id: true }
            }).catch(() => null);
            if (!exists) {
              await prisma.notifications.create({
                data: {
                  user_account_id: disp.id,
                  target_type: 'TRIP',
                  target_id: st.trip_id,
                  message: `${msgTag} Xe đã dừng tại điểm #${st.sequence} quá ${limitMinutes} phút chưa rời đi.`
                }
              }).catch(() => {});
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn('[JOB-03] Lỗi gắn cờ đơn ách tắc:', err.message);
  }
};

// JOB-02: Kiểm tra A7 4h lái liên tục (MSG44), sắp hết ca (MSG53) & tính A8 actual_distance trên chuyến Completed
const runJob02_CheckDriverShiftOvertime = async () => {
  try {
    const todayDate = new Date(`${getTodayGMT7Str()}T00:00:00.000Z`);
    const nowTime = new Date();
    const soonThreshold = new Date(nowTime.getTime() + 30 * 60000);

    // 1. Kiểm tra lái liên tục A7 (MSG44) trên các chuyến đang chạy
    const activeTrips = await prisma.trips.findMany({
      where: { status: { in: ['IN_PROGRESS', 'In Progress', 'IN_TRANSIT', 'In Transit'] } },
      select: { id: true, trip_code: true, status: true, created_by: true }
    });

    if (activeTrips && activeTrips.length > 0) {
      for (const trip of activeTrips) {
        const [events, drivers] = await Promise.all([
          prisma.trip_events?.findMany
            ? prisma.trip_events.findMany({
                where: { trip_id: trip.id },
                select: { event_type: true, trip_stop_id: true, phone_time: true, created_at: true },
                orderBy: { phone_time: 'asc' }
              }).catch(() => [])
            : Promise.resolve([]),
          prisma.trip_drivers?.findMany
            ? prisma.trip_drivers.findMany({
                where: { trip_id: trip.id, released_time: null },
                include: { driver_profiles: { select: { user_account_id: true } } }
              }).catch(() => [])
            : Promise.resolve([])
        ]);

        const a7 = computeContinuousDrivingA7(events, nowTime);
        if (a7.exceededLimit) {
          const msgTag = `[MSG44][TRIP:${trip.id}]`;
          const recipientIds = [
            trip.created_by,
            ...(drivers || []).map((d) => d.driver_profiles?.user_account_id)
          ].filter(Boolean);
          for (const uid of recipientIds) {
            const exists = prisma.notifications?.findFirst
              ? await prisma.notifications.findFirst({
                  where: { user_account_id: BigInt(uid), message: { contains: msgTag } },
                  select: { id: true }
                }).catch(() => null)
              : null;
            if (!exists && prisma.notifications?.create) {
              await prisma.notifications.create({
                data: {
                  user_account_id: BigInt(uid),
                  target_type: 'TRIP',
                  target_id: trip.id,
                  message: `${msgTag} Cảnh báo tài xế đã lái liên tục ${a7.continuousMinutes} phút (>= 4 giờ) trên chuyến ${trip.trip_code || trip.id}, cần nghỉ tối thiểu 15 phút.`
                }
              }).catch(() => {});
            }
          }
        }
      }

      // 2. Cảnh báo hết ca / sắp hết ca <= 30p (MSG53)
      const shiftsNearOrOver = await prisma.driver_shifts.findMany({
        where: {
          date: todayDate,
          status: 'Approved',
          end_time: { lte: soonThreshold }
        },
        include: { driver_profiles: { select: { user_account_id: true } } }
      }).catch(() => []);

      for (const sh of shiftsNearOrOver || []) {
        const uid = sh.driver_profiles?.user_account_id;
        if (!uid) continue;
        const msgTag = `[MSG53][SHIFT:${sh.id}]`;
        const exists = prisma.notifications?.findFirst
          ? await prisma.notifications.findFirst({
              where: { user_account_id: uid, message: { contains: msgTag } },
              select: { id: true }
            }).catch(() => null)
          : null;
        if (!exists && prisma.notifications?.create) {
          await prisma.notifications.create({
            data: {
              user_account_id: uid,
              target_type: 'SHIFT',
              target_id: sh.id,
              message: `${msgTag} Ca làm việc sắp kết thúc hoặc đã quá giờ quy định trong khi có chuyến đang chạy.`
            }
          }).catch(() => {});
        }
      }
    }

    // 3. Công thức A8: Tính actual_distance từ GPS track points cho các chuyến Completed chưa có quãng đường
    const completedMissingDist = await prisma.trips.findMany({
      where: {
        status: { in: ['Completed', 'COMPLETED'] },
        OR: [{ actual_distance: null }, { actual_distance: 0 }]
      },
      select: { id: true },
      take: 25
    }).catch(() => []);

    for (const ct of completedMissingDist || []) {
      const [points, stops] = await Promise.all([
        prisma.trip_track_points?.findMany
          ? prisma.trip_track_points.findMany({
              where: { trip_id: ct.id },
              select: { latitude: true, longitude: true, recorded_time: true },
              orderBy: { recorded_time: 'asc' }
            }).catch(() => [])
          : Promise.resolve([]),
        prisma.trip_stops?.findMany
          ? prisma.trip_stops.findMany({
              where: { trip_id: ct.id },
              select: { sequence: true, stop_type: true, actual_arrival: true }
            }).catch(() => [])
          : Promise.resolve([])
      ]);
      const a8 = computeTripDistancesA8(points, stops);
      if (a8.actualDistanceKm > 0) {
        await prisma.trips.update({
          where: { id: ct.id },
          data: { actual_distance: a8.actualDistanceKm, updated_at: nowTime }
        }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[JOB-02] Lỗi kiểm tra ca lái:', err.message);
  }
};

// Khởi động các Background Jobs
const runJob07_AutoAssignNextWeekShifts = async () => {
  try {
    const remRes = await fleetService.sendShiftDeadlineReminders();
    if (remRes?.sentCount > 0) {
      console.log(
        `[JOB-07] Đã gửi thông báo nhắc đăng ký ca 21h (${remRes.nextMonday} - ${remRes.nextSunday}) cho ${remRes.sentCount} tài xế.`
      );
    }
    const res = await fleetService.autoAssignNextWeekShifts({ force: false });
    if (res?.executed && res.assignedDriversCount > 0) {
      console.log(
        `[JOB-07] Tự động xếp lịch tuần tới (${res.nextMonday} - ${res.nextSunday}) cho ${res.assignedDriversCount} tài xế (Sáng: ${res.assignedMorning}, Đêm: ${res.assignedNight}).`
      );
    }
  } catch (err) {
    console.error("[JOB-07] Auto-assign next week shifts error:", err.message);
  }
};

// JOB-08: Tự động đóng Claim đã thanh toán quá N ngày chưa có phản hồi khách hàng (BF-04)
const runJob08_AutoClosePaidClaims = async (options = {}) => {
  try {
    const autoCloseDays = options.autoCloseDays ?? await readNumericSetting('job_claim_autoclose_days', 7);
    const res = await claimService.autoCloseOverduePaidClaims({ ...options, autoCloseDays });
    if (res?.closedCount > 0) {
      console.log(`[JOB-08] Đã tự động đóng ${res.closedCount} hồ sơ bồi thường quá hạn 7 ngày (AUTO_7_DAYS).`);
    }
    return res;
  } catch (err) {
    console.warn('[JOB-08] Lỗi tự động đóng hồ sơ bồi thường 7 ngày:', err.message);
    return { closedCount: 0, closedClaimIds: [], error: true };
  }
};

// JOB-01: Dọn dẹp chứng từ, bằng chứng (>2 năm) & GPS quá hạn kèm Cloudinary, bảo lưu khiếu nại mở (BF-04)
const runJob01_RetentionWithClaimHold = async ({ dryRun = false } = {}) => {
  try {
    const [docRetentionDays, gpsRetentionDays, evidenceRetentionDays, protectedRefs] = await Promise.all([
      readNumericSetting('document_retention_days', 60),
      readNumericSetting('gps_track_retention_days', 90),
      readNumericSetting('evidence_retention_days', 730),
      claimService.getProtectedClaimOrderAndTripIds()
    ]);

    const nowMs = Date.now();
    const docCutoff = new Date(nowMs - docRetentionDays * 86400000);
    const gpsCutoff = new Date(nowMs - gpsRetentionDays * 86400000);
    const evidenceCutoff = new Date(nowMs - evidenceRetentionDays * 86400000);

    const protectedOrderIds = protectedRefs?.protectedOrderIds || [];
    const protectedTripIds = protectedRefs?.protectedTripIds || [];

    const gpsWhere = {
      recorded_time: { lt: gpsCutoff },
      ...(protectedTripIds.length > 0 ? { trip_id: { notIn: protectedTripIds.map((id) => BigInt(id)) } } : {})
    };

    const docWhere = {
      file_link: { not: null },
      uploaded_time: { lt: docCutoff },
      ...(protectedOrderIds.length > 0 ? { order_id: { notIn: protectedOrderIds.map((id) => BigInt(id)) } } : {})
    };

    const evidenceWhere = {
      captured_time: { lt: evidenceCutoff },
      ...(protectedOrderIds.length > 0 ? { order_id: { notIn: protectedOrderIds.map((id) => BigInt(id)) } } : {})
    };

    let cleanedGpsPoints = 0;
    let cleanedDocuments = 0;
    let cleanedEvidences = 0;

    if (dryRun) {
      const [gpsCount, docCount, evCount] = await Promise.all([
        prisma.trip_track_points.count({ where: gpsWhere }),
        prisma.customer_documents.count({ where: docWhere }),
        prisma.delivery_evidences?.count ? prisma.delivery_evidences.count({ where: evidenceWhere }) : Promise.resolve(0)
      ]);
      cleanedGpsPoints = gpsCount;
      cleanedDocuments = docCount;
      cleanedEvidences = evCount;
    } else {
      const [expiredDocs, expiredEvidences] = await Promise.all([
        prisma.customer_documents.findMany({ where: docWhere, select: { file_link: true } }).catch(() => []),
        prisma.delivery_evidences?.findMany
          ? prisma.delivery_evidences.findMany({ where: evidenceWhere, select: { file_link: true } }).catch(() => [])
          : Promise.resolve([])
      ]);

      if (cloudinaryService.isConfigured()) {
        const urls = [
          ...(expiredDocs || []).map((d) => d.file_link),
          ...(expiredEvidences || []).map((e) => e.file_link)
        ];
        for (const url of urls) {
          const publicId = extractCloudinaryPublicId(url);
          if (publicId) {
            await cloudinaryService.deleteFile(publicId).catch(() => {});
          }
        }
      }

      const [gpsDel, docUpd, evDel] = await Promise.all([
        prisma.trip_track_points.deleteMany({ where: gpsWhere }),
        prisma.customer_documents.updateMany({
          where: docWhere,
          data: { file_link: null }
        }),
        prisma.delivery_evidences?.deleteMany
          ? prisma.delivery_evidences.deleteMany({ where: evidenceWhere })
          : Promise.resolve({ count: 0 })
      ]);
      cleanedGpsPoints = gpsDel?.count || 0;
      cleanedDocuments = docUpd?.count || 0;
      cleanedEvidences = evDel?.count || 0;
    }

    return {
      protectedOrderCount: protectedOrderIds.length,
      protectedTripCount: protectedTripIds.length,
      cleanedGpsPoints,
      cleanedDocuments,
      cleanedEvidences,
      docRetentionDays,
      gpsRetentionDays,
      evidenceRetentionDays,
      dryRun
    };
  } catch (err) {
    console.warn('[JOB-01] Lỗi thực thi Retention Policy:', err.message);
    return {
      protectedOrderCount: 0,
      protectedTripCount: 0,
      cleanedGpsPoints: 0,
      cleanedDocuments: 0,
      cleanedEvidences: 0,
      error: true
    };
  }
};

// JOB-04: Dọn dẹp định kỳ hằng ngày (token khôi phục mật khẩu hết hạn & thông báo cũ > 90 ngày)
const runJob04_SystemHousekeeping = async () => {
  try {
    const now = new Date();
    const notifCutoff = new Date(now.getTime() - 90 * 86400000);
    const [delTokens, delNotifications] = await Promise.all([
      prisma.password_reset_tokens?.deleteMany
        ? prisma.password_reset_tokens.deleteMany({ where: { expires_at: { lt: now } } })
        : Promise.resolve({ count: 0 }),
      prisma.notifications?.deleteMany
        ? prisma.notifications.deleteMany({ where: { created_time: { lt: notifCutoff } } })
        : Promise.resolve({ count: 0 })
    ]);
    return {
      cleanedResetTokens: delTokens?.count || 0,
      cleanedNotifications: delNotifications?.count || 0
    };
  } catch (err) {
    console.warn('[JOB-04] Lỗi dọn dẹp hệ thống:', err.message);
    return { cleanedResetTokens: 0, cleanedNotifications: 0, error: true };
  }
};

const runJob05_DocumentOverdueCheck = runJob03_FlagOverdueOrders;
const runJob06_GpsBufferFlush = () => queueAdapter.flushGpsBuffer();

const initManagerJobs = () => {
  console.log('Khởi tạo Background Jobs Phân hệ Quản lý (JOB-01, JOB-02, JOB-03, JOB-06, JOB-07, JOB-08) qua Distributed Queue Adapter...');

  // Đăng ký các background queue workers
  queueAdapter.process('job:retention-cleanup', async () => {
    await queueAdapter.runWithAdvisoryLock(LOCK_KEYS.JOB_01, 'JOB-01', () => runJob01_RetentionWithClaimHold());
  });

  queueAdapter.process('job:lock-expired-trucks', async () => {
    await queueAdapter.runWithAdvisoryLock(LOCK_KEYS.JOB_06, 'JOB-06', runJob06_AutoLockExpiredTrucks);
  });

  queueAdapter.process('job:flag-overdue-orders', async () => {
    await queueAdapter.runWithAdvisoryLock(LOCK_KEYS.JOB_03, 'JOB-03', runJob03_FlagOverdueOrders);
  });

  queueAdapter.process('job:check-driver-shift', async () => {
    await queueAdapter.runWithAdvisoryLock(LOCK_KEYS.JOB_02, 'JOB-02', runJob02_CheckDriverShiftOvertime);
  });

  queueAdapter.process('job:system-housekeeping', async () => {
    await queueAdapter.runWithAdvisoryLock(LOCK_KEYS.JOB_04, 'JOB-04', runJob04_SystemHousekeeping);
  });

  if (process.env.ENABLE_LEGACY_JOB07 === 'true') {
    queueAdapter.process('job:auto-assign-shifts', async () => {
      await queueAdapter.runWithAdvisoryLock(LOCK_KEYS.JOB_07, 'JOB-07', runJob07_AutoAssignNextWeekShifts);
    });
  }

  queueAdapter.process('job:auto-close-paid-claims', async () => {
    await queueAdapter.runWithAdvisoryLock(LOCK_KEYS.JOB_08, 'JOB-08', () => runJob08_AutoClosePaidClaims());
  });

  // Chạy JOB-03, JOB-02, JOB-08 khi khởi động; riêng JOB-04 (03:00) & JOB-06 (06:00) chạy theo lịch GMT+7
  queueAdapter.enqueue('job:flag-overdue-orders');
  queueAdapter.enqueue('job:check-driver-shift');
  if (process.env.ENABLE_LEGACY_JOB07 === 'true') {
    queueAdapter.enqueue('job:auto-assign-shifts');
  }
  queueAdapter.enqueue('job:auto-close-paid-claims');

  // Định kỳ (đọc chu kỳ từ system_settings, fallback về giá trị mặc định):
  const scheduleConfigurableIntervals = async () => {
    const [slaSec, driverCheckSec] = await Promise.all([
      readNumericSetting('job_sla_interval_seconds', 60),
      readNumericSetting('job_driver_check_interval_seconds', 30)
    ]);
    const slaMs = Math.max(10, slaSec) * 1000;
    const driverCheckMs = Math.max(10, driverCheckSec) * 1000;

    // JOB-01: Mỗi 24 giờ
    setInterval(() => {
      queueAdapter.enqueue('job:retention-cleanup');
    }, 24 * 60 * 60 * 1000);

    // JOB-08: Quét các Claim đã chi trả quá hạn chưa có phản hồi
    setInterval(() => {
      queueAdapter.enqueue('job:auto-close-paid-claims');
    }, slaMs);

    // JOB-03: Quét đơn hàng chờ quá lâu
    setInterval(() => {
      queueAdapter.enqueue('job:flag-overdue-orders');
    }, slaMs);

    // JOB-02: Kiểm tra thời gian lái xe liên tục & ca làm việc
    setInterval(() => {
      queueAdapter.enqueue('job:check-driver-shift');
    }, driverCheckMs);

    // JOB-07 (Legacy): Chỉ chạy khi ENABLE_LEGACY_JOB07 === 'true'
    if (process.env.ENABLE_LEGACY_JOB07 === 'true') {
      setInterval(() => {
        queueAdapter.enqueue('job:auto-assign-shifts');
      }, driverCheckMs);
    }
  };
  scheduleConfigurableIntervals().catch((err) => {
    console.warn('[ManagerJobs] scheduleConfigurableIntervals warning:', err.message);
  });

  const scheduleDailyGmt7Job = (hour, minute, jobName) => {
    const nowGmt7 = new Date(Date.now() + 7 * 3600 * 1000);
    const nextRun = new Date(Date.UTC(
      nowGmt7.getUTCFullYear(),
      nowGmt7.getUTCMonth(),
      nowGmt7.getUTCDate(),
      hour, minute, 0, 0
    ));
    if (nextRun <= nowGmt7) {
      nextRun.setUTCDate(nextRun.getUTCDate() + 1);
    }
    const delayMs = Math.max(1000, nextRun.getTime() - nowGmt7.getTime());
    setTimeout(() => {
      queueAdapter.enqueue(jobName);
      scheduleDailyGmt7Job(hour, minute, jobName);
    }, delayMs);
  };
  scheduleDailyGmt7Job(3, 0, 'job:system-housekeeping');
  scheduleDailyGmt7Job(6, 0, 'job:lock-expired-trucks');
};

module.exports = {
  initManagerJobs,
  runJob01_RetentionWithClaimHold,
  runJob06_AutoLockExpiredTrucks,
  runJob03_FlagOverdueOrders,
  runJob02_CheckDriverShiftOvertime,
  runJob04_SystemHousekeeping,
  runJob05_DocumentOverdueCheck,
  runJob06_GpsBufferFlush,
  runJob07_AutoAssignNextWeekShifts,
  runJob08_AutoClosePaidClaims,
};
