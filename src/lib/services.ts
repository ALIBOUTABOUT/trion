import { supabase, isSupabaseConfigured } from './supabase';
import { MOCK_PRODUCTS, MOCK_SETTINGS } from './mock-data';
import { extractStoragePathFromUrl, normalizeProductImages } from './product-images';
import type {
  Product,
  ProductImage,
  Order,
  StoreSettings,
  CheckoutFormData,
  CartItem,
  DashboardStats,
} from '../types';

function isMissingProductImagesRelation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = error.message || '';
  return (
    error.code === 'PGRST200' ||
    error.code === '42P01' ||
    msg.includes('product_images')
  );
}

function normalizeLoadedProduct(raw: Product): Product {
  return {
    ...raw,
    product_images: normalizeProductImages(raw),
  };
}

// ============================================================
// Products
// ============================================================
export async function getProducts(): Promise<Product[]> {
  if (!isSupabaseConfigured()) return MOCK_PRODUCTS.map(normalizeLoadedProduct);

  const { data, error } = await supabase
    .from('products')
    .select('*, variants:product_variants(*), product_images(*)')
    .eq('is_available', true)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingProductImagesRelation(error)) {
      const fallback = await supabase
        .from('products')
        .select('*, variants:product_variants(*)')
        .eq('is_available', true)
        .order('created_at', { ascending: false });
      if (fallback.error) throw fallback.error;
      return (fallback.data as Product[]).map(normalizeLoadedProduct);
    }
    throw error;
  }

  return (data as Product[]).map(normalizeLoadedProduct);
}

export async function getProductById(id: string): Promise<Product | null> {
  if (!isSupabaseConfigured()) {
    const found = MOCK_PRODUCTS.find((p) => p.id === id) ?? null;
    return found ? normalizeLoadedProduct(found) : null;
  }

  const { data, error } = await supabase
    .from('products')
    .select('*, variants:product_variants(*), product_images(*)')
    .eq('id', id)
    .single();

  if (error) {
    if (isMissingProductImagesRelation(error)) {
      const fallback = await supabase
        .from('products')
        .select('*, variants:product_variants(*)')
        .eq('id', id)
        .single();
      if (fallback.error) throw fallback.error;
      return normalizeLoadedProduct(fallback.data as Product);
    }
    throw error;
  }

  return normalizeLoadedProduct(data as Product);
}

// ============================================================
// Settings
// ============================================================
export async function getStoreSettings(): Promise<StoreSettings[]> {
  if (!isSupabaseConfigured()) return MOCK_SETTINGS;
  const { data, error } = await supabase.from('store_settings').select('*');
  if (error) throw error;
  return data as StoreSettings[];
}

export function getSettingValue(settings: StoreSettings[], key: string, defaultValue = ''): string {
  return settings.find((s) => s.key === key)?.value ?? defaultValue;
}

// ============================================================
// Orders — Atomic PostgreSQL RPC Submission
// ============================================================

export async function submitOrder(params: {
  customer: CheckoutFormData;
  items: CartItem[];
  deliveryFee?: number;
}): Promise<{ success: boolean; order_number: string; order_id: string; total?: number }> {
  if (!isSupabaseConfigured()) {
    await new Promise((r) => setTimeout(r, 800));
    return { success: true, order_number: 'TWO-DEMO-001', order_id: 'mock-order-id' };
  }

  const { customer, items } = params;

  if (!items || items.length === 0) {
    throw new Error('سلة التسوق فارغة');
  }

  const wilaya = customer.wilaya.trim();
  const commune = customer.commune.trim();
  const payloadCustomer = {
    full_name: customer.full_name.trim(),
    phone: customer.phone.trim(),
    wilaya,
    commune,
    address: customer.address?.trim() || `${wilaya} - ${commune}`,
    notes: customer.notes?.trim() || null,
  };

  const payloadItems = items.map((item) => ({
    variant_id: item.variant_id,
    quantity: item.quantity,
  }));

  const { data, error } = await supabase.rpc('submit_order_atomic', {
    p_customer: payloadCustomer,
    p_items: payloadItems,
  });

  if (error) {
    console.error('[submit_order_atomic error]', error);
    throw new Error(error.message || 'فشل إرسال الطلب، يرجى المحاولة لاحقاً');
  }

  const result = data as {
    success: boolean;
    order_id: string;
    order_number: string;
    total: number;
    subtotal: number;
    delivery_fee: number;
  };

  return {
    success: true,
    order_number: result.order_number,
    order_id: result.order_id,
    total: result.total,
  };
}

