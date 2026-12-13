const prisma = require("../../config/prisma");
const { serializePrisma } = require("../../utils/prismaHelper");
const {
  generateNexOrderCode,
  ensureNexOrderCode,
  generateTrackingToken,
  saveOrderMeta,
  recordOrderStatusHistory,
} = require("../../services/orderHelperService");
const {
  resolveAlsLocationIdIfValid,
} = require("../../services/orderHelperService");
const {
  toDateObj,
  getNextDispatcherForWebOrder,
  resolveOrderPickupAndDeliveryLocations,
  validateConsultationOrderInput,
  CONSULTATION_CUSTOMS_FEE_VND,
  estimateRoadRoute,
  buildConsultationCargoRows,
  validateDirectOrderInput,
  buildDirectOrderCargoRows,
} = require("./orderCreationHelper");
const { sendConsultationReceivedEmail } = require("../../services/emailService");

// 2. KHÁCH HÀNG GỬI YÊU CẦU TƯ VẤN TỪ HOMEPAGE
const createConsultationOrder = async (req, res) => {
  try {
    const {
      required_pickup_date,
      loading_unloading_required,
      declared_value_usd,
      authorized_bank,
      flight_arrival_date,
      flight_arrival_time,
      flight_datetime,
      export_pickup_suggestion,
    } = req.body || {};

    // 1. Kiểm tra chặt chẽ dữ liệu đầu vào trước khi ghi DB (BUG-OF-01, BUG-OF-02, BUG-OF-04, BUG-OF-05, BUG-OF-06)
    const validated = validateConsultationOrderInput(req.body || {});
    if (validated.error) {
      return res.status(400).json({
        message: validated.error,
        ...(validated.code ? { code: validated.code } : {}),
      });
    }

    const {
      cleanCustomerName,
      cleanCustomerPhone,
      cleanCustomerEmail,
      cleanTaxCode,
      cleanAccountingEmail,
      hasPickupLocId,
      hasDeliveryLocId,
      cleanPickupAddress,
      cleanDeliveryAddress,
      cleanReceiverName,
      cleanReceiverPhone,
      normalizedDirection,
      items: validatedItems,
      totalActualWeight,
      totalChargeableWeight,
      totalPackages,
      cleanDeclaredValue,
      cleanNotes: notes,
      cleanVehicleType: vehicle_type_required,
      cleanSplitDetails,
      cleanPickupCoords,
      cleanDeliveryCoords,
      pickupNeedsGeocode,
      deliveryNeedsGeocode,
    } = validated;
    const requestSplitTrucks = Boolean(cleanSplitDetails);

    if (hasPickupLocId && !cleanPickupAddress) {
      const validPickupId = await resolveAlsLocationIdIfValid(req.body.pickup_location_id);
      if (!validPickupId) {
        return res.status(400).json({ message: "Điểm lấy hàng không hợp lệ" });
      }
    }
    if (hasDeliveryLocId && !cleanDeliveryAddress) {
      const validDeliveryId = await resolveAlsLocationIdIfValid(req.body.delivery_location_id);
      if (!validDeliveryId) {
        return res.status(400).json({ message: "Điểm giao hàng không hợp lệ" });
      }
    }

    const finalPickupAddress =
      cleanPickupAddress ||
      "Cảng Hàng không Quốc tế Nội Bài, Sóc Sơn, Hà Nội";
    const finalDeliveryAddress =
      cleanDeliveryAddress || "Cảng Hàng không Quốc tế Nội Bài, Sóc Sơn, Hà Nội";

    // Phí hải quan do hệ thống quyết định; bỏ qua customs_fee client gửi lên để tránh sửa giá
    const isCustomsRequired =
      req.body.customs_service_required === true ||
      req.body.customs_service_required === "true";
    const customsFeeAmount = isCustomsRequired ? CONSULTATION_CUSTOMS_FEE_VND : 0;

    const randomCode = ensureNexOrderCode(generateNexOrderCode());
    const token = generateTrackingToken();

    const metadata = {
      shipping_direction: normalizedDirection,
      pickup_address: cleanPickupAddress || finalPickupAddress,
      delivery_address: cleanDeliveryAddress || finalDeliveryAddress,
      // Tọa độ & khoảng cách được tính lại trong transaction (không dùng số client gửi lên)
      pickup_coords: cleanPickupCoords,
      delivery_coords: cleanDeliveryCoords,
      estimated_distance_km: 0,
      estimated_duration_mins: 0,
      address_geocode_pending: {
        pickup: pickupNeedsGeocode,
        delivery: deliveryNeedsGeocode,
      },
      vehicle_type_required: vehicle_type_required || "TRUCK_2.5T",
      customer_requested_vehicle: vehicle_type_required || "TRUCK_2.5T",
      flight_arrival_date: flight_arrival_date || null,
      flight_arrival_time: flight_arrival_time || null,
      flight_datetime: flight_datetime || null,
      export_pickup_suggestion: export_pickup_suggestion || null,
      required_pickup_date: required_pickup_date || flight_arrival_date || null,
      operating_time_slot: req.body.operating_time_slot || "FULL_DAY",
      customer_email: cleanCustomerEmail,
      customer_tax_code: cleanTaxCode,
      accounting_email: cleanAccountingEmail || cleanCustomerEmail,
      authorized_bank: authorized_bank || "Vietcombank",
      customs_service_required: isCustomsRequired,
      customs_fee: customsFeeAmount,
      package_count: totalPackages,
      weight: totalActualWeight,
      chargeable: totalChargeableWeight,
      items: validatedItems,
      user_note: notes || null,
      request_split_trucks: requestSplitTrucks,
      split_details: cleanSplitDetails,
      web_workflow: {
        stage: "CREATED",
        request_split_trucks: requestSplitTrucks,
        split_details: cleanSplitDetails,
      },
    };

    // 3. Thực thi toàn bộ tạo khách hàng, phân công A6 dưới lock, địa điểm, đơn hàng, các dòng hàng hóa & metadata trong Transaction (BUG-OF-08)
    const createdOrderRaw = await prisma.$transaction(async (tx) => {
      const assignedDispatcherId = await getNextDispatcherForWebOrder(tx);
      const dispatcherBigId = BigInt(Number(assignedDispatcherId));
      // 3a. Tìm khách cũ chỉ theo MST hoặc Email (BUG-OF-03); nếu không có thì tạo khách mới với tax_code null nếu trống
      const lookupConditions = [
        { email: { equals: cleanCustomerEmail, mode: "insensitive" } },
      ];
      if (cleanTaxCode) {
        lookupConditions.unshift({ tax_code: cleanTaxCode });
      }

      const existingCust = await tx.customers.findFirst({
        where: { OR: lookupConditions },
        select: { id: true },
      });

      let customerId;
      let isNewCustomer = false;
      if (existingCust) {
        customerId = Number(existingCust.id);
      } else {
        isNewCustomer = true;
        const newCust = await tx.customers.create({
          data: {
            company_name: cleanCustomerName,
            contact_person: cleanCustomerName.slice(0, 100),
            phone: cleanCustomerPhone,
            tax_code: cleanTaxCode,
            registered_address: (
              cleanDeliveryAddress ||
              cleanPickupAddress ||
              "Hà Nội"
            ).slice(0, 255),
            email: cleanCustomerEmail,
            created_by: 1n,
          },
          select: { id: true },
        });
        if (!newCust || !newCust.id) {
          throw new Error("Không thể khởi tạo thông tin khách hàng");
        }
        customerId = Number(newCust.id);
      }

      // 3b. Lấy hoặc tạo Location cho điểm lấy và điểm giao
      const { pickupLocationId, deliveryLocationId } =
        await resolveOrderPickupAndDeliveryLocations({
          pickupLocationIdInput: req.body.pickup_location_id,
          deliveryLocationIdInput: req.body.delivery_location_id,
          finalPickupAddress,
          finalDeliveryAddress,
          pickupCustomerId: cleanPickupAddress ? customerId : null,
          deliveryCustomerId: cleanDeliveryAddress ? customerId : null,
          pickupCoords: cleanPickupCoords,
          deliveryCoords: cleanDeliveryCoords,
          contactName: cleanCustomerName,
          contactPhone: cleanCustomerPhone,
          isNewCustomer,
          db: tx,
          throwOnError: true,
        });

      // Đầu kho ALS lấy tọa độ từ DB; đầu khách dùng tọa độ VietMap đã kiểm tra → tự tính khoảng cách
      const readLocationCoords = async (locId) => {
        const loc = await tx.locations.findUnique({
          where: { id: BigInt(Number(locId)) },
          select: { latitude: true, longitude: true },
        });
        const lat = loc?.latitude !== null && loc?.latitude !== undefined ? Number(loc.latitude) : NaN;
        const lng = loc?.longitude !== null && loc?.longitude !== undefined ? Number(loc.longitude) : NaN;
        return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
      };
      const effectivePickupCoords = hasPickupLocId
        ? (await readLocationCoords(pickupLocationId)) || cleanPickupCoords
        : cleanPickupCoords;
      const effectiveDeliveryCoords = hasDeliveryLocId
        ? (await readLocationCoords(deliveryLocationId)) || cleanDeliveryCoords
        : cleanDeliveryCoords;
      const route = estimateRoadRoute(effectivePickupCoords, effectiveDeliveryCoords);
      metadata.pickup_coords = effectivePickupCoords;
      metadata.delivery_coords = effectiveDeliveryCoords;
      metadata.estimated_distance_km = route.distanceKm;
      metadata.estimated_duration_mins = route.durationMins;

      // 3c. Insert vào bảng orders
      const orderRecord = await tx.orders.create({
        data: {
          order_code: randomCode,
          order_type: normalizedDirection === "EXPORT" ? "Export" : "Import",
          customer_id: BigInt(customerId),
          tracking_token: token,
          pickup_location_id: BigInt(Number(pickupLocationId)),
          delivery_location_id: BigInt(Number(deliveryLocationId)),
          receiver_name: cleanReceiverName,
          receiver_phone: cleanReceiverPhone,
          agreed_price: 0n,
          status: "DRAFT",
          source: "Web",
          responsible_dispatcher_id: dispatcherBigId,
          created_by: dispatcherBigId,
          requested_pickup_date: toDateObj(
            required_pickup_date || flight_arrival_date,
          ),
          truck_type_requested: vehicle_type_required || "TRUCK_2.5T",
          loading_request:
            loading_unloading_required === true ||
            loading_unloading_required === "true"
              ? "YES"
              : "NO",
          warehouse_type: "ALS warehouse",
          customer_agrees_to_grouping: false,
          document_status: "Pending Documents",
          is_closed: false,
          waiting_too_long: false,
          late_risk: false,
        },
      });

      // 3d. Insert từng dòng hàng hóa riêng biệt vào bảng order_cargos (BUG-OF-05, BUG-OF-06, BUG-OF-08)
      const cargoRows = buildConsultationCargoRows(orderRecord.id, validatedItems, {
        declared_value: cleanDeclaredValue,
        declared_value_usd,
        notes,
      });
      for (const cargoRow of cargoRows) {
        await tx.order_cargos.create({ data: cargoRow });
      }
      // (new) → DRAFT: ghi lịch sử trạng thái (SDS Table 13)
      await recordOrderStatusHistory(orderRecord.id, "DRAFT", null, tx);

      // 3e. Ghi nhận dịch vụ hải quan vào extra_fees nếu khách hàng chọn (BUG-OF-07)
      if (isCustomsRequired) {
        await tx.extra_fees.create({
          data: {
            order_id: orderRecord.id,
            fee_type: "Hải quan",
            amount: BigInt(customsFeeAmount),
            reason: "Khách hàng yêu cầu dịch vụ làm thủ tục hải quan",
            suggested_by_system: false,
            recorded_by: dispatcherBigId,
            status: "CONFIRMED",
            source: "Dispatcher",
          },
        });
      }

      // 3f. Lưu metadata trong transaction
      await saveOrderMeta(orderRecord.id, metadata, dispatcherBigId, tx);

      // 3g. Thêm ghi chú hiển thị cho điều phối viên
      const noteSegments = [];
      if (pickupNeedsGeocode || deliveryNeedsGeocode) {
        const sides = [pickupNeedsGeocode && "điểm lấy hàng", deliveryNeedsGeocode && "điểm giao hàng"]
          .filter(Boolean)
          .join(" và ");
        noteSegments.push(
          `[CHƯA ĐỊNH VỊ]: Địa chỉ ${sides} chưa xác minh được trên bản đồ, cần gọi khách xác nhận vị trí trước khi báo giá.`,
        );
      }
      if (isCustomsRequired) {
        noteSegments.push(
          `[DỊCH VỤ HẢI QUAN]: Khách hàng yêu cầu làm thủ tục hải quan (Phí dự kiến: ${customsFeeAmount.toLocaleString("vi-VN")} VNĐ).`,
        );
      }
      if (cleanSplitDetails) {
        noteSegments.push(
          `[KHÁCH YÊU CẦU TÁCH ${cleanSplitDetails.split_count} XE NHỎ KHI TẠO ĐƠN]: Loại xe mong muốn: ${cleanSplitDetails.vehicle_target_label}. Lý do: ${cleanSplitDetails.reason}.`,
        );
      }
      if (notes) {
        noteSegments.push(`Ghi chú khách: ${notes}`);
      }

      if (noteSegments.length > 0) {
        await tx.order_notes.create({
          data: {
            order_id: orderRecord.id,
            content: noteSegments.join(" | ").slice(0, 480),
            created_by: dispatcherBigId,
          },
        });
      }

      return orderRecord;
    }, { maxWait: 15000, timeout: 30000 });

    const createdOrder = serializePrisma(createdOrderRaw);

    // 4. Gửi email xác nhận đã nhận yêu cầu (lỗi email không làm hỏng việc tạo đơn)
    let confirmationEmailSent = false;
    try {
      const cargoSummary = (validatedItems || [])
        .map((it) => {
          const qty = it.package_count || it.quantity || 1;
          return `${it.cargo_name} (${qty} ${it.package_unit || "Kiện"})`;
        })
        .join(", ");
      const emailResult = await sendConsultationReceivedEmail({
        customerEmail: cleanCustomerEmail,
        customerName: cleanCustomerName,
        orderCode: createdOrder.order_code,
        shippingDirection: normalizedDirection,
        pickupAddress: finalPickupAddress,
        deliveryAddress: finalDeliveryAddress,
        cargoSummary,
        totalWeightKg: totalActualWeight,
        customerPhone: cleanCustomerPhone,
      });
      confirmationEmailSent = Boolean(emailResult?.success);
    } catch (emailErr) {
      console.error("createConsultationOrder email warning:", emailErr);
    }

    return res.status(201).json({
      message: "Đăng ký tư vấn thành công!",
      order: {
        id: createdOrder.id,
        order_id: createdOrder.order_code,
        customer_email: cleanCustomerEmail,
        confirmation_email_sent: confirmationEmailSent,
        customer_phone: cleanCustomerPhone,
        customer_tax_code: cleanTaxCode,
        customs_service_required: isCustomsRequired,
        customs_fee: customsFeeAmount,
        items: validatedItems,
        status: "DRAFT",
        source: "Web",
        tracking_token: token,
      },
    });
  } catch (err) {
    console.error("createConsultationOrder Exception:", err);
    return res
      .status(err.statusCode || 500)
      .json({ message: err.statusCode ? err.message : "Internal Server Error" });
  }
};

