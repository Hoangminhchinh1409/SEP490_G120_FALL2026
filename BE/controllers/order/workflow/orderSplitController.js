const prisma = require("../../../config/prisma");
const { serializePrisma } = require("../../../utils/prismaHelper");
const {
  parseOrderMeta,
  saveOrderMeta,
  generateTrackingToken,
} = require("../../../services/orderHelperService");
const {
  buildOrderWhere,
  serializeOrderRow,
} = require("./orderLifecycleController");

// 9. TÁCH ĐƠN HÀNG THÀNH NHIỀU ĐƠN NHỎ ĐỂ ĐI NHIỀU XE (PHÙ HỢP CUNG ĐƯỜNG HẸP / XE NHỎ)
const splitOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const { splits, reason } = req.body;

    if (!Array.isArray(splits) || splits.length < 2) {
      return res.status(400).json({
        message: "Vui lòng cung cấp ít nhất 2 phân bổ xe con để tách đơn!",
      });
    }

    // 1. Tìm đơn hàng gốc
    const cleanId = (id || "").toString().trim();
    const parentRow = await prisma.orders.findFirst({
      where: buildOrderWhere(cleanId),
      include: {
        order_cargos: true,
        order_notes: true,
        customers: true,
      },
    });

    if (!parentRow) {
      return res
        .status(404)
        .json({ message: "Không tìm thấy đơn hàng cần tách" });
    }

    const parentOrder = {
      ...serializeOrderRow(parentRow),
      customer: serializePrisma(parentRow.customers) || null,
    };

    if (
      [
        "CANCELLED",
        "CLOSED",
        "DELIVERED",
        "DELIVERED_EXCEPTION",
        "IN_TRANSIT",
        "PICKED_UP",
        "ACCEPTED",
        "ASSIGNED",
        "CUSTOMS_HOLD",
        "HANDED_OVER_VENDOR",
        "HANDED_OVER_TO_VENDOR",
      ].includes(String(parentOrder.status || "").toUpperCase())
    ) {
      return res.status(400).json({
        message: `Không thể tách đơn hàng đang ở trạng thái "${parentOrder.status}". Chỉ được tách khi đơn chưa lăn bánh hoặc chưa gán chuyến!`,
      });
    }

    const activeTripStop = await prisma.trip_stops.findFirst({
      where: {
        order_id: parentRow.id,
        trips: {
          status: { notIn: ["Cancelled", "CANCELLED"] },
        },
      },
      select: { id: true, trips: { select: { trip_code: true } } },
    });
    if (activeTripStop) {
      return res.status(400).json({
        message: `Không thể tách đơn hàng đang nằm trong chuyến xe (${activeTripStop.trips?.trip_code || "đã điều xe"}). Chỉ được tách khi đơn chưa gán chuyến!`,
      });
    }

    const parentMeta = parseOrderMeta(parentOrder);
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const dispatcherId = Number(
      req.user?.id || parentOrder.responsible_dispatcher_id || 3,
    );

    const baseCargo = Array.isArray(parentOrder.order_cargos)
      ? parentOrder.order_cargos[0] || {}
      : parentOrder.order_cargos || {};

    const parentStatusUpper = String(parentRow.status || "")
      .trim()
      .toUpperCase();
    const isParentDraft =
      parentStatusUpper === "DRAFT" ||
      ((parentStatusUpper === "WAITING_FOR_DOCUMENTS" ||
        parentStatusUpper === "PENDING_DOCUMENTS") &&
        Number(parentRow.agreed_price || 0) <= 0);
    const isParentReady = parentStatusUpper === "READY_FOR_PLANNING";

    const childStatus = isParentDraft
      ? "DRAFT"
      : isParentReady
        ? "READY_FOR_PLANNING"
        : "CONFIRMED";
    const childDocumentStatus =
      parentRow.document_status ||
      (isParentReady ? "Approved" : "Pending Documents");
    const childReadyForPlanningAt = isParentReady
      ? parentRow.ready_for_planning_at || nowDate
      : null;
    const childWorkflowStage = isParentDraft
      ? parentMeta.web_workflow?.stage || "CREATED"
      : parentMeta.web_workflow?.stage ||
        (isParentReady ? "CONTRACT_SIGNED" : "CUSTOMER_CONFIRMED");

    const ALLOWED_SPLIT_VEHICLES = new Set([
      "TRUCK_1.25T",
      "TRUCK_1.5T",
      "TRUCK_2.5T",
      "TRUCK_3.5T",
      "TRUCK_5T",
      "TRUCK_8T",
      "CONT_20",
      "CONT_40",
      "CONTAINER_20",
      "CONTAINER_40",
      "VAN",
    ]);
    const MAX_ORDER_WEIGHT_KG = 4000;

    const parseStrictPositiveNumber = (val, fieldLabel) => {
      if (typeof val === "boolean" || (typeof val === "object" && val !== null)) {
        return { error: `${fieldLabel} không hợp lệ` };
      }
      const str = String(val).trim();
      if (!/^\d+(\.\d+)?$/.test(str)) {
        return { error: `${fieldLabel} phải là số dương hợp lệ` };
      }
      const num = Number(str);
      if (!Number.isFinite(num) || num <= 0) {
        return { error: `${fieldLabel} phải lớn hơn 0` };
      }
      return { value: num };
    };

    const parseStrictNonNegativeInt = (val, fieldLabel) => {
      if (typeof val === "boolean" || (typeof val === "object" && val !== null)) {
        return { error: `${fieldLabel} không hợp lệ` };
      }
      const str = String(val).trim();
      if (!/^\d+$/.test(str)) {
        return { error: `${fieldLabel} phải là số nguyên không âm hợp lệ` };
      }
      const num = Number(str);
      if (!Number.isSafeInteger(num) || num < 0) {
        return { error: `${fieldLabel} không hợp lệ` };
      }
      return { value: num };
    };

    const parentWeight = Number(
      baseCargo.actual_weight_kg || parentOrder.weight || 0,
    );
    const parentPrice = Number(parentRow.agreed_price || parentOrder.agreed_price || 0);
    const parentPackages = Number(
      baseCargo.quantity || parentOrder.package_count || 1,
    );

    const validatedSlices = [];
    let hasExplicitWeight = false;
    let hasExplicitPrice = false;
    let totalSplitWeight = 0;
    let totalSplitPrice = 0;

    for (let index = 0; index < splits.length; index++) {
      const slice = splits[index];
      if (!slice || typeof slice !== "object" || Array.isArray(slice)) {
        return res.status(400).json({
          message: `Thông tin phân bổ xe thứ ${index + 1} không hợp lệ.`,
        });
      }

      let childWeight;
      if (slice.weight_kg !== undefined && slice.weight_kg !== null && String(slice.weight_kg).trim() !== "") {
        hasExplicitWeight = true;
        const parsedW = parseStrictPositiveNumber(slice.weight_kg, `Khối lượng đơn con #${index + 1}`);
        if (parsedW.error) {
          return res.status(400).json({ message: parsedW.error });
        }
        childWeight = parsedW.value;
      } else {
        const fallbackBase = parentWeight > 0 ? parentWeight : 2500;
        childWeight =
          index === splits.length - 1
            ? Math.round((fallbackBase - totalSplitWeight) * 100) / 100
            : Math.round((fallbackBase / splits.length) * 100) / 100;
      }

      if (childWeight > MAX_ORDER_WEIGHT_KG) {
        return res.status(400).json({
          message: `Khối lượng đơn con #${index + 1} (${childWeight} kg) vượt quá giới hạn tối đa ${MAX_ORDER_WEIGHT_KG.toLocaleString("vi-VN")} kg/đơn.`,
        });
      }
      totalSplitWeight += childWeight;

      let childChargeable = childWeight;
      if (
        slice.chargeable_weight_kg !== undefined &&
        slice.chargeable_weight_kg !== null &&
        String(slice.chargeable_weight_kg).trim() !== ""
      ) {
        const parsedCw = parseStrictPositiveNumber(
          slice.chargeable_weight_kg,
          `Trọng lượng tính cước đơn con #${index + 1}`,
        );
        if (parsedCw.error) {
          return res.status(400).json({ message: parsedCw.error });
        }
        childChargeable = parsedCw.value;
      }

      let childPackages;
      if (
        slice.package_count !== undefined &&
        slice.package_count !== null &&
        String(slice.package_count).trim() !== ""
      ) {
        const parsedPkg = parseStrictNonNegativeInt(
          slice.package_count,
          `Số kiện đơn con #${index + 1}`,
        );
        if (parsedPkg.error || parsedPkg.value <= 0) {
          return res.status(400).json({
            message: parsedPkg.error || `Số kiện đơn con #${index + 1} phải lớn hơn 0`,
          });
        }
        childPackages = parsedPkg.value;
      } else {
        childPackages = Math.max(1, Math.round(parentPackages / splits.length));
      }

      const rawVehicle = slice.vehicle_type !== undefined && slice.vehicle_type !== null && String(slice.vehicle_type).trim() !== ""
        ? String(slice.vehicle_type).trim().toUpperCase()
        : "TRUCK_2.5T";
      if (!ALLOWED_SPLIT_VEHICLES.has(rawVehicle)) {
        return res.status(400).json({
          message: `Loại xe "${slice.vehicle_type}" ở đơn con #${index + 1} không tồn tại trong hệ thống.`,
        });
      }

      let childPrice;
      if (
        slice.agreed_price !== undefined &&
        slice.agreed_price !== null &&
        String(slice.agreed_price).trim() !== ""
      ) {
        hasExplicitPrice = true;
        const parsedP = parseStrictNonNegativeInt(
          slice.agreed_price,
          `Giá cước đơn con #${index + 1}`,
        );
        if (parsedP.error) {
          return res.status(400).json({ message: parsedP.error });
        }
        childPrice = parsedP.value;
      } else {
        childPrice =
          index === splits.length - 1
            ? Math.max(0, Math.round(parentPrice - totalSplitPrice))
            : Math.round(parentPrice / splits.length);
      }
      totalSplitPrice += childPrice;

      validatedSlices.push({
        childWeight,
        childChargeable,
        childPackages,
        childVehicle: rawVehicle,
        childPrice,
      });
    }

    if (parentWeight > 0 && hasExplicitWeight && Math.abs(totalSplitWeight - parentWeight) > 0.01) {
      return res.status(400).json({
        message: `Tổng khối lượng các đơn con (${totalSplitWeight} kg) phải bằng khối lượng đơn gốc (${parentWeight} kg).`,
      });
    }

    if (parentPrice > 0 && hasExplicitPrice && Math.abs(totalSplitPrice - parentPrice) > 1) {
      return res.status(400).json({
        message: `Tổng giá cước các đơn con (${totalSplitPrice.toLocaleString("vi-VN")} đ) phải bằng giá cước đã chốt của đơn gốc (${parentPrice.toLocaleString("vi-VN")} đ).`,
      });
    }

    const createdChildOrders = [];

    // 2. Tạo từng đơn con tương ứng với mỗi xe nhỏ
    for (let index = 0; index < validatedSlices.length; index++) {
      const {
        childWeight,
        childChargeable,
        childPackages,
        childVehicle,
        childPrice,
      } = validatedSlices[index];
      const childSuffix = index + 1;
      const childOrderCode = `${parentOrder.order_code}-${childSuffix}`;
      const childTrackingToken = generateTrackingToken();

      // Meta con kế thừa từ đơn cha
      const childMeta = {
        ...parentMeta,
        parent_order_id: parentOrder.id,
        parent_order_code: parentOrder.order_code,
        split_index: childSuffix,
        split_total: splits.length,
        split_reason:
          reason ||
          "Khách hàng yêu cầu tách sang nhiều xe nhỏ theo cung đường kho hẹp",
        split_created_at: nowIso,
        weight: childWeight,
        chargeable: childChargeable,
        package_count: childPackages,
        agreed_vehicle_type: childVehicle,
        proposed_vehicle_type: childVehicle,
        vehicle_type_required: childVehicle,
        agreed_price: childPrice,
        web_workflow: {
          ...(parentMeta.web_workflow || {}),
          stage: childWorkflowStage,
          agreed_vehicle_type: childVehicle,
          proposed_vehicle_type: childVehicle,
          split_parent: parentOrder.order_code,
          split_info: `Xe ${childSuffix}/${splits.length} (${childVehicle})`,
        },
      };

      const childOrderPayload = {
        order_code: childOrderCode,
        order_type: parentRow.order_type || "Import",
        customer_id: parentRow.customer_id,
        tracking_token: childTrackingToken,
        pickup_location_id: parentRow.pickup_location_id,
        delivery_location_id: parentRow.delivery_location_id,
        receiver_name: parentRow.receiver_name,
        receiver_phone: parentRow.receiver_phone,
        agreed_price: childPrice,
        status: childStatus,
        source: parentRow.source || "Direct",
        responsible_dispatcher_id: dispatcherId,
        created_by: dispatcherId,
        requested_pickup_date: parentRow.requested_pickup_date || null,
        truck_type_requested: childVehicle,
        loading_request: parentRow.loading_request || "NO",
        warehouse_type: parentRow.warehouse_type || "ALS warehouse",
        customer_agrees_to_grouping: false,
        document_status: childDocumentStatus,
        is_closed: false,
        waiting_too_long: false,
        late_risk: false,
        ready_for_planning_at: childReadyForPlanningAt,
        updated_at: nowDate,
      };

      let newChildRow;
      try {
        newChildRow = await prisma.orders.create({ data: childOrderPayload });
      } catch (insertChildErr) {
        console.error("splitOrder insert child error:", insertChildErr);
        continue;
      }

      const newChild = serializeOrderRow(newChildRow);
      await saveOrderMeta(newChild.id, childMeta);

      // Thêm cargo cho đơn con
      await prisma.order_cargos.create({
        data: {
          order_id: newChildRow.id,
          cargo_type: baseCargo.cargo_type || "General",
          cargo_name: `${baseCargo.cargo_name || "Hàng hóa"} (Lô ${childSuffix}/${splits.length})`,
          quantity: childPackages,
          unit: baseCargo.unit || "Kiện",
          actual_weight_kg: childWeight,
          length_cm: baseCargo.length_cm || 0,
          width_cm: baseCargo.width_cm || 0,
          height_cm: baseCargo.height_cm || 0,
          stackable: true,
          chargeable_weight_kg: childChargeable,
          declared_value: baseCargo.declared_value
            ? Math.round(baseCargo.declared_value / splits.length)
            : 0,
          special_request_note: `Tách từ đơn gốc ${parentOrder.order_code} - Xe ${childSuffix}/${splits.length}`,
        },
      });

      // Thêm ghi chú
      await prisma.order_notes.create({
        data: {
          order_id: newChildRow.id,
          content: `Đơn con tách từ ${parentOrder.order_code} cho xe ${childVehicle}. Lý do: ${reason || "Yêu cầu xe nhỏ"}`,
          created_by: dispatcherId,
        },
      });

      createdChildOrders.push({
        ...newChild,
        order_id: newChild.order_code,
        cargo_name: `${baseCargo.cargo_name || "Hàng hóa"} (Xe ${childSuffix})`,
        weight: childWeight,
        vehicle_type_required: childVehicle,
        agreed_price: childPrice,
      });
    }

    // 3. Đánh dấu đơn gốc thành CANCELLED (hoặc ghi nhận đã tách sang các đơn con)
    const childCodesStr = createdChildOrders
      .map((c) => c.order_code)
      .join(", ");
    await prisma.orders.update({
      where: { id: parentRow.id },
      data: {
        status: "CANCELLED",
        cancellation_reason: `Đã tách thành ${createdChildOrders.length} đơn con cho nhiều xe nhỏ: ${childCodesStr}. Lý do: ${reason || "Cung đường hẹp/yêu cầu xe nhỏ"}`,
        updated_at: nowDate,
      },
    });

    await saveOrderMeta(
      parentOrder.id,
      {
        ...parentMeta,
        split_into_orders: createdChildOrders.map((c) => ({
          id: c.id,
          order_code: c.order_code,
          tracking_token: c.tracking_token,
          vehicle_type: c.vehicle_type_required,
          weight: c.weight,
          agreed_price: c.agreed_price,
        })),
        cancelled_at: nowIso,
        cancel_reason: `Đã tách thành ${createdChildOrders.length} đơn xe nhỏ: ${childCodesStr}`,
      },
      dispatcherId,
    );

    await prisma.order_notes.create({
      data: {
        order_id: parentRow.id,
        content: `[TÁCH ĐƠN THÀNH CÔNG] Đơn này đã được chia thành ${createdChildOrders.length} đơn con: ${childCodesStr} để xếp vào các xe tải nhỏ hơn.`,
        created_by: dispatcherId,
      },
    });

    return res.status(201).json({
      message: `Đã tách đơn hàng ${parentOrder.order_code} thành ${createdChildOrders.length} đơn con (${childCodesStr}) thành công! Mỗi đơn sẵn sàng xếp lên 1 xe riêng biệt.`,
      parent_order_code: parentOrder.order_code,
      child_orders: createdChildOrders,
    });
  } catch (err) {
    console.error("splitOrder Exception:", err);
    return res
      .status(500)
      .json({ message: "Internal Server Error", error: err.message });
  }
};

module.exports = {
  splitOrder,
};
