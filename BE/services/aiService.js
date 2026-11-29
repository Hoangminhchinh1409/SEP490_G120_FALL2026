const prisma = require("../config/prisma");

const MUSE_API_URL =
  process.env.MUSE_API_URL || "https://api.meta.ai/v1/responses";
const MUSE_DEFAULT_MODEL = process.env.MUSE_MODEL || "muse-ember-1.0";
const MUSE_REASONING_EFFORT = process.env.MUSE_REASONING_EFFORT || "low";

const CANDIDATE_GEMINI_MODELS = [
  "gemini-3.6-flash",
  "gemini-flash-lite-latest",
  "gemini-3.8-flash",
  "gemini-3.5-flash",
];

/**
 * Loại bỏ thông tin nhạy cảm / PII trước khi gửi sang AI bên ngoài (BR-06)
 */
const sanitizePiiForAi = (text = "") => {
  return String(text || "")
    // Email
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]")
    // Số điện thoại VN (+84 / 0xxxxxxxxx có hoặc không dấu chấm/gạch)
    .replace(/(?:\+?84|0)(?:[\s.\-]*\d){8,10}/g, "[PHONE]")
    // Mã số thuế / CCCD 10-13 chữ số
    .replace(/\b\d{10}(?:-\d{3})?\b/g, "[TAX_ID]")
    .replace(/\b\d{12,13}\b/g, "[ID]")
    // Số nhà + tên đường chi tiết trước dấu phẩy
    .replace(/\b(?:số|so|lô|lo|ngõ|ngo|hẻm|hem|ngách|ngach|tổ|to)\s+[\w\d\/-]+(?:\s+[^,\n]{1,40})?/gi, "[ADDRESS]")
    .trim();
};

const isDocumentAssistantEnabledInDb = async () => {
  try {
    const setting = await prisma.system_settings.findUnique({
      where: { key: "document_assistant_enabled" },
      select: { value: true },
    });
    if (!setting) return true;
    return String(setting.value).toLowerCase() !== "false" && setting.value !== false;
  } catch {
    return true;
  }
};

const getMuseApiKey = () =>
  String(process.env.MUSE_API_KEY || process.env.MODEL_API_KEY || "").trim();

const isMuseEnabled = () => {
  if (String(process.env.MUSE_ENABLED || "").toLowerCase() === "false") {
    return false;
  }
  return Boolean(getMuseApiKey());
};

const isGeminiEnabled = () => {
  if (String(process.env.GEMINI_ENABLED || "").toLowerCase() === "false") {
    return false;
  }
  return Boolean(
    process.env.GEMINI_API_KEY && String(process.env.GEMINI_API_KEY).trim(),
  );
};

const isAnyAiEnabled = () => isMuseEnabled() || isGeminiEnabled();

const parseJsonFromAiText = (rawText) => {
  const cleaned = String(rawText || "")
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("AI không trả về định dạng JSON hợp lệ.");
  }
};

const extractMuseOutputText = (data) => {
  if (!data || typeof data !== "object") return "";
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text.trim();
  }
  if (Array.isArray(data.output)) {
    const chunks = [];
    for (const item of data.output) {
      if (item?.type === "message" && Array.isArray(item.content)) {
        for (const part of item.content) {
          if (typeof part?.text === "string" && part.text.trim()) {
            chunks.push(part.text);
          }
        }
      }
    }
    if (chunks.length > 0) return chunks.join("\n").trim();
  }
  return "";
};

/**
 * Gọi Meta Muse Responses API (mặc định model muse-ember-1.0)
 */