// ============================================================
// Admin
// ============================================================
export async function getAdminDashboardStats(): Promise<DashboardStats> {
  if (!isSupabaseConfigured()) {
    return {
      total_orders: 42,
      pending_orders: 8,
      confirmed_orders: 15,
      delivered_orders: 19,
      total_sales: 182500,
      recent_orders: [],
    };
  }
  const [ordersRes, deliveredRes] = await Promise.all([
    supabase.from('orders').select('status, total, created_at, id, order_number, customer_id'),
    supabase.from('orders').select('total').eq('status', 'delivered'),
  ]);
  if (ordersRes.error) throw ordersRes.error;
  const orders = ordersRes.data as Order[];
  const totalSales = (deliveredRes.data ?? []).reduce((s, o) => s + (o.total as number), 0);
  return {
    total_orders: orders.length,
    pending_orders: orders.filter((o) => o.status === 'pending').length,
    confirmed_orders: orders.filter((o) => o.status === 'confirmed').length,
    delivered_orders: orders.filter((o) => o.status === 'delivered').length,
    total_sales: totalSales,
    recent_orders: orders.slice(0, 5) as Order[],
  };
}

export async function getAllOrders(): Promise<Order[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabase
    .from('orders')
    .select('*, customer:customers(*), items:order_items(*, variant:product_variants(*, product:products(*)))')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data as Order[];
}

export async function updateOrderStatus(orderId: string, status: string): Promise<void> {
  const { error } = await supabase
    .from('orders')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  if (error) throw error;
}

export async function getAllProductsAdmin(): Promise<Product[]> {
  if (!isSupabaseConfigured()) return MOCK_PRODUCTS.map(normalizeLoadedProduct);

  const { data, error } = await supabase
    .from('products')
    .select('*, variants:product_variants(*), product_images(*)')
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingProductImagesRelation(error)) {
      const fallback = await supabase
        .from('products')
        .select('*, variants:product_variants(*)')
        .order('created_at', { ascending: false });
      if (fallback.error) throw fallback.error;
      return (fallback.data as Product[]).map(normalizeLoadedProduct);
    }
    throw error;
  }

  return (data as Product[]).map(normalizeLoadedProduct);
}

export async function upsertProduct(product: Partial<Product>): Promise<Product> {
  const normalizedOldPrice =
    typeof product.old_price === 'number' && product.old_price > 0
      ? product.old_price
      : null;

  if (!isSupabaseConfigured()) {
    const now = new Date().toISOString();
    return {
      id: product.id || `prod-${Date.now()}`,
      name: product.name || '',
      description: product.description || '',
      base_price: product.base_price || 0,
      old_price: normalizedOldPrice,
      images: product.images || [],
      is_available: product.is_available ?? true,
      created_at: product.created_at || now,
      updated_at: now,
    };
  }

  const payload: Record<string, unknown> = {
    name: product.name?.trim(),
    description: product.description ?? '',
    base_price: product.base_price,
    old_price: normalizedOldPrice,
    images: product.images ?? [],
    is_available: product.is_available ?? true,
    updated_at: new Date().toISOString(),
  };

  if (product.id) {
    payload.id = product.id;
  }

  const { data, error } = await supabase
    .from('products')
    .upsert(payload)
    .select()
    .single();

  if (error) {
    // Graceful handling if migration-product-old-price.sql has not been executed yet
    if (error.message?.includes('old_price') || error.code === 'PGRST204') {
      if (normalizedOldPrice !== null) {
        throw new Error(
          'لم يتم إضافة عمود السعر القديم (old_price) في Supabase بعد. يرجى تشغيل ملف migration-product-old-price.sql في SQL Editor أولاً.'
        );
      }
      const { old_price: _omitted, ...fallbackPayload } = payload;
      const retry = await supabase
        .from('products')
        .upsert(fallbackPayload)
        .select()
        .single();
      if (retry.error) throw retry.error;
      return retry.data as Product;
    }
    throw error;
  }

  return data as Product;
}

export interface ProductImageSaveInput {
  id?: string;
  image_url: string;
  storage_path?: string | null;
  color?: string | null;
  is_main: boolean;
}

/**
 * Atomically persists a product's full ordered gallery and color assignments via RPC.
 */
export async function saveProductImages(
  productId: string,
  images: ProductImageSaveInput[]
): Promise<ProductImage[]> {
  if (!isSupabaseConfigured()) {
    return images.map((img, idx) => ({
      id: img.id || `mock-img-${idx}`,
      product_id: productId,
      image_url: img.image_url,
      storage_path: img.storage_path ?? null,
      color: img.color || null,
      sort_order: idx,
      is_main: img.is_main,
    }));
  }

  const rpcPayload = images.map((img) => ({
    id: img.id || null,
    image_url: img.image_url.trim(),
    storage_path: img.storage_path || null,
    color: img.color?.trim() || null,
    is_main: Boolean(img.is_main),
  }));

  const { data, error } = await supabase.rpc('save_product_images', {
    p_product_id: productId,
    p_images: rpcPayload,
  });

  if (error) {
    if (error.message?.includes('save_product_images') || error.code === 'PGRST202') {
      throw new Error(
        'لم يتم تطبيق تحديث قاعدة البيانات (migration-product-images.sql) بعد في Supabase. يرجى تشغيل ملف الهجرة أولاً لحفظ تعيينات الألوان وترتيب الصور.'
      );
    }
    throw error;
  }

  return (data as ProductImage[]).slice().sort((a, b) => a.sort_order - b.sort_order);
}

