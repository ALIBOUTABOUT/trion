import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  RefreshCw,
  AlertCircle,
  Palette,
  X,
} from 'lucide-react';
import {
  getAllProductsAdmin,
  upsertProduct,
  deleteProduct,
  uploadProductImageWithMeta,
  saveProductImages,
  safelyDeleteUnreferencedStorageObjects,
  upsertVariant,
} from '../../lib/services';
import {
  buildDraftImagesFromProduct,
  getConfiguredProductColors,
  getMainProductImage,
  normalizeColorKey,
  reorderDraftImages,
  setMainDraftImage,
  syncDraftOrdering,
  type ProductImageDraft,
} from '../../lib/product-images';
import { SIZES } from '../../lib/constants';
import { formatPrice, getDiscountInfo } from '../../lib/validation';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';
import { EmptyState } from '../../components/ui/EmptyState';
import { ProductImageManager } from '../../components/admin/ProductImageManager';
import type { Product, ProductVariant } from '../../types';

interface StagedVariant {
  tempId: string;
  color: string;
  color_hex: string;
  size: string;
  stock: number;
}

export function AdminProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);

  // Image Manager Draft State
  const [draftImages, setDraftImages] = useState<ProductImageDraft[]>([]);
  const [explicitMainKey, setExplicitMainKey] = useState<string | null>(null);
  const [pendingDeletedImages, setPendingDeletedImages] = useState<
    Array<{ image_url: string; storage_path?: string | null }>
  >([]);
  const [sessionUploadedImages, setSessionUploadedImages] = useState<
    Array<{ image_url: string; storage_path: string }>
  >([]);

  // Color / Variant Quick Setup inside Product Modal
  const [stagedVariants, setStagedVariants] = useState<StagedVariant[]>([]);
  const [showAddColorForm, setShowAddColorForm] = useState(false);
  const [quickColorName, setQuickColorName] = useState('');
  const [quickColorHex, setQuickColorHex] = useState('#0A0A0A');
  const [quickSizes, setQuickSizes] = useState<string[]>(['S', 'M', 'L', 'XL']);
  const [quickStock, setQuickStock] = useState<number>(10);

  // Async states
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadStatusText, setUploadStatusText] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadProducts = () => {
    setLoading(true);
    getAllProductsAdmin()
      .then(setProducts)
      .catch((err) => setActionError(err.message || 'فشل تحميل المنتجات'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const resetModalState = () => {
    setDraftImages([]);
    setExplicitMainKey(null);
    setPendingDeletedImages([]);
    setSessionUploadedImages([]);
    setStagedVariants([]);
    setQuickColorName('');
    setQuickColorHex('#0A0A0A');
    setQuickSizes(['S', 'M', 'L', 'XL']);
    setQuickStock(10);
    setUploadError(null);
    setUploadStatusText('');
    setActionError(null);
  };

  const handleOpenAdd = () => {
    resetModalState();
    setEditingProduct({
      name: '',
      description: '',
      base_price: 2500,
      old_price: null,
      images: [],
      variants: [],
      is_available: true,
    });
    setShowAddColorForm(true);
    setModalOpen(true);
  };

  const handleOpenEdit = (p: Product) => {
    resetModalState();
    setEditingProduct({ ...p });
    const { drafts, explicitMainKey: initMainKey } = buildDraftImagesFromProduct(p);
    setDraftImages(drafts);
    setExplicitMainKey(initMainKey);
    setShowAddColorForm((p.variants || []).length === 0);
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    if (saving || uploadingImage) return;
    if (sessionUploadedImages.length > 0) {
      // Clean up temporary uploads from this session that were never saved
      void safelyDeleteUnreferencedStorageObjects(sessionUploadedImages);
    }
    setModalOpen(false);
  };

  // Combine persisted variants + staged variants for color selection
  const combinedVariantsForColor = useMemo(() => {
    const existing = editingProduct?.variants || [];
    const stagedAsVariants = stagedVariants.map((sv) => ({
      color: sv.color,
      color_hex: sv.color_hex,
    }));
    return [...existing, ...stagedAsVariants] as ProductVariant[];
  }, [editingProduct?.variants, stagedVariants]);

  const configuredColors = useMemo(
    () => getConfiguredProductColors({ variants: combinedVariantsForColor }),
    [combinedVariantsForColor]
  );

  const handleToggleQuickSize = (sz: string) => {
    setQuickSizes((prev) =>
      prev.includes(sz) ? prev.filter((s) => s !== sz) : [...prev, sz]
    );
  };

  const handleAddQuickColor = () => {
    const trimmed = quickColorName.trim();
    if (!trimmed) {
      setActionError('يرجى إدخال اسم اللون قبل الإضافة');
      return;
    }
    if (quickSizes.length === 0) {
      setActionError('يرجى اختيار مقاس واحد على الأقل للون الجديد');
      return;
    }

    const exists = configuredColors.some(
      (c) => normalizeColorKey(c.color) === normalizeColorKey(trimmed)
    );
    if (exists) {
      setActionError(`اللون "${trimmed}" مضاف بالفعل لهذا المنتج`);
      return;
    }

    setActionError(null);
    const newEntries: StagedVariant[] = quickSizes.map((size) => ({
      tempId: `staged-${Date.now()}-${trimmed}-${size}`,
      color: trimmed,
      color_hex: quickColorHex,
      size,
      stock: Math.max(0, quickStock),
    }));

    setStagedVariants((prev) => [...prev, ...newEntries]);
    setQuickColorName('');
  };

  const handleRemoveStagedColor = (colorName: string) => {
    const targetKey = normalizeColorKey(colorName);
    setStagedVariants((prev) =>
      prev.filter((sv) => normalizeColorKey(sv.color) !== targetKey)
    );
    // Clear any draft image assignments to the removed staged color
    setDraftImages((prev) =>
      prev.map((img) =>
        normalizeColorKey(img.color) === targetKey ? { ...img, color: null } : img
      )
    );
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`هل أنت متأكد من حذف المنتج "${name}" وكل متغيراته وصوره؟`)) return;
    try {
      await deleteProduct(id);
      setProducts((prev) => prev.filter((p) => p.id !== id));
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'فشل حذف المنتج');
    }
  };

  const handleToggleAvailability = async (product: Product) => {
    try {
      await upsertProduct({
        ...product,
        is_available: !product.is_available,
      });
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, is_available: !product.is_available } : p))
      );
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'فشل تغيير حالة المنتج');
    }
  };

  // ── Image Manager Handlers ─────────────────────────────────────────────────
  const handleFileUpload = async (filesInput: FileList | File[]) => {
    const files = Array.from(filesInput);
    if (files.length === 0 || !editingProduct) return;

    setUploadingImage(true);
    setUploadError(null);

    const newDrafts: ProductImageDraft[] = [];
    const newUploads: Array<{ image_url: string; storage_path: string }> = [];
    const errors: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadStatusText(`جاري رفع ${i + 1} من ${files.length}...`);
      try {
        const { image_url, storage_path } = await uploadProductImageWithMeta(file);
        newDrafts.push({
          clientKey: `upload-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          image_url,
          storage_path: storage_path || null,
          color: null,
          sort_order: 0,
          is_main: false,
        });
        if (storage_path) {
          newUploads.push({ image_url, storage_path });
        }
      } catch (err: unknown) {
        errors.push(err instanceof Error ? err.message : `فشل رفع "${file.name}"`);
      }
    }

    if (newDrafts.length > 0) {
      setDraftImages((prev) => {
        const synced = syncDraftOrdering([...prev, ...newDrafts], explicitMainKey);
        setExplicitMainKey(synced.explicitMainKey);
        return synced.drafts;
      });
      setSessionUploadedImages((prev) => [...prev, ...newUploads]);
    }

    if (errors.length > 0) {
      setUploadError(errors.join(' | '));
    }

    setUploadingImage(false);
    setUploadStatusText('');
  };

  const handleAddImageUrl = (url: string) => {
    const newDraft: ProductImageDraft = {
      clientKey: `url-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      image_url: url,
      storage_path: null,
      color: null,
      sort_order: 0,
      is_main: false,
    };

    setDraftImages((prev) => {
      const synced = syncDraftOrdering([...prev, newDraft], explicitMainKey);
      setExplicitMainKey(synced.explicitMainKey);
      return synced.drafts;
    });
  };

  const handleChangeImageColor = (index: number, color: string | null) => {
    setDraftImages((prev) =>
      prev.map((img, i) => (i === index ? { ...img, color } : img))
    );
  };

  const handleMoveImage = (fromIndex: number, toIndex: number) => {
    const synced = reorderDraftImages(draftImages, fromIndex, toIndex, explicitMainKey);
    setDraftImages(synced.drafts);
    setExplicitMainKey(synced.explicitMainKey);
  };

  const handleSetMainImage = (index: number) => {
    const synced = setMainDraftImage(draftImages, index);
    setDraftImages(synced.drafts);
    setExplicitMainKey(synced.explicitMainKey);
  };

  const handleRemoveImage = (index: number) => {
    const target = draftImages[index];
    if (!target) return;

    const remaining = draftImages.filter((_, i) => i !== index);
    const nextExplicit = target.clientKey === explicitMainKey ? null : explicitMainKey;
    const synced = syncDraftOrdering(remaining, nextExplicit);
    setDraftImages(synced.drafts);
    setExplicitMainKey(synced.explicitMainKey);

    if (target.id) {
      // Existing DB image: defer storage deletion until Save succeeds
      setPendingDeletedImages((prev) => [
        ...prev,
        { image_url: target.image_url, storage_path: target.storage_path },
      ]);
    } else if (target.storage_path) {
      // Uploaded during this unsaved session: delete immediately if unused
      setSessionUploadedImages((prev) =>
        prev.filter((u) => u.storage_path !== target.storage_path)
      );
      void safelyDeleteUnreferencedStorageObjects([
        { image_url: target.image_url, storage_path: target.storage_path },
      ]);
    }
  };

  // ── Save Product + Variants + Ordered Color Images ─────────────────────────
  const handleSaveProduct = async () => {
    if (!editingProduct) return;
    if (!editingProduct.name?.trim()) {
      setActionError('اسم المنتج مطلوب');
      return;
    }
    if (!editingProduct.base_price || editingProduct.base_price <= 0) {
      setActionError('يرجى تحديد سعر صالح للمنتج');
      return;
    }
    if (
      typeof editingProduct.old_price === 'number' &&
      editingProduct.old_price > 0 &&
      editingProduct.old_price <= editingProduct.base_price
    ) {
      setActionError('السعر القديم قبل الصولد يجب أن يكون أكبر من سعر البيع الحالي (أو اتركه فارغاً لإلغاء الصولد)');
      return;
    }

    setSaving(true);
    setActionError(null);

    try {
      const orderedUrls = draftImages.map((img) => img.image_url);

      // 1. Save base product
      const savedProduct = await upsertProduct({
        ...editingProduct,
        images: orderedUrls,
      });

      // Ensure retries update the same product rather than creating duplicates
      setEditingProduct((prev) => (prev ? { ...prev, id: savedProduct.id } : prev));

      // 2. Save any newly added product variants (colors/sizes)
      const createdVariants: ProductVariant[] = [];
      const remainingStaged = [...stagedVariants];
      for (const sv of stagedVariants) {
        const created = await upsertVariant({
          product_id: savedProduct.id,
          color: sv.color,
          color_hex: sv.color_hex,
          size: sv.size,
          stock: sv.stock,
          price_adjustment: 0,
        });
        createdVariants.push(created);
        const idx = remainingStaged.findIndex((r) => r.tempId === sv.tempId);
        if (idx >= 0) remainingStaged.splice(idx, 1);
      }
      if (createdVariants.length > 0) {
        setStagedVariants(remainingStaged);
        setEditingProduct((prev) =>
          prev
            ? { ...prev, variants: [...(prev.variants || []), ...createdVariants] }
            : prev
        );
      }

      // 3. Atomically save product_images (sort_order, color assignments, is_main)
      const savedImages = await saveProductImages(
        savedProduct.id,
        draftImages.map((img) => ({
          id: img.id,
          image_url: img.image_url,
          storage_path: img.storage_path,
          color: img.color,
          is_main: img.is_main,
        }))
      );

      // 4. Clean up deleted storage objects safely (only if no other product uses them)
      if (pendingDeletedImages.length > 0) {
        void safelyDeleteUnreferencedStorageObjects(pendingDeletedImages);
      }

      // Clear session trackers so closing modal won't remove saved uploads
      setSessionUploadedImages([]);
      setPendingDeletedImages([]);
      setStagedVariants([]);

      const finalProduct: Product = {
        ...savedProduct,
        images: orderedUrls,
        product_images: savedImages,
        variants: [...(editingProduct.variants || []), ...createdVariants],
      };

      setProducts((prev) => {
        const index = prev.findIndex((p) => p.id === finalProduct.id);
        if (index >= 0) {
          const updated = [...prev];
          updated[index] = finalProduct;
          return updated;
        }
        return [finalProduct, ...prev];
      });

      setModalOpen(false);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'فشل حفظ المنتج');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#262626]">
        <div>
          <h1 className="text-2xl font-black text-white font-arabic">إدارة المنتجات</h1>
          <p className="text-gray-400 text-xs font-arabic mt-1">
            إضافة وتعديل ملابس العلامة، الأسعار، الألوان، صور كل لون وترتيب المعرض
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={loadProducts}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs text-gray-400 hover:text-white bg-[#1A1A1A] border border-[#262626] transition-colors font-arabic"
          >
            <RefreshCw size={13} />
            <span>تحديث</span>
          </button>
          <Button onClick={handleOpenAdd} size="sm">
            <Plus size={15} />
            <span className="font-arabic">إضافة منتج جديد</span>
          </Button>
        </div>
      </div>

      {loading ? (
        <LoadingSpinner text="جاري تحميل المنتجات..." />
      ) : products.length === 0 ? (
        <EmptyState
          title="لا توجد منتجات مسجلة في المتجر"
          description="أضف منتجك الأول الآن لتتمكن من عرضه للزبائن"
          action={
            <Button onClick={handleOpenAdd} size="sm">
              <Plus size={15} />
              <span className="font-arabic">إضافة منتج</span>
            </Button>
          }
        />
      ) : (
        <div className="bg-[#1A1A1A] border border-[#262626] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-[#111111] border-b border-[#262626]">
                <tr>
                  <th className="px-4 py-3.5 text-xs font-bold text-gray-400 font-arabic">المنتج والصورة الرئيسية</th>
                  <th className="px-4 py-3.5 text-xs font-bold text-gray-400 font-arabic">السعر / الصولد</th>
                  <th className="px-4 py-3.5 text-xs font-bold text-gray-400 font-arabic">الألوان والصور</th>
                  <th className="px-4 py-3.5 text-xs font-bold text-gray-400 font-arabic">إجمالي المخزون</th>
                  <th className="px-4 py-3.5 text-xs font-bold text-gray-400 font-arabic">الحالة</th>
                  <th className="px-4 py-3.5 text-xs font-bold text-gray-400 font-arabic text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262626]">
                {products.map((product) => {
                  const totalStock = (product.variants || []).reduce((acc, v) => acc + v.stock, 0);
                  const mainImg = getMainProductImage(product);
                  const colorCount = getConfiguredProductColors(product).length;
                  const imgCount = product.product_images?.length || product.images?.length || 0;
                  const discount = getDiscountInfo(product.base_price, product.old_price);

                  return (
                    <tr key={product.id} className="hover:bg-[#141414] transition-colors">
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          {mainImg ? (
                            <img
                              src={mainImg}
                              alt={product.name}
                              className="w-12 h-14 object-cover bg-[#111111] border border-[#262626] flex-shrink-0"
                            />
                          ) : (
                            <div className="w-12 h-14 bg-[#111111] border border-[#262626] flex items-center justify-center text-gray-600 flex-shrink-0">
                              <ImageIcon size={16} />
                            </div>
                          )}
                          <div>
                            <p className="text-sm font-bold text-white font-arabic">{product.name}</p>
                            <p className="text-[11px] text-gray-500 font-arabic line-clamp-1 max-w-xs">
                              {product.description}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap text-sm font-bold text-white font-arabic">
                        <div>{formatPrice(product.base_price)}</div>
                        {discount.hasDiscount && discount.oldPrice !== null && (
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[11px] text-gray-500 line-through font-normal">
                              {formatPrice(discount.oldPrice)}
                            </span>
                            <span className="text-[10px] bg-red-600/20 text-red-400 border border-red-500/30 px-1.5 py-0.2">
                              صولد -{discount.percentage}%
                            </span>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap text-xs text-gray-400 font-arabic">
                        <div>{colorCount} ألوان ({product.variants?.length || 0} متغيرات)</div>
                        <div className="text-[11px] text-gray-500 mt-0.5">{imgCount} صور في المعرض</div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap text-xs font-arabic">
                        <span
                          className={`font-bold ${
                            totalStock === 0
                              ? 'text-red-400'
                              : totalStock < 5
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                          }`}
                        >
                          {totalStock} قطعة
                        </span>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-xs font-medium ${
                            product.is_available
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : 'bg-gray-500/10 text-gray-400 border border-gray-500/20'
                          } font-arabic`}
                        >
                          {product.is_available ? 'معروض للبيع' : 'مخفي من المتجر'}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => handleToggleAvailability(product)}
                            className={`p-2 border transition-colors ${
                              product.is_available
                                ? 'border-[#333] text-gray-400 hover:text-white hover:border-gray-400'
                                : 'border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10'
                            }`}
                            title={product.is_available ? 'إخفاء من المتجر' : 'إظهار في المتجر'}
                          >
                            {product.is_available ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>

                          <button
                            onClick={() => handleOpenEdit(product)}
                            className="p-2 border border-[#333] text-gray-400 hover:text-white hover:border-gray-400 transition-colors"
                            title="تعديل المنتج والصور"
                          >
                            <Pencil size={14} />
                          </button>

                          <button
                            onClick={() => handleDelete(product.id, product.name)}
                            className="p-2 border border-[#333] text-gray-500 hover:text-red-400 hover:border-red-500/30 transition-colors"
                            title="حذف المنتج"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={handleCloseModal}
        title={editingProduct?.id ? 'تعديل بيانات المنتج والصور' : 'إضافة منتج جديد لـ TRION'}
        size="xl"
      >
        {editingProduct && (
          <div className="space-y-5" dir="rtl">
            {actionError && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-arabic flex items-center gap-2">
                <AlertCircle size={15} className="flex-shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            <Input
              label="اسم المنتج *"
              value={editingProduct.name || ''}
              onChange={(e) => setEditingProduct((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="مثال: هودي TRION كلاسيك"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="السعر الحالي / سعر البيع (DA) *"
                type="number"
                value={editingProduct.base_price || 0}
                onChange={(e) =>
                  setEditingProduct((prev) => ({
                    ...prev,
                    base_price: parseFloat(e.target.value) || 0,
                  }))
                }
                placeholder="2800"
                hint="هذا هو السعر النهائي الذي سيشتري به الزبون"
              />

              <div>
                <Input
                  label="السعر القديم قبل الصولد (DA - اختياري)"
                  type="number"
                  value={editingProduct.old_price ?? ''}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setEditingProduct((prev) => ({
                      ...prev,
                      old_price: Number.isFinite(val) && val > 0 ? val : null,
                    }));
                  }}
                  placeholder="مثال: 3000 (اتركه فارغاً بدون صولد)"
                  hint="يُعرض مشطوباً بجانب السعر الحالي عند تفعيل الصولد"
                />
              </div>
            </div>

            {/* Live Solde Preview */}
            {(() => {
              const current = editingProduct.base_price || 0;
              const old = editingProduct.old_price ?? null;
              const info = getDiscountInfo(current, old);

              if (old && old > 0 && old <= current) {
                return (
                  <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-arabic">
                    ملاحظة: السعر القديم ({formatPrice(old)}) يجب أن يكون أكبر من سعر البيع الحالي ({formatPrice(current)}) حتى يظهر الصولد.
                  </div>
                );
              }

              if (info.hasDiscount && info.oldPrice !== null) {
                return (
                  <div className="p-3 bg-[#111111] border border-red-500/30 flex flex-wrap items-center justify-between gap-2 text-xs font-arabic">
                    <div className="flex items-center gap-2.5">
                      <span className="bg-red-600 text-white font-bold px-2 py-0.5 text-[11px]">
                        صولد -{info.percentage}%
                      </span>
                      <span className="text-gray-400">سيظهر للزبائن:</span>
                      <span className="text-gray-500 line-through">{formatPrice(info.oldPrice)}</span>
                      <span className="text-white font-bold text-sm">{formatPrice(current)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingProduct((prev) => ({ ...prev, old_price: null }))}
                      className="text-gray-400 hover:text-red-400 underline text-[11px]"
                    >
                      إلغاء الصولد
                    </button>
                  </div>
                );
              }
              return null;
            })()}

            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5 font-arabic">
                وصف المنتج *
              </label>
              <textarea
                value={editingProduct.description || ''}
                onChange={(e) => setEditingProduct((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="تفاصيل القماش، الجودة، القصّة..."
                rows={2}
                className="input-field resize-none text-xs"
              />
            </div>

            {/* Product Colors Setup */}
            <div className="p-4 bg-[#111111] border border-[#262626] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-white font-arabic flex items-center gap-2">
                    <Palette size={15} />
                    <span>ألوان المنتج المتاحة ({configuredColors.length})</span>
                  </h3>
                  <p className="text-[11px] text-gray-500 font-arabic mt-0.5">
                    الألوان المضافة هنا تظهر تلقائياً في قائمة &quot;تعيين اللون&quot; لكل صورة
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddColorForm((s) => !s)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#1A1A1A] border border-[#333] text-white hover:border-white transition-colors font-arabic"
                >
                  <Plus size={13} />
                  <span>{showAddColorForm ? 'إخفاء الإضافة' : 'إضافة لون'}</span>
                </button>
              </div>

              {/* Configured Color Chips */}
              {configuredColors.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {configuredColors.map((c) => {
                    const isStagedOnly = stagedVariants.some(
                      (sv) => normalizeColorKey(sv.color) === normalizeColorKey(c.color)
                    );
                    return (
                      <div
                        key={c.color}
                        className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#1A1A1A] border border-[#333] text-xs font-arabic text-white"
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-gray-500 flex-shrink-0"
                          style={{ backgroundColor: c.color_hex }}
                        />
                        <span className="font-semibold">{c.color}</span>
                        <span className="text-[10px] text-gray-400">
                          ({c.variantCount} مقاسات)
                        </span>
                        {isStagedOnly && (
                          <button
                            type="button"
                            onClick={() => handleRemoveStagedColor(c.color)}
                            className="text-gray-500 hover:text-red-400 mr-1"
                            title="إزالة اللون المضاف قبل الحفظ"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Quick Add Color Form */}
              {showAddColorForm && (
                <div className="p-3 bg-[#161616] border border-[#2B2B2B] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] text-gray-400 block mb-1 font-arabic">
                        اسم اللون *
                      </label>
                      <input
                        type="text"
                        value={quickColorName}
                        onChange={(e) => setQuickColorName(e.target.value)}
                        placeholder="مثال: أسود، رمادي، أبيض"
                        className="w-full bg-[#111111] border border-[#333] text-white text-xs px-3 py-2 font-arabic focus:outline-none focus:border-white"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-gray-400 block mb-1 font-arabic">
                        درجة اللون (HEX)
                      </label>
                      <div className="flex items-center gap-2 bg-[#111111] border border-[#333] px-2 py-1.5">
                        <input
                          type="color"
                          value={quickColorHex}
                          onChange={(e) => setQuickColorHex(e.target.value)}
                          className="w-6 h-5 border-0 bg-transparent cursor-pointer"
                        />
                        <span className="text-xs font-mono text-gray-300">{quickColorHex}</span>
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] text-gray-400 block mb-1 font-arabic">
                        المخزون الافتراضي لكل مقاس
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={quickStock}
                        onChange={(e) => setQuickStock(parseInt(e.target.value, 10) || 0)}
                        className="w-full bg-[#111111] border border-[#333] text-white text-xs px-3 py-2 font-mono focus:outline-none focus:border-white"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-gray-400 font-arabic ml-1">المقاسات:</span>
                      {SIZES.map((sz) => {
                        const checked = quickSizes.includes(sz);
                        return (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => handleToggleQuickSize(sz)}
                            className={`px-2 py-1 text-[11px] font-mono border transition-colors ${
                              checked
                                ? 'bg-white text-black border-white font-bold'
                                : 'bg-[#111111] text-gray-400 border-[#333] hover:border-gray-500'
                            }`}
                          >
                            {sz}
                          </button>
                        );
                      })}
                    </div>

                    <Button type="button" size="sm" variant="secondary" onClick={handleAddQuickColor}>
                      <Plus size={14} />
                      <span className="font-arabic">إضافة اللون للقائمة</span>
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Product Images Color & Order Manager */}
            <ProductImageManager
              images={draftImages}
              configuredColors={configuredColors}
              uploading={uploadingImage}
              uploadStatusText={uploadStatusText}
              uploadError={uploadError}
              onUploadFiles={handleFileUpload}
              onAddUrl={handleAddImageUrl}
              onChangeColor={handleChangeImageColor}
              onMoveImage={handleMoveImage}
              onSetMain={handleSetMainImage}
              onRemoveImage={handleRemoveImage}
            />

            {/* Availability Checkbox */}
            <div className="flex items-center gap-3 p-3 bg-[#111111] border border-[#262626]">
              <input
                type="checkbox"
                id="is_available_chk"
                checked={editingProduct.is_available ?? true}
                onChange={(e) =>
                  setEditingProduct((prev) => ({ ...prev, is_available: e.target.checked }))
                }
                className="w-4 h-4 cursor-pointer accent-white"
              />
              <label htmlFor="is_available_chk" className="text-xs text-gray-200 font-arabic cursor-pointer">
                عرض هذا المنتج في واجهة المتجر للزبائن (متاح للشراء)
              </label>
            </div>

            {/* Actions */}
            {actionError && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-arabic flex items-center gap-2">
                <AlertCircle size={15} className="flex-shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-3 border-t border-[#262626]">
              <Button variant="secondary" onClick={handleCloseModal} disabled={saving || uploadingImage} size="sm">
                إلغاء
              </Button>
              <Button onClick={handleSaveProduct} loading={saving} disabled={uploadingImage} size="sm">
                {editingProduct.id ? 'حفظ التعديلات' : 'إضافة المنتج'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
