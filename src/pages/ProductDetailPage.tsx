import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Zap,
  Image as ImageIcon,
} from 'lucide-react';
import { getProductById } from '../lib/services';
import {
  getMainProductImage,
  getProductGalleryForColor,
  normalizeColorKey,
  normalizeProductImages,
} from '../lib/product-images';
import { useCartContext } from '../context/CartContext';
import { formatPrice, getDiscountInfo } from '../lib/validation';
import { Button } from '../components/ui/Button';
import { LoadingSpinner } from '../components/ui/LoadingSpinner';
import type { Product, ProductVariant } from '../types';

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { setDirectItem } = useCartContext();

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [imageIndex, setImageIndex] = useState(0);
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setSelectedColor(null);
    setSelectedSize(null);
    setImageIndex(0);
    setQuantity(1);
    setBrokenImages({});

    getProductById(id)
      .then((p) => {
        setProduct(p);
        if (!p) return;

        const variants = p.variants || [];
        let initialColor: string | null = null;

        if (variants.length > 0) {
          const allImgs = normalizeProductImages(p);
          const mainImg = allImgs.find((img) => img.is_main);

          // Prefer main image's color if that color is configured & in stock
          if (mainImg?.color) {
            const matchingInStock = variants.find(
              (v) =>
                normalizeColorKey(v.color) === normalizeColorKey(mainImg.color) &&
                v.stock > 0
            );
            if (matchingInStock) {
              initialColor = matchingInStock.color;
            }
          }

          if (!initialColor) {
            const firstAvail = variants.find((v) => v.stock > 0);
            initialColor = firstAvail ? firstAvail.color : variants[0].color;
          }

          setSelectedColor(initialColor);

          // Ensure initial displayed image matches the main product image if present in initial gallery
          if (mainImg) {
            const { images: initialGallery } = getProductGalleryForColor(p, initialColor);
            const mainIdx = initialGallery.findIndex((img) => img.id === mainImg.id);
            setImageIndex(mainIdx >= 0 ? mainIdx : 0);
          }
        } else {
          const allImgs = normalizeProductImages(p);
          const mainIdx = allImgs.findIndex((img) => img.is_main);
          setImageIndex(mainIdx >= 0 ? mainIdx : 0);
        }
      })
      .catch(() => navigate('/products'))
      .finally(() => setLoading(false));
  }, [id, navigate]);

  if (loading) {
    return (
      <div className="pt-24 min-h-screen">
        <LoadingSpinner text="جاري التحميل..." />
      </div>
    );
  }
  if (!product) return null;

  // Unique colors from variants
  const colors = product.variants
    ? [...new Map(product.variants.map((v) => [v.color, v])).values()]
    : [];

  // Available sizes for selected color
  const availableSizes = product.variants
    ? product.variants.filter((v) => v.color === selectedColor)
    : [];

  // Selected variant
  const selectedVariant: ProductVariant | undefined = product.variants?.find(
    (v) => v.color === selectedColor && v.size === selectedSize
  );

  const inStock = selectedVariant ? selectedVariant.stock > 0 : false;
  const maxQty = selectedVariant?.stock ?? 1;
  const priceAdj = selectedVariant?.price_adjustment ?? 0;
  const finalPrice = product.base_price + priceAdj;
  const adjustedOldPrice =
    typeof product.old_price === 'number' && product.old_price > 0
      ? product.old_price + priceAdj
      : null;
  const discount = getDiscountInfo(finalPrice, adjustedOldPrice);

  // Synchronized color-specific or fallback gallery in saved display order
  const {
    images: galleryImages,
    isFallback: isUsingFallbackGallery,
  } = getProductGalleryForColor(product, selectedColor);

  const safeImageIndex =
    galleryImages.length > 0 ? Math.min(imageIndex, galleryImages.length - 1) : 0;
  const currentImage = galleryImages[safeImageIndex];
  const isCurrentBroken = currentImage ? Boolean(brokenImages[currentImage.image_url]) : true;

  const handleSelectColor = (color: string) => {
    const nextGallery = getProductGalleryForColor(product, color);
    setSelectedColor(color);
    setSelectedSize(null);
    setQuantity(1);
    if (nextGallery.usingColorSpecific || !isUsingFallbackGallery) {
      setImageIndex(0);
    }
  };

  const handleSelectSize = (variant: ProductVariant) => {
    setSelectedSize(variant.size);
    setQuantity((q) => Math.max(1, Math.min(q, Math.max(1, variant.stock))));
  };

  const handleBuyNow = () => {
    if (!selectedVariant || !inStock) return;
    const productImage = galleryImages[0]?.image_url || getMainProductImage(product);
    setDirectItem({
      product_id: product.id,
      variant_id: selectedVariant.id,
      product_name: product.name,
      product_image: productImage,
      color: selectedColor!,
      color_hex: selectedVariant.color_hex,
      size: selectedSize!,
      quantity,
      unit_price: finalPrice,
    });
    navigate('/checkout');
  };

  return (
    <div className="pt-20 pb-20 min-h-screen" dir="rtl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        {/* Breadcrumb */}
        <nav className="py-6 flex items-center gap-2 text-sm text-gray-500">
          <button
            onClick={() => navigate('/products')}
            className="hover:text-white transition-colors font-arabic"
          >
            المنتجات
          </button>
          <ChevronLeft size={14} />
          <span className="text-white font-arabic truncate max-w-xs">{product.name}</span>
        </nav>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-10 lg:gap-16">
          {/* Image Gallery */}
          <div>
            <div className="relative aspect-[4/5] overflow-hidden bg-[#1A1A1A]">
              {currentImage && !isCurrentBroken ? (
                <img
                  key={currentImage.image_url}
                  src={currentImage.image_url}
                  alt={selectedColor ? `${product.name} - ${selectedColor}` : product.name}
                  onError={() =>
                    setBrokenImages((prev) => ({ ...prev, [currentImage.image_url]: true }))
                  }
                  className="w-full h-full object-cover transition-opacity duration-300"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-gray-600">
                  <ImageIcon size={48} />
                  <p className="text-xs font-arabic text-gray-500 mt-3">
                    الصورة غير متوفرة حالياً
                  </p>
                </div>
              )}

              {selectedColor && isUsingFallbackGallery && galleryImages.length > 0 && (
                <span className="absolute top-3 right-3 bg-black/75 border border-[#333] text-gray-300 text-[11px] px-2.5 py-1 font-arabic">
                  صورة عامة للمنتج
                </span>
              )}

              {galleryImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setImageIndex((i) => (i > 0 ? i - 1 : galleryImages.length - 1))
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 bg-black/60 flex items-center justify-center text-white hover:bg-black transition-colors"
                    aria-label="الصورة السابقة"
                  >
                    <ChevronRight size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setImageIndex((i) => (i < galleryImages.length - 1 ? i + 1 : 0))
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 bg-black/60 flex items-center justify-center text-white hover:bg-black transition-colors"
                    aria-label="الصورة التالية"
                  >
                    <ChevronLeft size={18} />
                  </button>
                </>
              )}
            </div>

            {/* Thumbnails */}
            {galleryImages.length > 1 && (
              <div className="flex flex-wrap gap-2 mt-3">
                {galleryImages.map((img, i) => (
                  <button
                    key={img.id || i}
                    type="button"
                    onClick={() => setImageIndex(i)}
                    className={`w-16 h-20 overflow-hidden border-2 transition-colors bg-[#1A1A1A] ${
                      i === safeImageIndex ? 'border-white' : 'border-transparent hover:border-[#444]'
                    }`}
                  >
                    {!brokenImages[img.image_url] ? (
                      <img
                        src={img.image_url}
                        alt=""
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [img.image_url]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-gray-600">
                        <ImageIcon size={16} />
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Product Info */}
          <div>
            <h1 className="text-2xl md:text-3xl font-black text-white font-arabic mb-2">{product.name}</h1>
            <div className="flex flex-wrap items-center gap-3 mb-6">
              <p className="text-2xl font-bold text-white font-arabic">{formatPrice(finalPrice)}</p>
              {discount.hasDiscount && discount.oldPrice !== null && (
                <>
                  <span className="text-lg text-gray-500 line-through font-arabic">
                    {formatPrice(discount.oldPrice)}
                  </span>
                  <span className="bg-red-600/90 text-white text-xs font-bold px-2.5 py-0.5 font-arabic">
                    صولد -{discount.percentage}%
                  </span>
                </>
              )}
            </div>

            {/* Description */}
            <p className="text-gray-400 leading-relaxed font-arabic text-sm mb-8">{product.description}</p>

            {/* Color Selection */}
            {colors.length > 0 && (
              <div className="mb-6">
                <p className="text-sm font-medium text-gray-300 font-arabic mb-3">
                  اللون: <span className="text-white">{selectedColor ?? 'اختر لوناً'}</span>
                </p>
                <div className="flex flex-wrap gap-3">
                  {colors.map((v) => {
                    const hasStockForColor = product.variants?.some(
                      (pv) => pv.color === v.color && pv.stock > 0
                    );
                    return (
                      <button
                        key={v.color}
                        type="button"
                        title={v.color}
                        disabled={!hasStockForColor}
                        onClick={() => handleSelectColor(v.color)}
                        className={`w-9 h-9 rounded-full border-2 transition-all ${
                          selectedColor === v.color ? 'border-white scale-110' : 'border-[#404040]'
                        } ${!hasStockForColor ? 'opacity-30 cursor-not-allowed' : 'hover:border-gray-400'}`}
                        style={{ backgroundColor: v.color_hex }}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* Size Selection */}
            {availableSizes.length > 0 && (
              <div className="mb-6">
                <p className="text-sm font-medium text-gray-300 font-arabic mb-3">
                  المقاس: <span className="text-white">{selectedSize ?? 'اختر مقاساً'}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {availableSizes.map((v) => (
                    <button
                      key={v.size}
                      type="button"
                      disabled={v.stock === 0}
                      onClick={() => handleSelectSize(v)}
                      className={`min-w-[52px] h-11 px-3 border text-sm font-medium transition-all ${
                        selectedSize === v.size
                          ? 'border-white bg-white text-black'
                          : v.stock === 0
                          ? 'border-[#2a2a2a] text-gray-700 cursor-not-allowed line-through'
                          : 'border-[#404040] text-gray-300 hover:border-gray-400'
                      }`}
                    >
                      {v.size}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quantity */}
            <div className="mb-8">
              <p className="text-sm font-medium text-gray-300 font-arabic mb-3">الكمية</p>
              <div className="flex items-center gap-4">
                <div className="flex items-center border border-[#404040]">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="w-10 h-10 flex items-center justify-center text-gray-400 hover:text-white transition-colors"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="w-10 text-center text-white font-medium">{quantity}</span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                    disabled={!selectedVariant || quantity >= maxQty}
                    className="w-10 h-10 flex items-center justify-center text-gray-400 hover:text-white transition-colors disabled:opacity-30"
                  >
                    <Plus size={14} />
                  </button>
                </div>
                {selectedVariant && (
                  <span className="text-gray-500 text-xs font-arabic">
                    {selectedVariant.stock} قطعة متوفرة
                  </span>
                )}
              </div>
            </div>

            {/* Action Button (Direct Purchase) */}
            <div className="flex flex-col gap-3">
              <Button
                variant="primary"
                size="lg"
                fullWidth
                onClick={handleBuyNow}
                disabled={!selectedColor || !selectedSize || !inStock}
              >
                <Zap size={18} />
                <span className="font-arabic">اشتر الآن</span>
              </Button>
              {(!selectedColor || !selectedSize) && (
                <p className="text-xs text-gray-500 text-center font-arabic">
                  {!selectedColor ? 'اختر اللون أولاً' : 'اختر المقاس أولاً'}
                </p>
              )}
            </div>

            {/* Delivery info */}
            <div className="mt-8 p-4 border border-[#262626] bg-[#1A1A1A]">
              <div className="flex items-center gap-3 text-sm text-gray-400 font-arabic">
                <span>🚚</span>
                <span>التوصيل متاح لجميع الولايات الـ 58 — الدفع عند الاستلام</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