/**
 * Safely deletes storage objects ONLY if no product_images row or products.images[]
 * entry anywhere in the database still references them.
 */
export async function safelyDeleteUnreferencedStorageObjects(
  candidates: Array<{ image_url: string; storage_path?: string | null }>
): Promise<void> {
  if (!isSupabaseConfigured() || candidates.length === 0) return;

  const pathsToDelete: string[] = [];
  const checkedPaths = new Set<string>();

  for (const item of candidates) {
    const storagePath = item.storage_path || extractStoragePathFromUrl(item.image_url);
    if (!storagePath || checkedPaths.has(storagePath)) continue;
    checkedPaths.add(storagePath);

    try {
      // Check if referenced in product_images table by storage_path
      const { count: pathCount, error: pathErr } = await supabase
        .from('product_images')
        .select('id', { count: 'exact', head: true })
        .eq('storage_path', storagePath);

      if (pathErr && !isMissingProductImagesRelation(pathErr)) {
        continue; // Skip deletion if unsure
      }
      if ((pathCount ?? 0) > 0) continue;

      // Check if referenced in product_images table by image_url
      const { count: urlCount, error: urlErr } = await supabase
        .from('product_images')
        .select('id', { count: 'exact', head: true })
        .eq('image_url', item.image_url);

      if (urlErr && !isMissingProductImagesRelation(urlErr)) {
        continue;
      }
      if ((urlCount ?? 0) > 0) continue;

      // Check if still referenced in products.images[]
      const { count: prodCount, error: prodErr } = await supabase
        .from('products')
        .select('id', { count: 'exact', head: true })
        .contains('images', [item.image_url]);

      if (prodErr || (prodCount ?? 0) > 0) continue;

      pathsToDelete.push(storagePath);
    } catch {
      // Never fail a product operation due to defensive cleanup check
    }
  }

  if (pathsToDelete.length > 0) {
    const { error } = await supabase.storage.from('product-images').remove(pathsToDelete);
    if (error) {
      console.warn('[Storage cleanup warning]', error.message);
    }
  }
}

export async function deleteProduct(id: string): Promise<void> {
  if (!isSupabaseConfigured()) return;

  // Gather candidate images before cascade deletion
  let imageCandidates: Array<{ image_url: string; storage_path?: string | null }> = [];
  try {
    const existing = await getProductById(id);
    if (existing) {
      imageCandidates = normalizeProductImages(existing).map((img) => ({
        image_url: img.image_url,
        storage_path: img.storage_path,
      }));
    }
  } catch {
    // Proceed cleanly
  }

  const { error } = await supabase.from('products').delete().eq('id', id);
  if (error) throw error;

  await safelyDeleteUnreferencedStorageObjects(imageCandidates);
}

export async function upsertVariant(
  variant: Partial<import('../types').ProductVariant>
): Promise<import('../types').ProductVariant> {
  const { data, error } = await supabase
    .from('product_variants')
    .upsert(variant)
    .select()
    .single();
  if (error) throw error;
  return data as import('../types').ProductVariant;
}

export async function deleteVariant(id: string): Promise<void> {
  const { error } = await supabase.from('product_variants').delete().eq('id', id);
  if (error) throw error;
}

export async function uploadProductImageWithMeta(
  file: File
): Promise<{ image_url: string; storage_path: string }> {
  const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const ALLOWED_EXTS = ['jpg', 'jpeg', 'png', 'webp'];
  const MAX_SIZE = 5 * 1024 * 1024; // 5 MB

  const rawExt = (file.name.split('.').pop() || '').toLowerCase();
  const hasValidMime = file.type ? ALLOWED_TYPES.includes(file.type) : false;
  const hasValidExt = ALLOWED_EXTS.includes(rawExt);

  if (!hasValidMime && !hasValidExt) {
    throw new Error(`نوع الملف "${file.name}" غير مدعوم. يرجى رفع صورة بصيغة JPG أو PNG أو WEBP`);
  }

  if (file.size > MAX_SIZE) {
    throw new Error(`حجم الصورة "${file.name}" كبير جداً (الحد الأقصى 5 ميغابايت)`);
  }

  if (!isSupabaseConfigured()) {
    // Demo/mock preview fallback using object URL when unconfigured
    return {
      image_url: URL.createObjectURL(file),
      storage_path: '',
    };
  }

  const safeExt = hasValidExt ? rawExt : 'jpg';
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
  const { error } = await supabase.storage.from('product-images').upload(fileName, file, {
    contentType: file.type || `image/${safeExt === 'jpg' ? 'jpeg' : safeExt}`,
    upsert: false,
  });
  if (error) throw error;
  const { data } = supabase.storage.from('product-images').getPublicUrl(fileName);
  return { image_url: data.publicUrl, storage_path: fileName };
}

export async function uploadProductImage(file: File): Promise<string> {
  const { image_url } = await uploadProductImageWithMeta(file);
  return image_url;
}
