import type { Product, ProductImage } from '../types';

export interface ProductImageDraft {
  id?: string;
  clientKey: string;
  image_url: string;
  storage_path: string | null;
  color: string | null;
  sort_order: number;
  is_main: boolean;
}

export interface ProductColorOption {
  color: string;
  color_hex: string;
  variantCount: number;
}

const STORAGE_PUBLIC_MARKER = '/storage/v1/object/public/product-images/';

/**
 * Extracts the relative storage path inside the `product-images` bucket
 * from a full Supabase public URL, or returns null for external URLs.
 */
export function extractStoragePathFromUrl(imageUrl: string): string | null {
  if (!imageUrl || typeof imageUrl !== 'string') return null;
  const idx = imageUrl.indexOf(STORAGE_PUBLIC_MARKER);
  if (idx === -1) return null;
  const rawPath = imageUrl.slice(idx + STORAGE_PUBLIC_MARKER.length).split('?')[0];
  try {
    return decodeURIComponent(rawPath) || null;
  } catch {
    return rawPath || null;
  }
}

export function normalizeColorKey(color?: string | null): string {
  return (color || '').trim().toLowerCase();
}

/**
 * Derives unique product color options from a product's configured variants.
 */
export function getConfiguredProductColors(product: Pick<Product, 'variants'>): ProductColorOption[] {
  const variants = product.variants || [];
  const map = new Map<string, ProductColorOption>();

  for (const v of variants) {
    const colorName = v.color?.trim();
    if (!colorName) continue;
    const key = normalizeColorKey(colorName);
    const existing = map.get(key);
    if (existing) {
      existing.variantCount += 1;
    } else {
      map.set(key, {
        color: colorName,
        color_hex: v.color_hex || '#1A1A1A',
        variantCount: 1,
      });
    }
  }

  return Array.from(map.values());
}

/**
 * Normalizes and sorts product images, preserving backward compatibility with
 * legacy `products.images` string arrays when `product_images` rows are absent.
 */
export function normalizeProductImages(
  product?: Pick<Product, 'id' | 'images' | 'product_images'> | null
): ProductImage[] {
  if (!product) return [];

  if (product.product_images && product.product_images.length > 0) {
    const valid = product.product_images
      .filter((img) => Boolean(img.image_url?.trim()))
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order);

    if (valid.length === 0) return [];
    const hasMain = valid.some((img) => img.is_main);

    return valid.map((img, idx) => ({
      ...img,
      image_url: img.image_url.trim(),
      storage_path: img.storage_path ?? extractStoragePathFromUrl(img.image_url),
      color: img.color?.trim() || null,
      sort_order: idx,
      is_main: hasMain ? Boolean(img.is_main) : idx === 0,
    }));
  }

  const legacyUrls = (product.images || []).filter((u) => Boolean(u?.trim()));
  return legacyUrls.map((url, idx) => {
    const trimmed = url.trim();
    return {
      id: `legacy-${product.id || 'prod'}-${idx}`,
      product_id: product.id || '',
      image_url: trimmed,
      storage_path: extractStoragePathFromUrl(trimmed),
      color: null,
      sort_order: idx,
      is_main: idx === 0,
    };
  });
}

/**
 * Resolves the single authoritative main product image URL across cards,
 * details, admin tables, and inventory views.
 */
export function getMainProductImage(
  product?: Pick<Product, 'id' | 'images' | 'product_images'> | null
): string {
  const ordered = normalizeProductImages(product);
  if (ordered.length === 0) return '';
  const main = ordered.find((img) => img.is_main);
  return (main || ordered[0]).image_url;
}

/**
 * Returns the gallery images to display for a selected color on the storefront:
 * - If the color has associated images: returns ONLY those images in saved order.
 * - If no images are assigned to that color: falls back cleanly to general images
 *   or the main/full ordered gallery without breaking the UI.
 */