// 3. ĐIỀU PHỐI VIÊN TẠO ĐƠN TRỰC TIẾP (HOTLINE / TRỰC TIẾP)
const createDirectOrder = async (req, res) => {
  try {
    // 0. Bắt buộc xác thực người dùng (BUG-DO-02)
    if (!req.user || !req.user.id) {
      return res.status(401).json({ message: "Authentication required" });
    }
    const directDispatcherId = req.user.id;

    const {
      customer_name,
      customer_address,
      is_new_customer,
      pickup_address,
      delivery_address,
      order_notes,
      cargo_type,
      package_count,
      package_unit,
      pickup_coords,
      delivery_coords,
      receiver_name,
      required_pickup_date,
      vehicle_type_required,
      loading_unloading_required,
      authorized_bank,
      accounting_email,
    } = req.body;

    // 1 & 2. Validate bắt buộc, định dạng & địa chỉ (BUG-DO-04, BUG-DO-05)
    const validation = validateDirectOrderInput(req.body);
    if (validation.error) {
      return res.status(400).json({
        message: validation.error,
        ...(validation.code ? { code: validation.code } : {}),
      });
    }
    const {
      parsedWeight,
      parsedPrice,
      cleanCustomerPhone,
      cleanReceiverPhone,
      cleanCustomerEmail,
      cleanTaxCode,
    } = validation;

    // 3. Chuẩn bị địa chỉ và tọa độ điểm lấy / điểm giao
    const finalPickupAddress =
      (pickup_address || "").trim() ||
      "Cảng Hàng không Quốc tế Nội Bài, Sóc Sơn, Hà Nội";
    const finalDeliveryAddress =
      (delivery_address || customer_address || "").trim() ||
      "KCN Tiên Sơn, Bắc Ninh";

    const { pickupLocationId, deliveryLocationId } =
      await resolveOrderPickupAndDeliveryLocations({
        pickupLocationIdInput: req.body.pickup_location_id,
        deliveryLocationIdInput: req.body.delivery_location_id,
        finalPickupAddress,
        finalDeliveryAddress,
        pickupCustomerId: null,
        deliveryCustomerId: null,
        pickupCoords: pickup_coords,
        deliveryCoords: delivery_coords,
        contactName: customer_name,
        contactPhone: cleanCustomerPhone,
        isNewCustomer: Boolean(is_new_customer),
      });

    const hasUploadedDocs =
      Array.isArray(req.body.documents) &&
      req.body.documents.some((d) => d.file && d.file !== "Chờ tải lên");

    // 4. Thực thi toàn bộ quá trình tạo Khách hàng, Đơn hàng, Hàng hóa, Phụ phí và Chứng từ trong Transaction (BUG-DO-09)
    const createdOrderRaw = await prisma.$transaction(async (tx) => {
      let customerId = null;

      if (!is_new_customer) {
        const lookupConditions = [];
        if (cleanTaxCode) lookupConditions.push({ tax_code: cleanTaxCode });
        if (cleanCustomerEmail)
          lookupConditions.push({ email: { equals: cleanCustomerEmail, mode: "insensitive" } });

        if (lookupConditions.length > 0) {
          const existingCust = await tx.customers.findFirst({
            where: { OR: lookupConditions },
            select: { id: true, tax_code: true, company_name: true },
          });
          if (existingCust) {
            customerId = Number(existingCust.id);
          }
        }
      } else if (cleanTaxCode || cleanCustomerEmail) {
        // BR-02: khách được nhận diện theo MST hoặc email → không tạo "khách mới" trùng MST/email đã có
        const duplicateConditions = [];
        if (cleanTaxCode) duplicateConditions.push({ tax_code: cleanTaxCode });
        if (cleanCustomerEmail)
          duplicateConditions.push({ email: { equals: cleanCustomerEmail, mode: "insensitive" } });
        const duplicateCust = await tx.customers.findFirst({
          where: { OR: duplicateConditions },
          select: { id: true, company_name: true, tax_code: true },
        });
        if (duplicateCust) {
          const matchedBy =
            cleanTaxCode && duplicateCust.tax_code === cleanTaxCode
              ? `Mã số thuế ${cleanTaxCode}`
              : `Email ${cleanCustomerEmail}`;
          const err = new Error(
            `${matchedBy} đã tồn tại trong hệ thống (Công ty: ${duplicateCust.company_name}). Vui lòng bỏ chọn 'Khách hàng mới' để tiếp tục!`,
          );
          err.statusCode = 400;
          throw err;
        }
      }

      if (!customerId) {
        const newCust = await tx.customers.create({
          data: {
            company_name: String(customer_name).trim(),
            // contact_person là VarChar(100), company_name cho phép 255
            contact_person: String(customer_name).trim().slice(0, 100),
            phone: cleanCustomerPhone,
            tax_code: cleanTaxCode || null,
            registered_address:
              customer_address || delivery_address || "Hà Nội",
            email: cleanCustomerEmail,
            created_by: BigInt(directDispatcherId),
          },
          select: { id: true },
        });
        customerId = Number(newCust.id);
      }

      if (!customerId) {
        throw new Error(
          "Không thể khởi tạo hoặc xác thực thông tin khách hàng",
        );
      }

      const orderCode = ensureNexOrderCode(generateNexOrderCode());
      const token = generateTrackingToken();

      // 4.2 Tạo đơn hàng (Status luôn bắt đầu từ CONFIRMED)
      const orderRecord = await tx.orders.create({
        data: {
          order_code: orderCode,
          order_type:
            req.body.shipping_direction === "EXPORT" ? "Export" : "Import",
          customer_id: BigInt(customerId),
          tracking_token: token,
          pickup_location_id: BigInt(Number(pickupLocationId)),
          delivery_location_id: BigInt(Number(deliveryLocationId)),
          receiver_name: String(receiver_name).trim(),
          receiver_phone: cleanReceiverPhone,
          agreed_price: BigInt(parsedPrice),
          status: "DRAFT",
          source: req.body.source || "Direct",
          responsible_dispatcher_id: BigInt(directDispatcherId),
          created_by: BigInt(directDispatcherId),
          requested_pickup_date: toDateObj(
            required_pickup_date || req.body.flight_arrival_date,
          ),
          truck_type_requested: vehicle_type_required || "TRUCK_2.5T",
          loading_request:
            loading_unloading_required === true ||
            loading_unloading_required === "true"
              ? "YES"
              : "NO",
          warehouse_type: "ALS warehouse",
          customer_agrees_to_grouping: false,
          document_status: hasUploadedDocs
            ? "Pending Review"
            : "Pending Documents",
          is_closed: false,
          waiting_too_long: false,
          late_risk: false,
          ready_for_planning_at: null,
        },
      });

      // 4.3 Tạo các dòng hàng hóa order_cargos (BUG-DO-07)
      const cargoRows = buildDirectOrderCargoRows(
        orderRecord.id,
        req.body,
        parsedWeight,
      );
      for (const cRow of cargoRows) {
        await tx.order_cargos.create({ data: cRow });
      }
      // (new) → trạng thái ban đầu của đơn Dispatcher tạo: ghi lịch sử (SDS Table 13)
      await recordOrderStatusHistory(orderRecord.id, orderRecord.status || "CONFIRMED", req.user?.id || null, tx);

      // 4.4 Lưu phụ phí dịch vụ hải quan nếu được tick chọn (BUG-DO-06)
      if (
        req.body.customs_service_required === true ||
        req.body.customs_service_required === "true" ||
        Number(req.body.customs_fee) > 0
      ) {
        const customsAmount =
          Number(req.body.customs_fee) > 0
            ? Number(req.body.customs_fee)
            : 500000;
        await tx.extra_fees.create({
          data: {
            order_id: orderRecord.id,
            fee_type: "Hải quan",
            amount: BigInt(customsAmount),
            reason: "Phí dịch vụ làm thủ tục hải quan",
            suggested_by_system: false,
            recorded_by: BigInt(directDispatcherId),
            status: "CONFIRMED",
            source: "Dispatcher",
          },
        });
      }

      // 4.5 Lưu phụ phí vận chuyển bổ sung nếu có (BUG-DO-06)
      const extraFeeSurcharge = parseFloat(req.body.extra_fees_surcharge);
      if (!isNaN(extraFeeSurcharge) && extraFeeSurcharge > 0) {
        await tx.extra_fees.create({
          data: {
            order_id: orderRecord.id,
            fee_type: "Phụ phí",
            amount: BigInt(Math.round(extraFeeSurcharge)),
            reason:
              req.body.extra_fees_reason || "Phụ phí vận chuyển thỏa thuận",
            suggested_by_system: false,
            recorded_by: BigInt(directDispatcherId),
            status: "CONFIRMED",
            source: "Dispatcher",
          },
        });
      }

      const extraFeeCollection = parseFloat(req.body.extra_fees_collection);
      if (!isNaN(extraFeeCollection) && extraFeeCollection > 0) {
        await tx.extra_fees.create({
          data: {
            order_id: orderRecord.id,
            fee_type: "Phát sinh",
            amount: BigInt(Math.round(extraFeeCollection)),
            reason: "Phí phát sinh khác",
            suggested_by_system: false,
            recorded_by: BigInt(directDispatcherId),
            status: "CONFIRMED",
            source: "Dispatcher",
          },
        });
      }

      // 4.6 Tạo bản ghi riêng chờ duyệt cho từng chứng từ (BUG-DO-06)
      if (Array.isArray(req.body.documents) && req.body.documents.length > 0) {
        for (const doc of req.body.documents) {
          const hasFile = doc.file && doc.file !== "Chờ tải lên";
          await tx.customer_documents.create({
            data: {
              order_id: orderRecord.id,
              document_type: String(doc.name || doc.title || "Chứng từ").slice(
                0,
                50,
              ),
              is_required: true,
              file_link: hasFile ? String(doc.file).slice(0, 255) : null,
              file_type: doc.file_type
                ? String(doc.file_type).slice(0, 10)
                : hasFile
                  ? "pdf"
                  : null,
              file_size: doc.file_size ? parseInt(doc.file_size, 10) : null,
              uploaded_by: hasFile ? BigInt(directDispatcherId) : null,
              uploaded_time: hasFile ? new Date() : null,
              status: hasFile ? "Pending Review" : "Required",
            },
          });
        }
      }

      // 4.7 Lưu ghi chú điều phối (BUG-DO-08: created_by = directDispatcherId)
      const noteParts = [
        order_notes,
        req.body.request_split_trucks && req.body.split_details
          ? `[ĐIỀU PHỐI YÊU CẦU TÁCH ${req.body.split_details.split_count || 2} XE NHỎ]: Xe ${req.body.split_details.vehicle_target_label || req.body.split_details.vehicle_target}. Lý do: ${req.body.split_details.reason || "Kho hẹp"}`
          : "",
        pickup_address ? `Điểm lấy hàng: ${pickup_address}` : "",
        customer_address ? `Địa chỉ KH: ${customer_address}` : "",
        cargo_type ? `Loại hàng: ${cargo_type}` : "",
        package_unit ? `Quy cách: ${package_count || 1} ${package_unit}` : "",
      ].filter(Boolean);

      if (noteParts.length > 0) {
        await tx.order_notes.create({
          data: {
            order_id: orderRecord.id,
            content: noteParts.join(" | ").slice(0, 500),
            created_by: BigInt(directDispatcherId),
          },
        });
      }

      return orderRecord;
    }, { maxWait: 15000, timeout: 30000 });

    const directMeta = {
      shipping_direction: req.body.shipping_direction || "IMPORT",
      pickup_address: finalPickupAddress,
      delivery_address: finalDeliveryAddress,
      pickup_coords: pickup_coords || { lat: 21.2187, lng: 105.8042 },
      delivery_coords: delivery_coords || null,
      vehicle_type_required: vehicle_type_required || "TRUCK_2.5T",
      customer_requested_vehicle: vehicle_type_required || "TRUCK_2.5T",
      flight_arrival_date: req.body.flight_arrival_date || null,
      flight_arrival_time: req.body.flight_arrival_time || null,
      flight_datetime: req.body.flight_datetime || null,
      export_pickup_suggestion: req.body.export_pickup_suggestion || null,
      required_pickup_date:
        required_pickup_date || req.body.flight_arrival_date || null,
      operating_time_slot: req.body.operating_time_slot || "FULL_DAY",
      customer_email: cleanCustomerEmail,
      accounting_email: accounting_email || cleanCustomerEmail,
      authorized_bank: authorized_bank || "Vietcombank",
      customs_service_required: Boolean(
        req.body.customs_service_required === true ||
          req.body.customs_service_required === "true" ||
          Number(req.body.customs_fee) > 0,
      ),
      customs_fee:
        req.body.customs_service_required === true ||
        req.body.customs_service_required === "true" ||
        Number(req.body.customs_fee) > 0
          ? Number(req.body.customs_fee) > 0
            ? Number(req.body.customs_fee)
            : 500000
          : 0,
      items: req.body.items || null,
      documents: req.body.documents || null,
      request_split_trucks: Boolean(req.body.request_split_trucks),
      split_details: req.body.split_details || null,
      web_workflow: {
        stage:
          parsedPrice > 0
            ? hasUploadedDocs
              ? "DOCS_UPLOADED"
              : "CUSTOMER_CONFIRMED"
            : "CREATED",
        request_split_trucks: Boolean(req.body.request_split_trucks),
        split_details: req.body.split_details || null,
      },
    };

    const createdOrder = serializePrisma(createdOrderRaw);
    await saveOrderMeta(createdOrder.id, directMeta, directDispatcherId);

    return res.status(201).json({
      message: "Tạo đơn vận chuyển thành công!",
      order: createdOrder,
    });
  } catch (err) {
    console.error("createDirectOrder Exception:", err);
    if (err.statusCode) {
      return res.status(err.statusCode).json({ message: err.message });
    }
    return res
      .status(500)
      .json({ message: err.message || "Internal Server Error" });
  }
};

module.exports = {
  createConsultationOrder,
  createDirectOrder,
};
