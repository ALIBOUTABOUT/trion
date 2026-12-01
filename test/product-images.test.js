import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDraftImagesFromProduct,
  extractStoragePathFromUrl,
  getConfiguredProductColors,
  getMainProductImage,
  getProductGalleryForColor,
  normalizeProductImages,
  reorderDraftImages,
  setMainDraftImage,
  syncDraftOrdering,
} from '../src/lib/product-images.ts';

function makeThreeColorHoodie() {
  return {
    id: 'prod-hoodie-1',
    name: 'هودي TRION كلاسيك',
    description: 'هودي شتوي فاخر',
    base_price: 3500,
    images: [
      'https://cdn.example.com/black-1.jpg',
      'https://cdn.example.com/gray-1.jpg',
      'https://cdn.example.com/white-1.jpg',
    ],
    is_available: true,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    variants: [
      { id: 'v1', product_id: 'prod-hoodie-1', color: 'أسود', color_hex: '#0A0A0A', size: 'M', stock: 5, price_adjustment: 0, created_at: '' },
      { id: 'v2', product_id: 'prod-hoodie-1', color: 'أسود', color_hex: '#0A0A0A', size: 'L', stock: 3, price_adjustment: 0, created_at: '' },
      { id: 'v3', product_id: 'prod-hoodie-1', color: 'رمادي', color_hex: '#6B7280', size: 'M', stock: 4, price_adjustment: 0, created_at: '' },
      { id: 'v4', product_id: 'prod-hoodie-1', color: 'أبيض', color_hex: '#F5F5F5', size: 'M', stock: 2, price_adjustment: 0, created_at: '' },
    ],
    product_images: [
      { id: 'img-1', product_id: 'prod-hoodie-1', image_url: 'https://cdn.example.com/black-1.jpg', color: 'أسود', sort_order: 0, is_main: true },
      { id: 'img-2', product_id: 'prod-hoodie-1', image_url: 'https://cdn.example.com/gray-1.jpg', color: 'رمادي', sort_order: 1, is_main: false },
      { id: 'img-3', product_id: 'prod-hoodie-1', image_url: 'https://cdn.example.com/white-1.jpg', color: 'أبيض', sort_order: 2, is_main: false },
    ],
  };
}

test('Scenario 1 & 2: Dynamically extracts configured colors from product variants', () => {
  const hoodie = makeThreeColorHoodie();
  const colors = getConfiguredProductColors(hoodie);

  assert.equal(colors.length, 3);
  assert.deepEqual(
    colors.map((c) => ({ color: c.color, variantCount: c.variantCount })),
    [
      { color: 'أسود', variantCount: 2 },
      { color: 'رمادي', variantCount: 1 },
      { color: 'أبيض', variantCount: 1 },
    ]
  );
});

test('Scenario 3: Switching colors on storefront returns exact synchronized color image', () => {
  const hoodie = makeThreeColorHoodie();

  const blackGallery = getProductGalleryForColor(hoodie, 'أسود');
  assert.equal(blackGallery.usingColorSpecific, true);
  assert.equal(blackGallery.isFallback, false);
  assert.deepEqual(blackGallery.images.map((i) => i.image_url), ['https://cdn.example.com/black-1.jpg']);

  const grayGallery = getProductGalleryForColor(hoodie, 'رمادي');
  assert.equal(grayGallery.usingColorSpecific, true);
  assert.deepEqual(grayGallery.images.map((i) => i.image_url), ['https://cdn.example.com/gray-1.jpg']);

  const whiteGallery = getProductGalleryForColor(hoodie, 'أبيض');
  assert.equal(whiteGallery.usingColorSpecific, true);
  assert.deepEqual(whiteGallery.images.map((i) => i.image_url), ['https://cdn.example.com/white-1.jpg']);

  // Switching back preserves behavior
  const backToBlack = getProductGalleryForColor(hoodie, 'أسود');
  assert.deepEqual(backToBlack.images.map((i) => i.image_url), ['https://cdn.example.com/black-1.jpg']);
});

test('Scenario 4: Multiple images assigned to one color preserve manual order and exclude other colors', () => {
  const product = {
    id: 'prod-multi',
    images: [],
    product_images: [
      { id: 'i1', product_id: 'prod-multi', image_url: 'https://cdn.example.com/white.jpg', color: 'أبيض', sort_order: 0, is_main: true },
      { id: 'i2', product_id: 'prod-multi', image_url: 'https://cdn.example.com/black-front.jpg', color: 'أسود', sort_order: 1, is_main: false },
      { id: 'i3', product_id: 'prod-multi', image_url: 'https://cdn.example.com/general.jpg', color: null, sort_order: 2, is_main: false },
      { id: 'i4', product_id: 'prod-multi', image_url: 'https://cdn.example.com/black-back.jpg', color: 'أسود', sort_order: 3, is_main: false },
      { id: 'i5', product_id: 'prod-multi', image_url: 'https://cdn.example.com/black-detail.jpg', color: 'أسود', sort_order: 4, is_main: false },
    ],
  };

  const blackGallery = getProductGalleryForColor(product, 'أسود');
  assert.equal(blackGallery.usingColorSpecific, true);
  assert.deepEqual(
    blackGallery.images.map((i) => i.image_url),
    [
      'https://cdn.example.com/black-front.jpg',
      'https://cdn.example.com/black-back.jpg',
      'https://cdn.example.com/black-detail.jpg',
    ]
  );
});

