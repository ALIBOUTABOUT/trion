import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Zap, Image as ImageIcon } from 'lucide-react';
import type { Product } from '../../types';
import { formatPrice, getDiscountInfo } from '../../lib/validation';
import { getMainProductImage } from '../../lib/product-images';

interface ProductCardProps {
  product: Product;
}

export function ProductCard({ product }: ProductCardProps) {
  const [imageError, setImageError] = useState(false);

  const colors = product.variants
    ? [...new Map(product.variants.map((v) => [v.color, v])).values()]
    : [];
  const hasStock = product.variants?.some((v) => v.stock > 0) ?? false;
  const mainImage = getMainProductImage(product);
  const discount = getDiscountInfo(product.base_price, product.old_price);

  return (
    <div className="group bg-[#1A1A1A] border border-[#262626] hover:border-[#404040] transition-all duration-300">
      {/* Image */}
      <Link to={`/products/${product.id}`} className="block relative overflow-hidden aspect-[3/4] bg-[#111111]">
        {mainImage && !imageError ? (
          <img
            src={mainImage}
            alt={product.name}
            onError={() => setImageError(true)}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-gray-600">
            <ImageIcon size={32} />
            <span className="text-[11px] font-arabic mt-2 text-gray-500">لا توجد صورة</span>
          </div>
        )}
        {discount.hasDiscount && hasStock && (
          <span className="absolute top-2.5 left-2.5 bg-red-600 text-white text-[10px] font-bold px-2 py-0.5 font-arabic">
            صولد -{discount.percentage}%
          </span>
        )}
        {!hasStock && (
          <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
            <span className="text-gray-300 font-arabic text-sm border border-gray-500 px-4 py-2">نفذ المخزون</span>
          </div>
        )}
      </Link>

      {/* Info */}
      <div className="p-4">
        <Link to={`/products/${product.id}`}>
          <h3 className="text-white font-semibold font-arabic text-sm hover:text-gray-300 transition-colors truncate">
            {product.name}
          </h3>
        </Link>

        {/* Colors */}
        {colors.length > 0 && (
          <div className="flex items-center gap-1.5 mt-2">
            {colors.slice(0, 5).map((v) => (
              <div
                key={v.color}
                title={v.color}
                className="w-4 h-4 rounded-full border border-[#404040]"
                style={{ backgroundColor: v.color_hex }}
              />
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mt-3">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="text-white font-bold font-arabic text-sm">
              {formatPrice(product.base_price)}
            </span>
            {discount.hasDiscount && discount.oldPrice !== null && (
              <span className="text-gray-500 line-through font-arabic text-xs">
                {formatPrice(discount.oldPrice)}
              </span>
            )}
          </div>
          {hasStock && (
            <Link
              to={`/products/${product.id}`}
              className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-white transition-colors flex-shrink-0"
            >
              <Zap size={14} />
              <span className="font-arabic">اشتر الآن</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