const callMuseResponses = async (
  promptText,
  responseJson = true,
  options = {},
) => {
  const apiKey = getMuseApiKey();
  if (!isMuseEnabled() || !apiKey) {
    const err = new Error("Chưa cấu hình MUSE_API_KEY cho Meta Muse AI.");
    err.statusCode = 400;
    throw err;
  }

  const model = options.model || MUSE_DEFAULT_MODEL;
  const maxOutputTokens = Number(options.maxOutputTokens) || 2048;
  const effort = options.reasoningEffort || MUSE_REASONING_EFFORT;

  const inputPrompt = responseJson
    ? `${String(promptText || "")}\n\nCHỈ trả về duy nhất 1 JSON object hợp lệ, không kèm giải thích ngoài JSON và không dùng markdown fence.`
    : String(promptText || "");

  const res = await fetch(MUSE_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      reasoning: { effort },
      input: inputPrompt,
      max_output_tokens: maxOutputTokens,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Muse API (${model}) HTTP ${res.status}: ${errBody}`);
  }

  const data = await res.json();
  const rawText = extractMuseOutputText(data);
  if (!rawText) {
    throw new Error(`Muse API (${model}) returned empty content`);
  }

  if (responseJson) {
    return {
      model: data.model || model,
      data: parseJsonFromAiText(rawText),
    };
  }

  return {
    model: data.model || model,
    text: rawText,
  };
};

/**
 * Gọi AI tạo nội dung: ưu tiên Meta Muse (muse-ember-1.0), tự động fallback sang Gemini nếu cần
 */
const callGeminiGenerateContent = async (promptText, responseJson = true) => {
  let lastError = null;

  if (isMuseEnabled()) {
    try {
      return await callMuseResponses(promptText, responseJson);
    } catch (museErr) {
      console.warn("[AI] Meta Muse call failed, checking Gemini fallback:", museErr.message);
      lastError = museErr;
    }
  }

  if (!isGeminiEnabled()) {
    if (lastError) throw lastError;
    const err = new Error(
      "Chưa cấu hình MUSE_API_KEY hoặc GEMINI_API_KEY cho tính năng AI.",
    );
    err.statusCode = 400;
    throw err;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const parts = [{ text: String(promptText || "") }];

  for (const modelName of CANDIDATE_GEMINI_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
      const bodyPayload = {
        contents: [
          {
            role: "user",
            parts,
          },
        ],
        generationConfig: {
          temperature: 0.1,
          thinkingConfig: {
            thinkingBudget: 0,
          },
          ...(responseJson ? { responseMimeType: "application/json" } : {}),
        },
      };

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });

      if (!res.ok) {
        const errBody = await res.text();
        lastError = new Error(
          `Gemini API (${modelName}) HTTP ${res.status}: ${errBody}`,
        );
        continue;
      }

      const data = await res.json();
      const rawText =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join("")
          .trim() || "";

      if (!rawText) {
        lastError = new Error(
          `Gemini API (${modelName}) returned empty content`,
        );
        continue;
      }

      if (responseJson) {
        return {
          model: data.modelVersion || modelName,
          data: parseJsonFromAiText(rawText),
        };
      }

      return {
        model: data.modelVersion || modelName,
        text: rawText,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error("Không thể kết nối tới dịch vụ AI");
};

/**
 * Trích xuất tên tỉnh/thành phố từ địa chỉ chi tiết để đảm bảo quyền riêng tư (BUG-CD-01)
 */
const extractProvinceOnly = (address = "") => {
  const raw = String(address || "").trim();
  if (!raw) return "Chưa xác định";
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return "Chưa xác định";
  const last = parts[parts.length - 1];
  if (/^(việt nam|vietnam|vn)$/i.test(last) && parts.length >= 2) {
    return parts[parts.length - 2];
  }
  return last;
};

/**
 * Trợ lý AI Phân tích & Gợi ý Chứng từ Hải quan Xuất Nhập Khẩu
 */
const analyzeCustomsDocuments = async (payload = {}) => {
  const { cargoDesc = "", order = {} } = payload;
  const safeCargoDesc = sanitizePiiForAi(cargoDesc);
  const safeCargoName = sanitizePiiForAi(order.cargo_name || "");
  const dbAiEnabled = await isDocumentAssistantEnabledInDb();

  if (!dbAiEnabled || !isAnyAiEnabled()) {
    const text = `${safeCargoDesc} ${safeCargoName} ${order.cargo_type || ""}`.toLowerCase();
    let categoryKey = "GENERAL";
    let categoryName = "1. Hàng thông thường (Tiêu dùng, linh kiện điện tử mới, thời trang...)";
    let hsCodeSuggestion = "Chương 84 / 85 - Máy móc, thiết bị điện tử & hàng tiêu dùng thông thường";
    let docs = [
      {
        name: "Giấy chứng nhận xuất xứ (C/O)",
        shortCode: "C/O",
        description: "Xác nhận xuất xứ hàng hóa để hưởng ưu đãi thuế quan theo hiệp định thương mại.",
      },
    ];

    if (/(nông sản|thực phẩm|trái cây|rau|thịt|thủy sản|động vật|thực vật|perishable)/.test(text)) {
      categoryKey = "AGRI_FOOD";
      categoryName = "2. Hàng nông sản, thực phẩm, động thực vật sống";
      hsCodeSuggestion = "Chương 02 - 21 - Nông sản, thực phẩm & chế phẩm ăn được";
      docs = [
        { name: "Giấy chứng nhận kiểm dịch thực vật / động vật (Phytosanitary / Veterinary)", shortCode: "PHYTO", description: "Xác nhận lô hàng không mang mầm bệnh, sinh vật gây hại." },
        { name: "Giấy đăng ký kiểm tra An toàn thực phẩm", shortCode: "ATTP", description: "Phục vụ kiểm tra chuyên ngành trước khi thông quan." },
      ];
    } else if (/(hóa chất|mỹ phẩm|dược phẩm|thuốc|pin|dung dịch)/.test(text)) {
      categoryKey = "CHEMICAL_PHARMA";
      categoryName = "3. Hàng hóa chất, mỹ phẩm, dược phẩm";
      hsCodeSuggestion = "Chương 28 - 38 - Sản phẩm công nghiệp hóa chất, dược phẩm, mỹ phẩm";
      docs = [
        { name: "Bảng chỉ dẫn an toàn hóa chất (MSDS)", shortCode: "MSDS", description: "Khai báo thành phần hóa học và quy chuẩn an toàn vận chuyển." },
        { name: "Phiếu công bố sản phẩm / Giấy phép nhập khẩu", shortCode: "LICENSE", description: "Chứng từ quản lý chuyên ngành của Bộ Y tế / Bộ Công Thương." },
      ];
    } else if (/(gỗ|nội thất gỗ|ván ép|pallet gỗ)/.test(text)) {
      categoryKey = "WOOD_PRODUCTS";
      categoryName = "4. Hàng gỗ và sản phẩm từ gỗ";
      hsCodeSuggestion = "Chương 44 - Gỗ và các mặt hàng bằng gỗ";
      docs = [
        { name: "Giấy chứng nhận hun trùng (Fumigation Certificate)", shortCode: "FUMI", description: "Xác nhận gỗ/pallet gỗ đã được xử lý khử trùng đạt chuẩn ISPM 15." },
        { name: "Bảng kê lâm sản hợp pháp", shortCode: "TIMBER", description: "Xác nhận nguồn gốc gỗ hợp pháp khi làm thủ tục hải quan." },
      ];
    } else if (/(máy cũ|thiết bị cũ|đã qua sử dụng)/.test(text)) {
      categoryKey = "USED_MACHINERY";
      categoryName = "5. Hàng máy móc thiết bị cũ / Đã qua sử dụng";
      hsCodeSuggestion = "Chương 84 / 85 - Máy móc thiết bị đã qua sử dụng (QĐ 18/2019/QĐ-TTg)";
      docs = [
        { name: "Chứng thư giám định tuổi thiết bị & chất lượng còn lại", shortCode: "INSPECT", description: "Bắt buộc theo Quyết định 18/2019/QĐ-TTg đối với máy móc đã qua sử dụng." },
      ];
    }

    return {
      model: "rule-based-offline",
      categoryKey,
      categoryName,
      hsCodeSuggestion,
      aiSummary: "Phân tích tự động theo bộ quy tắc nghiệp vụ hải quan nội bộ. Vui lòng đối chiếu mã HS thực tế trên Invoice & Packing List.",
      riskNotes: [
        "Kiểm tra khớp số kiện và trọng lượng Gross Weight giữa Vận đơn và Packing List.",
        "Đảm bảo nhãn phụ hàng hóa đầy đủ thông tin xuất xứ trước khi thông quan.",
      ],
      recommendedSpecializedDocs: docs,
    };
  }

  const pickupProvince = extractProvinceOnly(order.pickup_address || order.pickup || "");
  const deliveryProvince = extractProvinceOnly(order.delivery_address || order.dropoff || "");

  const prompt = `Bạn là Chuyên gia Thủ tục Hải quan & Logistics Xuất Nhập Khẩu tại Việt Nam (Hệ thống NEXLOG).
Hãy phân tích thông tin lô hàng dưới đây và trả về kết quả JSON chuẩn xác để tư vấn bộ chứng từ cần nộp:

- Mô tả lô hàng: "${safeCargoDesc}"
- Tên hàng trong đơn: "${safeCargoName}"
- Loại hàng: "${order.cargo_type || ""}"
- Số lượng / Quy cách: "${order.package_count || ""} ${order.package_unit || ""}"
- Trọng lượng: "${order.weight || order.actual_weight_kg || ""} kg"
- Tuyến vận chuyển (Tỉnh/Thành phố): "${pickupProvince} -> ${deliveryProvince}"

Yêu cầu trả về đúng định dạng JSON với cấu trúc sau:
{
  "categoryKey": "Chọn 1 trong 5 mã khớp nhất: GENERAL | FOOD_AGRI | MACHINERY_ELEC | CHEMICAL_COSMETIC | WOOD_TEXTILE",
  "categoryName": "Tên nhóm hàng chuyên ngành bằng tiếng Việt",
  "hsCodeSuggestion": "Gợi ý phân nhóm mã HS (4-6 số) tham khảo và chính sách mặt hàng",
  "aiSummary": "Nhận định chuyên môn ngắn gọn (2-3 câu) về thủ tục thông quan và lưu ý kiểm tra chuyên ngành cho lô hàng này",
  "riskNotes": ["Lưu ý rủi ro 1 khi làm thủ tục/vận chuyển", "Lưu ý rủi ro 2"],
  "recommendedSpecializedDocs": [
    {
      "name": "Tên chứng từ chuyên ngành (Tiếng Việt + Tiếng Anh trong ngoặc)",
      "shortCode": "Mã viết tắt (VD: PHYTO, C/O, MSDS, QUALITY...)",
      "description": "Giải thích tại sao lô hàng này cần chứng từ này và cơ quan cấp"
    }
  ]
}`;

  const result = await callGeminiGenerateContent(prompt, true);
  return {
    model: result.model,
    ...result.data,
  };
};

module.exports = {
  callMuseResponses,
  callGeminiGenerateContent,
  callAiGenerateContent: callGeminiGenerateContent,
  analyzeCustomsDocuments,
  sanitizePiiForAi,
};
