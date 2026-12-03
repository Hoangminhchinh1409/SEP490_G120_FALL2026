import { useState, useEffect } from 'react';
import { Drawer, Button, Input, Tag, Spin, message, Divider, Alert } from 'antd';
import { Sparkles, Bot, CheckCircle2, ShieldCheck, FileText, AlertTriangle } from 'lucide-react';
import { BASIC_CUSTOMS_DOCUMENTS, SPECIALIZED_CARGO_CATEGORIES } from '../../../data/dispatcherPresets';
import { aiApi } from '../../../api/aiApi';

const CARGO_TYPE_LABELS = {
  GENERAL: 'Hàng bách hóa / Kiện thông thường',
  PALLET: 'Hàng đóng Pallet',
  BULK: 'Hàng rời / Hàng xá',
  FRAGILE: 'Hàng điện tử dễ vỡ / Thiết bị đo',
  VALUABLE: 'Hàng giá trị cao',
  PERISHABLE: 'Hàng thực phẩm / Bảo quản lạnh'
};

const extractProvinceLabel = (address = '') => {
  const raw = String(address || '').trim();
  if (!raw) return '';
  if (/kho\s*als/i.test(raw) || /nội bài|noi bai/i.test(raw)) return 'Hà Nội (Kho ALS / Nội Bài)';
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return '';
  const last = parts[parts.length - 1];
  if (/^(việt nam|vietnam|vn)$/i.test(last) && parts.length >= 2) {
    return parts[parts.length - 2];
  }
  return last;
};

const buildAggregatedCargoDescription = (order, cargoItems, currentCargo) => {
  const rawItems =
    Array.isArray(cargoItems) && cargoItems.length > 0
      ? cargoItems
      : Array.isArray(order?.items) && order.items.length > 0
        ? order.items
        : [];

  const validItems = rawItems.filter((it) => it && String(it.cargo_name || it.name || '').trim());

  const pickupProvince = extractProvinceLabel(order?.pickup_address || order?.pickup || '');
  const dropoffProvince = extractProvinceLabel(order?.delivery_address || order?.dropoff || '');
  const directionLabel =
    order?.shipping_direction === 'EXPORT' || order?.order_type === 'Export'
      ? 'Xuất khẩu'
      : 'Nhập khẩu';

  if (validItems.length > 0) {
    let totalCount = 0;
    let totalWeight = 0;
    const itemLines = validItems.map((it, idx) => {
      const name = String(it.cargo_name || it.name).trim();
      const qty = Number(it.package_count || it.quantity || 1);
      const unit = it.package_unit || it.unit || 'kiện';
      const unitWeight = Number(it.weight || it.actual_weight_kg || 0);
      const lineWeight = unitWeight * Math.max(1, qty);
      totalCount += Math.max(1, qty);
      totalWeight += lineWeight;

      const typeLabel = CARGO_TYPE_LABELS[it.cargo_type] || it.cargo_type || 'GENERAL';
      const dims =
        it.cargo_type !== 'BULK' && it.length_cm && it.width_cm && it.height_cm
          ? `, KT: ${it.length_cm}x${it.width_cm}x${it.height_cm} cm`
          : '';
      return `${idx + 1}. ${name} (${typeLabel}) - SL: ${qty} ${unit}, KL: ${lineWeight > 0 ? `${lineWeight} kg` : 'chưa rõ'}${dims}`;
    });

    const summaryWeight = Number(order?.weight || order?.actual_weight_kg || totalWeight || 0);
    const summaryCount = Number(order?.package_count || totalCount || validItems.length);
    const routeLine =
      pickupProvince || dropoffProvince
        ? `\nTuyến tỉnh/thành (${directionLabel}): ${pickupProvince || 'Kho ALS'} → ${dropoffProvince || 'Tỉnh giao hàng'}`
        : `\nLoại hình: Hàng ${directionLabel}`;

    return `Tổng hợp lô hàng (${validItems.length} mặt hàng, tổng ${summaryCount} kiện, tổng KL: ${summaryWeight} kg):\n${itemLines.join('\n')}${routeLine}`;
  }

  if (order && (order.cargo_name || currentCargo)) {
    return `${order.cargo_name || currentCargo || 'Hàng hóa'} (${order.cargo_type || 'GENERAL'}), SL: ${order.package_count || 1} ${order.package_unit || 'kiện'}, nặng ${order.weight || order.actual_weight_kg || 0} kg, tuyến tỉnh từ ${pickupProvince || 'Hà Nội'} đi ${dropoffProvince || 'tỉnh nhận hàng'}`;
  }

  return (
    currentCargo ||
    'Lô hàng linh kiện viễn thông và thiết bị quang nhập khẩu tuyến Nội Bài - Bắc Ninh'
  );
};

