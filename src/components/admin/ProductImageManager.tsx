import React, { useState } from 'react';
import {
  GripVertical,
  ArrowUp,
  ArrowDown,
  Star,
  Trash2,
  Image as ImageIcon,
  ImageOff,
  AlertTriangle,
  AlertCircle,
  Upload,
  Plus,
} from 'lucide-react';
import { Button } from '../ui/Button';
import {
  normalizeColorKey,
  type ProductColorOption,
  type ProductImageDraft,
} from '../../lib/product-images';

interface ProductImageManagerProps {
  images: ProductImageDraft[];
  configuredColors: ProductColorOption[];
  uploading: boolean;
  uploadStatusText?: string;
  uploadError: string | null;
  onUploadFiles: (files: FileList | File[]) => void;
  onAddUrl: (url: string) => void;
  onChangeColor: (index: number, color: string | null) => void;
  onMoveImage: (fromIndex: number, toIndex: number) => void;
  onSetMain: (index: number) => void;
  onRemoveImage: (index: number) => void;
}

export function ProductImageManager({
  images,
  configuredColors,
  uploading,
  uploadStatusText,
  uploadError,
  onUploadFiles,
  onAddUrl,
  onChangeColor,
  onMoveImage,
  onSetMain,
  onRemoveImage,
}: ProductImageManagerProps) {
  const [newUrl, setNewUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const colorMap = new Map(
    configuredColors.map((c) => [normalizeColorKey(c.color), c])
  );

  const unassignedCount = images.filter((img) => !img.color).length;

  const handleAddUrlClick = () => {
    const trimmed = newUrl.trim();
    if (!trimmed) return;

    const isValid =
      trimmed.startsWith('https://') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('/');

    if (!isValid) {
      setUrlError('يرجى إدخال رابط صورة صالح يبدأ بـ https:// أو http://');
      return;
    }

    setUrlError(null);
    onAddUrl(trimmed);
    setNewUrl('');
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onUploadFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, dropIndex: number) => {
    e.preventDefault();
    const from = dragIndex !== null ? dragIndex : Number(e.dataTransfer.getData('text/plain'));
    if (!Number.isNaN(from) && from !== dropIndex) {
      onMoveImage(from, dropIndex);
    }
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  return (
    <div className="p-4 bg-[#111111] border border-[#262626] space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#222]">
        <div>
          <h3 className="text-xs font-bold text-white font-arabic flex items-center gap-2">
            <ImageIcon size={15} />
            <span>ترتيب الصور وتعيين الألوان ({images.length})</span>
          </h3>
          <p className="text-[11px] text-gray-500 font-arabic mt-0.5">
            اسحب الصور لإعادة الترتيب أو استخدم الأسهم. الصورة الأولى هي الرئيسية افتراضياً ما لم تحدد غيرها.
          </p>
        </div>

        {images.length > 0 && unassignedCount > 0 && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[11px] font-arabic self-start">
            <AlertTriangle size={12} />
            <span>
              {unassignedCount} {unassignedCount === 1 ? 'صورة بدون لون' : 'صور بدون لون'}
            </span>
          </span>
        )}
      </div>

      {/* Warning if product has no colors configured yet */}
      {configuredColors.length === 0 && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs font-arabic flex items-start gap-2">
          <AlertTriangle size={15} className="flex-shrink-0 mt-0.5" />
          <span>
            لم يتم إعداد أي ألوان لهذا المنتج بعد. أضف الألوان في قسم &quot;ألوان المنتج المتاحة&quot; أعلاه لتتمكن من ربط كل صورة بلون محدد.
          </span>
        </div>
      )}

      {/* Upload Controls */}
      <div className="space-y-3">
        <label
          className={`flex flex-col sm:flex-row items-center justify-center gap-2.5 p-4 border-2 border-dashed transition-colors cursor-pointer ${
            uploading
              ? 'border-gray-600 bg-[#161616] opacity-70 cursor-wait'
              : 'border-[#333] hover:border-white bg-[#151515]'
          }`}
        >
          <Upload size={18} className="text-gray-300" />
          <div className="text-center sm:text-right">
            <span className="block text-xs font-bold text-white font-arabic">
              {uploading
                ? uploadStatusText || 'جاري رفع الصور إلى Supabase Storage...'
                : 'انقر هنا لرفع صورة أو عدة صور من جهازك'}
            </span>
            <span className="block text-[11px] text-gray-500 font-arabic mt-0.5">
              يدعم اختيار أكثر من صورة دفعة واحدة (JPG, PNG, WEBP — بحد أقصى 5MB للصورة)
            </span>
          </div>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={handleFileInputChange}
            disabled={uploading}
            className="hidden"
          />
        </label>

        {uploadError && (
          <div className="p-2.5 bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-arabic flex items-center gap-2">
            <AlertCircle size={14} className="flex-shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        {/* Add by Direct URL */}
        <div className="space-y-1">
          <div className="flex gap-2">
            <input
              type="url"
              value={newUrl}
              onChange={(e) => {
                setNewUrl(e.target.value);
                if (urlError) setUrlError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddUrlClick();
                }
              }}
              placeholder="أو أضف رابط صورة مباشر (https://...)..."
              className="flex-1 bg-[#1A1A1A] border border-[#333] text-white text-xs px-3 py-2 focus:outline-none focus:border-white font-mono"
            />
            <Button type="button" variant="secondary" size="sm" onClick={handleAddUrlClick}>
              <Plus size={14} />
              <span className="font-arabic">إضافة رابط</span>
            </Button>
          </div>
          {urlError && (
            <p className="text-[11px] text-red-400 font-arabic">{urlError}</p>
          )}
        </div>
      </div>

      {/* Ordered Gallery List */}
      {images.length === 0 ? (
        <div className="py-8 text-center border border-[#222] bg-[#0D0D0D]">
          <ImageIcon size={28} className="text-gray-700 mx-auto mb-2" />
          <p className="text-xs text-gray-400 font-arabic">لا توجد صور لهذا المنتج بعد</p>
          <p className="text-[11px] text-gray-600 font-arabic mt-1">
            ارفع الصور أولاً ثم عيّن لون كل صورة وتحكم في ترتيبها
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {images.map((img, index) => {
            const matchedColor = img.color
              ? colorMap.get(normalizeColorKey(img.color))
              : undefined;
            const isUnassigned = !img.color;
            const isOrphanedColor = Boolean(img.color && !matchedColor);
            const isDragged = dragIndex === index;
            const isDropTarget = dragOverIndex === index && dragIndex !== index;
            const isBroken = brokenImages[img.clientKey];

            return (
              <div
                key={img.clientKey}
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={(e) => handleDragOver(e, index)}
                onDrop={(e) => handleDrop(e, index)}
                onDragEnd={handleDragEnd}
                className={`p-3 bg-[#171717] border transition-colors flex flex-col sm:flex-row sm:items-center gap-3 ${
                  isDropTarget
                    ? 'border-white bg-[#202020]'
                    : img.is_main
                    ? 'border-emerald-500/40'
                    : isUnassigned
                    ? 'border-amber-500/35'
                    : 'border-[#2B2B2B]'
                } ${isDragged ? 'opacity-50' : 'opacity-100'}`}
              >
                {/* Order Controls + Drag Handle */}
                <div className="flex sm:flex-col items-center justify-between sm:justify-center gap-1.5 flex-shrink-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="cursor-grab active:cursor-grabbing text-gray-500 hover:text-white p-1"
                      title="اسحب لإعادة الترتيب"
                    >
                      <GripVertical size={16} />
                    </span>
                    <span className="w-6 h-6 bg-[#0A0A0A] border border-[#333] text-xs font-mono font-bold text-white flex items-center justify-center">
                      {index + 1}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onMoveImage(index, index - 1)}
                      disabled={index === 0}
                      className="p-1 bg-[#0F0F0F] border border-[#333] text-gray-400 hover:text-white hover:border-white disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                      title="تحريك للأعلى"
                      aria-label="تحريك الصورة للأعلى"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveImage(index, index + 1)}
                      disabled={index === images.length - 1}
                      className="p-1 bg-[#0F0F0F] border border-[#333] text-gray-400 hover:text-white hover:border-white disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                      title="تحريك للأسفل"
                      aria-label="تحريك الصورة للأسفل"
                    >
                      <ArrowDown size={13} />
                    </button>
                  </div>
                </div>

                {/* Preview Thumbnail */}
                <div className="relative w-16 h-20 flex-shrink-0 bg-[#0A0A0A] border border-[#333] overflow-hidden">
                  {isBroken ? (
                    <div className="w-full h-full flex flex-col items-center justify-center text-gray-600">
                      <ImageOff size={18} />
                    </div>
                  ) : (
                    <img
                      src={img.image_url}
                      alt={`صورة المنتج ${index + 1}`}
                      onError={() =>
                        setBrokenImages((prev) => ({ ...prev, [img.clientKey]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  )}
                  {img.is_main && (
                    <span className="absolute bottom-0 inset-x-0 bg-emerald-600/95 text-white text-[9px] font-bold text-center py-0.5 font-arabic">
                      الصورة الرئيسية
                    </span>
                  )}
                </div>

                {/* Color Assignment Selector & Status */}
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor={`color-sel-${img.clientKey}`}
                      className="text-[11px] font-bold text-gray-300 font-arabic"
                    >
                      {img.color ? 'تغيير اللون:' : 'تعيين اللون:'}
                    </label>

                    {matchedColor ? (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-[#0F0F0F] border border-[#333] text-[11px] text-white font-arabic">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-gray-500 inline-block"
                          style={{ backgroundColor: matchedColor.color_hex }}
                        />
                        <span>{matchedColor.color}</span>
                      </span>
                    ) : isOrphanedColor ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-500/10 border border-red-500/30 text-red-400 text-[10px] font-arabic">
                        <AlertTriangle size={11} />
                        <span>لون غير موجود في المتغيرات: {img.color}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold font-arabic">
                        <AlertTriangle size={11} />
                        <span>لم يتم تعيين لون</span>
                      </span>
                    )}
                  </div>

                  <select
                    id={`color-sel-${img.clientKey}`}
                    value={img.color || ''}
                    onChange={(e) => onChangeColor(index, e.target.value || null)}
                    className={`w-full bg-[#111111] border text-white text-xs px-3 py-2 focus:outline-none font-arabic ${
                      isUnassigned
                        ? 'border-amber-500/50 focus:border-amber-400'
                        : 'border-[#333] focus:border-white'
                    }`}
                  >
                    <option value="">— غير معيّنة للون (صورة عامة للمنتج) —</option>
                    {configuredColors.map((c) => (
                      <option key={c.color} value={c.color}>
                        {c.color}
                      </option>
                    ))}
                    {isOrphanedColor && img.color && (
                      <option value={img.color}>
                        {img.color} (غير مرتبط بمتغير حالياً)
                      </option>
                    )}
                  </select>
                </div>

                {/* Actions: Main Image + Delete */}
                <div className="flex sm:flex-col items-center sm:items-end justify-end gap-2 flex-shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#262626]">
                  <button
                    type="button"
                    onClick={() => onSetMain(index)}
                    disabled={img.is_main}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-arabic border transition-colors ${
                      img.is_main
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-bold cursor-default'
                        : 'bg-[#111111] border-[#333] text-gray-300 hover:text-white hover:border-white'
                    }`}
                    title={img.is_main ? 'هذه هي الصورة الرئيسية للمنتج' : 'تعيين كصورة رئيسية'}
                  >
                    <Star size={12} className={img.is_main ? 'fill-emerald-400 text-emerald-400' : ''} />
                    <span>{img.is_main ? 'الصورة الرئيسية' : 'اجعلها الرئيسية'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRemoveImage(index)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-arabic border border-[#333] text-gray-400 hover:text-red-400 hover:border-red-500/40 bg-[#111111] transition-colors"
                    title="حذف الصورة"
                  >
                    <Trash2 size={12} />
                    <span>حذف الصورة</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
