-- ==============================================================================
-- TRION.WEAR.OFF — Reset Test Data (تصفير البيانات الوهمية والتجريبية)
-- Target: Supabase Dashboard → SQL Editor
-- 
-- ماذا يفعل هذا الأمر؟
-- 1. يحذف المنتجات الوهمية (Classic Hoodie, Oversized T-Shirt) وتفريعاتها
-- 2. يحذف الطلبيات التجريبية (Orders & Order Items)
-- 3. يحذف بيانات الزبائن الوهميين (Customers)
--
-- ما الذي يحافظ عليه ولا يلمسه أبداً؟
-- ✅ حساب المدير والأدمن (profiles & auth.users)
-- ✅ إعدادات المتجر ورسوم التوصيل 500 دج ورقم الهاتف (store_settings)
-- ✅ جميع الدوال والتريغرز وسياسات الأمان (Functions, Triggers & RLS Policies)
-- ==============================================================================

TRUNCATE TABLE 
  public.order_items,
  public.orders,
  public.customers,
  public.product_variants,
  public.products
CASCADE;