export default function DocumentAssistantDrawer({ open, onClose, onApplyRecommendations, currentCargo = '', cargoItems = null, order = null }) {
  const [selectedCategoryKey, setSelectedCategoryKey] = useState('GENERAL');
  const [cargoDesc, setCargoDesc] = useState(() =>
    buildAggregatedCargoDescription(order, cargoItems, currentCargo)
  );
  const [loading, setLoading] = useState(false);
  const [activeAnalysis, setActiveAnalysis] = useState(() => {
    return SPECIALIZED_CARGO_CATEGORIES[0];
  });
  const [aiInsight, setAiInsight] = useState(null);

  const aggregatedDesc = buildAggregatedCargoDescription(order, cargoItems, currentCargo);

  useEffect(() => {
    if (!open) return undefined;
    const timerId = setTimeout(() => {
      setCargoDesc(aggregatedDesc);
    }, 0);
    return () => clearTimeout(timerId);
  }, [open, aggregatedDesc]);

  const handleSelectPresetCategory = (catKey) => {
    setSelectedCategoryKey(catKey);
    const cat = SPECIALIZED_CARGO_CATEGORIES.find(c => c.categoryKey === catKey);
    if (cat) {
      setActiveAnalysis(cat);
      setAiInsight(null);
      message.info(`Đã chuyển sang: ${cat.categoryName}`);
    }
  };

  const handleAskAI = async () => {
    if (!cargoDesc.trim()) return;
    setLoading(true);

    try {
      const aiRes = await aiApi.analyzeCustomsDocuments({
        cargoDesc,
        order: order || { cargo_name: cargoDesc }
      });

      const matched =
        SPECIALIZED_CARGO_CATEGORIES.find((c) => c.categoryKey === aiRes.categoryKey) ||
        SPECIALIZED_CARGO_CATEGORIES.find((c) =>
          c.keywords.some((kw) => cargoDesc.toLowerCase().includes(kw))
        ) ||
        SPECIALIZED_CARGO_CATEGORIES[0];

      // Gộp các chứng từ chuyên ngành do Gemini AI đề xuất với bộ khung chuẩn
      const aiDocs = Array.isArray(aiRes.recommendedSpecializedDocs) && aiRes.recommendedSpecializedDocs.length > 0
        ? aiRes.recommendedSpecializedDocs.map((d) => ({
            name: d.name,
            shortCode: d.shortCode || 'AI-DOC',
            description: d.description
          }))
        : matched.specializedDocs;

      setSelectedCategoryKey(matched.categoryKey);
      setActiveAnalysis({
        ...matched,
        categoryName: aiRes.categoryName || matched.categoryName,
        specializedDocs: aiDocs
      });
      setAiInsight({
        hsCodeSuggestion: aiRes.hsCodeSuggestion,
        aiSummary: aiRes.aiSummary,
        riskNotes: Array.isArray(aiRes.riskNotes) ? aiRes.riskNotes : []
      });
      message.success('Trợ lý AI đã phân tích xong hồ sơ chứng từ!');
    } catch (err) {
      const text = cargoDesc.toLowerCase();
      let matched = SPECIALIZED_CARGO_CATEGORIES[0];
      for (const cat of SPECIALIZED_CARGO_CATEGORIES) {
        if (cat.keywords.some(kw => text.includes(kw))) {
          matched = cat;
          break;
        }
      }
      setSelectedCategoryKey(matched.categoryKey);
      setActiveAnalysis(matched);
      message.success(`Đã nhận diện nhóm hàng: ${matched.categoryName}`);
    } finally {
      setLoading(false);
    }
  };

  const handleApply = () => {
    // Tổng hợp bộ chứng từ: 5 chứng từ cơ bản + các chứng từ đặc thù chuyên ngành
    const basicList = BASIC_CUSTOMS_DOCUMENTS.map((doc, idx) => ({
      key: `doc-basic-${idx + 1}`,
      name: doc.name,
      description: doc.description,
      file: 'Chờ tải lên',
      status: 'WAITING_UPLOAD',
      size: '-',
      uploadDate: '-',
      isBasic: true,
      isCustom: false
    }));

    const specializedList = activeAnalysis.specializedDocs.map((sDoc, sIdx) => ({
      key: `doc-spec-${activeAnalysis.categoryKey}-${sIdx + 1}`,
      name: sDoc.name,
      description: sDoc.description,
      file: 'Chờ tải lên',
      status: 'WAITING_UPLOAD',
      size: '-',
      uploadDate: '-',
      isBasic: false,
      isCustom: true,
      categoryName: activeAnalysis.categoryName
    }));

    const fullList = [...basicList, ...specializedList];
    onApplyRecommendations?.(fullList);
    onClose?.();
    message.success(`Đã áp dụng ${fullList.length} loại chứng từ cho đơn hàng!`);
  };

  return (
    <Drawer
      title={
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-gradient-to-tr from-purple-600 to-indigo-600 text-white rounded-xl shadow-xs">
            <Sparkles size={18} />
          </div>
          <div>
            <span className="font-bold text-gray-800 text-base block leading-tight">
              Trợ lý AI Chứng từ Xuất Nhập Khẩu
            </span>
            <span className="text-[11px] text-gray-400 font-normal">
              Phân tích mã HS, kiểm tra chuyên ngành &amp; gợi ý chứng từ tự động
            </span>
          </div>
        </div>
      }
      placement="right"
      size={580}
      onClose={onClose}
      open={open}
    >
      <div className="space-y-4">
        {/* Ô nhập mô tả tự do để Trợ lý AI tự động phân tích */}
        <div className="p-3 bg-indigo-50/60 rounded-xl border border-indigo-200 space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
              <Bot size={15} className="text-indigo-600" />
              Phân tích chuyên sâu bằng Trợ lý AI:
            </label>
            <Tag color="purple" className="m-0 text-[10px] font-bold">
              AI Active
            </Tag>
          </div>
          <Input.TextArea 
            autoSize={{ minRows: 3, maxRows: 8 }}
            value={cargoDesc} 
            onChange={(e) => setCargoDesc(e.target.value)}
            placeholder="Nhập mô tả chi tiết lô hàng để phân tích chính sách mặt hàng & chứng từ..."
            className="text-xs bg-white"
          />
          <div className="flex justify-end">
            <Button 
              type="primary" 
              icon={<Sparkles size={14} />}
              loading={loading}
              onClick={handleAskAI}
              className="bg-indigo-600 hover:bg-indigo-700 text-xs h-8 font-bold shadow-xs"
            >
              Phân tích bằng AI
            </Button>
          </div>
        </div>

        {/* Phím tắt chọn nhanh 5 nhóm hàng */}
        <div>
          <label className="text-xs font-bold text-gray-700 mb-1.5 block uppercase tracking-wider">
            Hoặc chọn nhanh nhóm hàng theo quy chuẩn:
          </label>
          <div className="space-y-1.5">
            {SPECIALIZED_CARGO_CATEGORIES.map(cat => (
              <div 
                key={cat.categoryKey}
                onClick={() => handleSelectPresetCategory(cat.categoryKey)}
                className={`p-2 rounded-lg border text-xs cursor-pointer transition-all flex items-center justify-between ${
                  selectedCategoryKey === cat.categoryKey 
                    ? 'border-indigo-600 bg-indigo-50/70 font-semibold text-indigo-900 shadow-xs' 
                    : 'border-gray-200 hover:border-indigo-200 hover:bg-gray-50 text-gray-700'
                }`}
              >
                <span>{cat.categoryName}</span>
                <Tag color={selectedCategoryKey === cat.categoryKey ? 'indigo' : 'default'} className="text-[10px] m-0">
                  +{cat.specializedDocs.length} chứng từ
                </Tag>
              </div>
            ))}
          </div>
        </div>

        <Divider className="my-2" />

        {loading ? (
          <div className="py-12 text-center space-y-2">
            <Spin size="large" />
            <p className="text-xs text-indigo-600 font-medium">Trợ lý AI đang phân tích mã HS &amp; quy định hải quan chuyên ngành...</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Kết quả phân tích chuyên sâu từ Trợ lý AI */}
            {aiInsight && (
              <div className="p-3.5 bg-gradient-to-br from-purple-50 via-indigo-50 to-white rounded-xl border border-indigo-200 text-xs space-y-2 shadow-2xs overflow-hidden">
                <div className="flex flex-col gap-1.5">
                  <span className="font-bold text-indigo-900 flex items-center gap-1.5">
                    <Sparkles size={14} className="text-purple-600 shrink-0" />
                    Nhận định từ Trợ lý AI
                  </span>
                  {aiInsight.hsCodeSuggestion && (
                    <div className="px-2.5 py-1.5 rounded-lg bg-blue-50/90 border border-blue-200 text-blue-800 font-mono text-[11px] leading-relaxed whitespace-normal break-words">
                      <span className="font-sans font-semibold text-blue-900 mr-1">Mã HS gợi ý:</span>
                      {aiInsight.hsCodeSuggestion}
                    </div>
                  )}
                </div>
                {aiInsight.aiSummary && (
                  <p className="text-gray-700 m-0 leading-relaxed">{aiInsight.aiSummary}</p>
                )}
                {aiInsight.riskNotes?.length > 0 && (
                  <div className="p-2 bg-amber-50/90 border border-amber-200 rounded-lg text-[11px] text-amber-900 space-y-0.5">
                    <div className="font-bold flex items-center gap-1">
                      <AlertTriangle size={12} className="text-amber-600" /> Lưu ý rủi ro thông quan &amp; kiểm tra chuyên ngành:
                    </div>
                    <ul className="list-disc pl-4 m-0 space-y-0.5">
                      {aiInsight.riskNotes.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Phân loại được xác định */}
            <div className="p-3 bg-gradient-to-r from-purple-50 to-indigo-50 rounded-xl border border-indigo-100 text-xs">
              <div className="flex items-center justify-between mb-1">
                <span className="text-gray-500">Nhóm hàng áp dụng:</span>
                <span className="font-bold text-indigo-950">{activeAnalysis.categoryName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Tổng số chứng từ cần nộp:</span>
                <Tag color="blue" className="font-bold m-0">
                  {BASIC_CUSTOMS_DOCUMENTS.length + activeAnalysis.specializedDocs.length} loại chứng từ
                </Tag>
              </div>
            </div>

            {/* I. Bộ chứng từ cơ bản (Áp dụng cho mọi loại hàng hóa) */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-gray-900 uppercase tracking-wide flex items-center gap-1.5">
                  <ShieldCheck size={15} className="text-blue-600" />
                  I. Bộ chứng từ cơ bản (Áp dụng cho mọi loại hàng hóa):
                </span>
                <Tag color="cyan">5 chứng từ bắt buộc</Tag>
              </div>
              <div className="space-y-2">
                {BASIC_CUSTOMS_DOCUMENTS.map((doc, idx) => (
                  <div key={idx} className="p-2.5 bg-blue-50/40 rounded-lg border border-blue-100 text-xs">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 size={15} className="text-blue-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold text-gray-800">{doc.name}</div>
                        <div className="text-[11px] text-gray-600 mt-0.5">{doc.description}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* II. Chứng từ theo từng loại hàng hóa cụ thể */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-gray-900 uppercase tracking-wide flex items-center gap-1.5">
                  <FileText size={15} className="text-purple-600" />
                  II. Chứng từ chuyên ngành đề xuất:
                </span>
                <Tag color="purple">+{activeAnalysis.specializedDocs.length} chứng từ chuyên ngành</Tag>
              </div>
              <div className="space-y-2">
                {activeAnalysis.specializedDocs.map((doc, idx) => (
                  <div key={idx} className="p-2.5 bg-purple-50/50 rounded-lg border border-purple-200 text-xs">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 size={15} className="text-purple-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold text-gray-900">{doc.name}</div>
                        <div className="text-[11px] text-purple-900 mt-0.5 leading-relaxed">{doc.description}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Nút Áp dụng vào đơn hàng */}
            <div className="pt-2 sticky bottom-0 bg-white pb-2">
              <Button 
                type="primary" 
                block 
                size="large"
                className="bg-emerald-600 hover:bg-emerald-700 h-10 font-bold text-xs shadow-md"
                onClick={handleApply}
              >
                Áp dụng danh mục này vào Đơn hàng ({BASIC_CUSTOMS_DOCUMENTS.length + activeAnalysis.specializedDocs.length} chứng từ)
              </Button>
            </div>
          </div>
        )}
      </div>
    </Drawer>
  );
}