test('Scenario 5, 6 & 8: Reordering, explicit main image, color persistence, and reopening editor', () => {
  const hoodie = makeThreeColorHoodie();
  const { drafts: initDrafts, explicitMainKey: initMain } = buildDraftImagesFromProduct(hoodie);

  // Move third image (أبيض) to first position
  const reordered = reorderDraftImages(initDrafts, 2, 0, initMain);
  assert.deepEqual(reordered.drafts.map((d) => d.color), ['أبيض', 'أسود', 'رمادي']);
  assert.deepEqual(reordered.drafts.map((d) => d.sort_order), [0, 1, 2]);
  // Without explicit override, index 0 becomes main by default
  assert.equal(reordered.drafts[0].is_main, true);
  assert.equal(reordered.drafts[1].is_main, false);

  // Explicitly mark index 2 (رمادي) as main image
  const pinned = setMainDraftImage(reordered.drafts, 2);
  assert.equal(pinned.drafts[2].is_main, true);
  assert.equal(pinned.drafts[0].is_main, false);

  // Move index 0 (أبيض) to index 1 — explicit main (now at index 2) must stay main!
  const afterSecondReorder = reorderDraftImages(pinned.drafts, 0, 1, pinned.explicitMainKey);
  assert.equal(afterSecondReorder.drafts[2].color, 'رمادي');
  assert.equal(afterSecondReorder.drafts[2].is_main, true);

  // Simulate persisted product reload from DB
  const savedProduct = {
    ...hoodie,
    product_images: afterSecondReorder.drafts.map((d) => ({
      id: d.id || 'new-id',
      product_id: hoodie.id,
      image_url: d.image_url,
      color: d.color,
      sort_order: d.sort_order,
      is_main: d.is_main,
    })),
  };

  // Reopen editor and verify saved order & explicit non-first main image are preserved
  const reopened = buildDraftImagesFromProduct(savedProduct);
  assert.deepEqual(reopened.drafts.map((d) => d.color), ['أسود', 'أبيض', 'رمادي']);
  assert.equal(reopened.drafts[2].is_main, true);
  assert.ok(reopened.explicitMainKey !== null);

  // Main image returned on storefront cards must match explicit main image (رمادي)
  assert.equal(getMainProductImage(savedProduct), 'https://cdn.example.com/gray-1.jpg');
});

test('Scenario 7 & 9: Backward compatibility with legacy products and safe storage path extraction', () => {
  const legacyProduct = {
    id: 'legacy-prod',
    images: [
      'https://fbdacioanzmvqzkhpvaj.supabase.co/storage/v1/object/public/product-images/1795-hoodie.webp',
      'https://images.unsplash.com/photo-1556821840-3a63f15732ce?w=800',
    ],
  };

  const normalized = normalizeProductImages(legacyProduct);
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].is_main, true);
  assert.equal(normalized[0].sort_order, 0);
  assert.equal(normalized[0].storage_path, '1795-hoodie.webp');
  assert.equal(normalized[1].storage_path, null);
  assert.equal(extractStoragePathFromUrl('https://external.site/img.png'), null);
});

test('Scenario 10 & 11: Fallback gallery when selected color has no assigned images or product has zero images', () => {
  const partialColorProduct = {
    id: 'prod-fallback',
    images: [],
    product_images: [
      { id: 'p1', product_id: 'prod-fallback', image_url: 'https://cdn.example.com/black.jpg', color: 'أسود', sort_order: 0, is_main: false },
      { id: 'p2', product_id: 'prod-fallback', image_url: 'https://cdn.example.com/general-main.jpg', color: null, sort_order: 1, is_main: true },
    ],
  };

  // Unassigned color (أحمر) falls back cleanly to general product image without breaking
  const redGallery = getProductGalleryForColor(partialColorProduct, 'أحمر');
  assert.equal(redGallery.usingColorSpecific, false);
  assert.equal(redGallery.isFallback, true);
  assert.deepEqual(redGallery.images.map((i) => i.image_url), ['https://cdn.example.com/general-main.jpg']);

  // Card displays explicit main image consistently
  assert.equal(getMainProductImage(partialColorProduct), 'https://cdn.example.com/general-main.jpg');

  // Product with zero images handles safely without throwing
  const emptyProduct = { id: 'empty', images: [], product_images: [] };
  assert.equal(getMainProductImage(emptyProduct), '');
  assert.deepEqual(getProductGalleryForColor(emptyProduct, 'أسود').images, []);

  // Removing main image from drafts safely promotes new index 0 as main
  const { drafts } = buildDraftImagesFromProduct(partialColorProduct);
  const afterRemove = syncDraftOrdering(drafts.filter((_, idx) => idx !== 1), null);
  assert.equal(afterRemove.drafts.length, 1);
  assert.equal(afterRemove.drafts[0].is_main, true);
});