export function getProductGalleryForColor(
  product: Pick<Product, 'id' | 'images' | 'product_images'> | null | undefined,
  selectedColor: string | null
): {
  images: ProductImage[];
  usingColorSpecific: boolean;
  isFallback: boolean;
} {
  const allOrdered = normalizeProductImages(product);
  if (allOrdered.length === 0) {
    return { images: [], usingColorSpecific: false, isFallback: false };
  }

  if (!selectedColor?.trim()) {
    return { images: allOrdered, usingColorSpecific: false, isFallback: false };
  }

  const targetKey = normalizeColorKey(selectedColor);
  const colorMatches = allOrdered.filter((img) => normalizeColorKey(img.color) === targetKey);

  if (colorMatches.length > 0) {
    return {
      images: colorMatches,
      usingColorSpecific: true,
      isFallback: false,
    };
  }

  // Fallback: prefer unassigned/general images first if available, else full gallery starting with main
  const generalImages = allOrdered.filter((img) => !img.color);
  const pool = generalImages.length > 0 ? generalImages : allOrdered;
  const mainImg = pool.find((img) => img.is_main);
  const orderedFallback = mainImg
    ? [mainImg, ...pool.filter((img) => img.id !== mainImg.id)]
    : pool;

  return {
    images: orderedFallback,
    usingColorSpecific: false,
    isFallback: true,
  };
}

/**
 * Builds editable draft items when opening a product in the Admin editor.
 */
export function buildDraftImagesFromProduct(
  product: Pick<Product, 'id' | 'images' | 'product_images'>
): { drafts: ProductImageDraft[]; explicitMainKey: string | null } {
  const normalized = normalizeProductImages(product);
  const drafts: ProductImageDraft[] = normalized.map((img, idx) => {
    const isSynthetic = img.id.startsWith('legacy-');
    const clientKey = isSynthetic ? `draft-${idx}-${Math.random().toString(36).slice(2, 7)}` : img.id;
    return {
      id: isSynthetic ? undefined : img.id,
      clientKey,
      image_url: img.image_url,
      storage_path: img.storage_path ?? extractStoragePathFromUrl(img.image_url),
      color: img.color ?? null,
      sort_order: idx,
      is_main: img.is_main,
    };
  });

  // Preserve explicit non-first main image selection across reloads
  const mainIndex = drafts.findIndex((d) => d.is_main);
  const explicitMainKey = mainIndex > 0 ? drafts[mainIndex].clientKey : null;

  return { drafts, explicitMainKey };
}

/**
 * Re-applies sequential sort_order and main-image rules to a draft list.
 */
export function syncDraftOrdering(
  drafts: ProductImageDraft[],
  explicitMainKey: string | null
): { drafts: ProductImageDraft[]; explicitMainKey: string | null } {
  if (drafts.length === 0) {
    return { drafts: [], explicitMainKey: null };
  }

  const stillHasExplicit =
    explicitMainKey !== null && drafts.some((d) => d.clientKey === explicitMainKey);
  const nextExplicitKey = stillHasExplicit ? explicitMainKey : null;

  const updated = drafts.map((d, idx) => ({
    ...d,
    sort_order: idx,
    is_main: nextExplicitKey ? d.clientKey === nextExplicitKey : idx === 0,
  }));

  return { drafts: updated, explicitMainKey: nextExplicitKey };
}

/**
 * Moves an image from `fromIndex` to `toIndex` while preserving metadata
 * and respecting explicit vs default main-image selection.
 */
export function reorderDraftImages(
  drafts: ProductImageDraft[],
  fromIndex: number,
  toIndex: number,
  explicitMainKey: string | null
): { drafts: ProductImageDraft[]; explicitMainKey: string | null } {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= drafts.length ||
    toIndex >= drafts.length ||
    fromIndex === toIndex
  ) {
    return { drafts, explicitMainKey };
  }

  const next = [...drafts];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);

  return syncDraftOrdering(next, explicitMainKey);
}

/**
 * Explicitly pins an image at `targetIndex` as the main product image.
 */
export function setMainDraftImage(
  drafts: ProductImageDraft[],
  targetIndex: number
): { drafts: ProductImageDraft[]; explicitMainKey: string | null } {
  const target = drafts[targetIndex];
  if (!target) return syncDraftOrdering(drafts, null);
  return syncDraftOrdering(drafts, target.clientKey);
}
