-- Migration 0001: AMAL Authoritative Multi-Tenant Neon PostgreSQL Schema & Row-Level Security (RLS)
-- Safe, idempotent DDL reconciling Android, Web, and Central Backend entities.
-- Apply first to a Neon staging branch; never run destructive statements on production without approval.

BEGIN;

-- gen_random_uuid() is built into PostgreSQL 13+ core (Neon & PGlite compatible without pgcrypto)

-- 0. Migration Version Tracking
CREATE TABLE IF NOT EXISTS amal_schema_migrations (
    version VARCHAR(32) PRIMARY KEY,
    description VARCHAR(240) NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Unified Identity Table (Firebase UID is the single auth identity across Android & Web)
CREATE TABLE IF NOT EXISTS amal_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    firebase_uid VARCHAR(128) NOT NULL UNIQUE,
    email VARCHAR(120) UNIQUE,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    display_name VARCHAR(80) NOT NULL,
    global_role VARCHAR(40) NOT NULL DEFAULT 'BUSINESS_OWNER',
    language_code VARCHAR(4) NOT NULL DEFAULT 'EN' CHECK (language_code IN ('EN', 'AM', 'OM')),
    currency_code VARCHAR(4) NOT NULL DEFAULT 'ETB' CHECK (currency_code IN ('ETB', 'USD', 'EUR')),
    account_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'SUSPENDED')),
    loyalty_points BIGINT NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Business Categories Reference
CREATE TABLE IF NOT EXISTS amal_business_categories (
    code VARCHAR(30) PRIMARY KEY,
    display_name VARCHAR(80) NOT NULL,
    default_order_type VARCHAR(20) NOT NULL CHECK (default_order_type IN ('RESTAURANT', 'HOTEL', 'MARKETPLACE', 'SERVICE')),
    supports_booking BOOLEAN NOT NULL DEFAULT FALSE,
    active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO amal_business_categories (code, display_name, default_order_type, supports_booking)
VALUES
    ('HOTEL', 'Hotel & Hospitality', 'HOTEL', TRUE),
    ('RESTAURANT', 'Restaurant & Dining', 'RESTAURANT', TRUE),
    ('CAFE', 'Coffee House & Café', 'RESTAURANT', FALSE),
    ('BAKERY', 'Bakery & Pastry', 'RESTAURANT', FALSE),
    ('JUICE', 'Juice & Beverage Bar', 'RESTAURANT', FALSE),
    ('FAST_FOOD', 'Fast Food & Takeaway', 'RESTAURANT', FALSE),
    ('RETAIL', 'Retail Store', 'MARKETPLACE', FALSE),
    ('GROCERY', 'Grocery & Mini-Market', 'MARKETPLACE', FALSE),
    ('SERVICE', 'Professional Service', 'SERVICE', TRUE)
ON CONFLICT (code) DO NOTHING;

-- 3. Business Tenants (Corporate & Multi-Branch Organizations)
CREATE TABLE IF NOT EXISTS amal_tenants (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('ten_' || replace(gen_random_uuid()::text, '-', '')),
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    slug VARCHAR(120) NOT NULL UNIQUE,
    subscription_tier VARCHAR(20) NOT NULL DEFAULT 'STANDARD' CHECK (subscription_tier IN ('STANDARD', 'PREMIUM', 'PREMIUM_PLUS')),
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'PENDING')),
    country_code VARCHAR(4) NOT NULL DEFAULT 'ET',
    default_currency VARCHAR(4) NOT NULL DEFAULT 'ETB' CHECK (default_currency IN ('ETB', 'USD', 'EUR')),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Businesses (Operating Venues / Storefronts inside a Tenant)
CREATE TABLE IF NOT EXISTS amal_businesses (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('biz_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) REFERENCES amal_tenants(id) ON DELETE RESTRICT,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(30) NOT NULL REFERENCES amal_business_categories(code),
    branch_count INTEGER NOT NULL DEFAULT 1 CHECK (branch_count >= 1 AND branch_count <= 500),
    subscription_tier VARCHAR(20) NOT NULL DEFAULT 'STANDARD' CHECK (subscription_tier IN ('STANDARD', 'PREMIUM', 'PREMIUM_PLUS')),
    approval_status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'SUSPENDED')),
    address VARCHAR(240) NOT NULL,
    phone VARCHAR(40) NOT NULL,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    storefront_theme VARCHAR(60),
    storefront_headline VARCHAR(200),
    opening_hours VARCHAR(120),
    ordering_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    booking_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Business Ownership (Corporate / Multi-Partner Equity & Authority)
CREATE TABLE IF NOT EXISTS amal_business_ownership (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    ownership_percent NUMERIC(5, 2) NOT NULL DEFAULT 100.00 CHECK (ownership_percent > 0 AND ownership_percent <= 100),
    is_primary_owner BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (business_id, owner_user_id)
);

-- 6. Branches
CREATE TABLE IF NOT EXISTS amal_branches (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('br_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    address VARCHAR(240) NOT NULL,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Tenant Memberships (RBAC across Tenant & Branches)
CREATE TABLE IF NOT EXISTS amal_tenant_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE CASCADE,
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) REFERENCES amal_businesses(id) ON DELETE CASCADE,
    branch_id VARCHAR(128) REFERENCES amal_branches(id) ON DELETE SET NULL,
    role_code VARCHAR(40) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, tenant_id, role_code)
);

-- 8. Employees
CREATE TABLE IF NOT EXISTS amal_employees (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('emp_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    branch_id VARCHAR(128) REFERENCES amal_branches(id) ON DELETE SET NULL,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    user_id UUID REFERENCES amal_users(id) ON DELETE SET NULL,
    full_name VARCHAR(100) NOT NULL,
    role_code VARCHAR(40) NOT NULL,
    phone VARCHAR(40) NOT NULL,
    shift_status VARCHAR(20) NOT NULL DEFAULT 'ON_SHIFT',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Product Categories
CREATE TABLE IF NOT EXISTS amal_product_categories (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('pcat_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    name VARCHAR(80) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (business_id, name)
);

-- 10. Products, Services & Rooms
CREATE TABLE IF NOT EXISTS amal_products (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('prod_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    branch_id VARCHAR(128) REFERENCES amal_branches(id) ON DELETE SET NULL,
    category_id VARCHAR(128) REFERENCES amal_product_categories(id) ON DELETE SET NULL,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    item_type VARCHAR(20) NOT NULL CHECK (item_type IN ('PRODUCT', 'SERVICE', 'ROOM')),
    category_name VARCHAR(80) NOT NULL,
    name VARCHAR(140) NOT NULL,
    description VARCHAR(500),
    price_etb NUMERIC(14, 2) NOT NULL CHECK (price_etb >= 0),
    sku VARCHAR(64) NOT NULL,
    stock_qty BIGINT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
    low_stock_threshold BIGINT NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
    variants_text VARCHAR(200),
    addons_text VARCHAR(200),
    available BOOLEAN NOT NULL DEFAULT TRUE,
    approved BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner_user_id, sku)
);

-- 11. Inventory Ledger (Atomic stock levels & audit trail)
CREATE TABLE IF NOT EXISTS amal_inventory_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    product_id VARCHAR(128) NOT NULL REFERENCES amal_products(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    delta_qty BIGINT NOT NULL,
    resulting_qty BIGINT NOT NULL CHECK (resulting_qty >= 0),
    reason VARCHAR(80) NOT NULL,
    reference_id VARCHAR(128),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Customers CRM & Loyalty
CREATE TABLE IF NOT EXISTS amal_customers (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('cust_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    user_id UUID REFERENCES amal_users(id) ON DELETE SET NULL,
    full_name VARCHAR(120) NOT NULL,
    phone VARCHAR(40),
    email VARCHAR(120),
    loyalty_points BIGINT NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Orders & Bookings
CREATE TABLE IF NOT EXISTS amal_orders (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('ord_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE RESTRICT,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE RESTRICT,
    branch_id VARCHAR(128) REFERENCES amal_branches(id) ON DELETE SET NULL,
    customer_id VARCHAR(128) REFERENCES amal_customers(id) ON DELETE SET NULL,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    order_type VARCHAR(20) NOT NULL CHECK (order_type IN ('RESTAURANT', 'HOTEL', 'MARKETPLACE', 'SERVICE')),
    customer_name VARCHAR(120) NOT NULL,
    table_or_room_ref VARCHAR(80),
    items_summary VARCHAR(500) NOT NULL,
    total_etb NUMERIC(14, 2) NOT NULL CHECK (total_etb >= 0),
    status VARCHAR(30) NOT NULL CHECK (status IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED')),
    payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('TELEBIRR', 'CBE_BIRR', 'BANK_TRANSFER', 'CASH')),
    payment_status VARCHAR(30) NOT NULL CHECK (payment_status IN ('UNPAID', 'PENDING_VERIFICATION', 'RECORDED', 'REFUNDED')),
    tx_reference VARCHAR(120),
    delivery_agent_name VARCHAR(100),
    version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Order Line Items
CREATE TABLE IF NOT EXISTS amal_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE RESTRICT,
    order_id VARCHAR(128) NOT NULL REFERENCES amal_orders(id) ON DELETE CASCADE,
    product_id VARCHAR(128) NOT NULL REFERENCES amal_products(id) ON DELETE RESTRICT,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    product_name VARCHAR(140) NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_etb NUMERIC(14, 2) NOT NULL CHECK (unit_price_etb >= 0),
    line_total_etb NUMERIC(14, 2) NOT NULL CHECK (line_total_etb >= 0)
);

-- 15. Payments & Settlements
CREATE TABLE IF NOT EXISTS amal_payments (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('pay_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE RESTRICT,
    order_id VARCHAR(128) NOT NULL REFERENCES amal_orders(id) ON DELETE RESTRICT,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    amount_etb NUMERIC(14, 2) NOT NULL CHECK (amount_etb > 0),
    currency_code VARCHAR(4) NOT NULL DEFAULT 'ETB' CHECK (currency_code IN ('ETB', 'USD', 'EUR')),
    payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('TELEBIRR', 'CBE_BIRR', 'BANK_TRANSFER', 'CASH')),
    tx_reference VARCHAR(120) NOT NULL,
    verification_status VARCHAR(30) NOT NULL CHECK (verification_status IN ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'REFUNDED')),
    verified_by_user_id UUID REFERENCES amal_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, tx_reference)
);

-- 16. Subscriptions & SaaS Entitlements
CREATE TABLE IF NOT EXISTS amal_subscriptions (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('sub_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    tier VARCHAR(20) NOT NULL CHECK (tier IN ('STANDARD', 'PREMIUM', 'PREMIUM_PLUS')),
    status VARCHAR(20) NOT NULL CHECK (status IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED')),
    max_branches INTEGER NOT NULL CHECK (max_branches >= 1),
    max_products INTEGER NOT NULL CHECK (max_products >= 1),
    trial_ends_at TIMESTAMPTZ,
    current_period_end TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. QR Codes, Marketing, Support Tickets, Immutable Audit Logs
CREATE TABLE IF NOT EXISTS amal_qr_codes (
    id VARCHAR(128) PRIMARY KEY,
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    target_type VARCHAR(20) NOT NULL,
    label VARCHAR(100) NOT NULL,
    destination_uri VARCHAR(300) NOT NULL,
    scan_count BIGINT NOT NULL DEFAULT 0 CHECK (scan_count >= 0),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS amal_marketing_campaigns (
    id VARCHAR(128) PRIMARY KEY,
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    title VARCHAR(120) NOT NULL,
    promo_code VARCHAR(40) NOT NULL,
    discount_percent INTEGER NOT NULL CHECK (discount_percent BETWEEN 0 AND 100),
    loyalty_points_bonus INTEGER NOT NULL CHECK (loyalty_points_bonus >= 0),
    channel VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL,
    redemptions_count BIGINT NOT NULL DEFAULT 0 CHECK (redemptions_count >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS amal_support_tickets (
    id VARCHAR(128) PRIMARY KEY,
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    subject VARCHAR(140) NOT NULL,
    message VARCHAR(1000) NOT NULL,
    priority VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS amal_audit_logs (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('aud_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) REFERENCES amal_tenants(id) ON DELETE RESTRICT,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    actor_firebase_uid VARCHAR(128) NOT NULL,
    actor_role VARCHAR(60) NOT NULL,
    action VARCHAR(120) NOT NULL,
    target_type VARCHAR(60) NOT NULL,
    target_id VARCHAR(128) NOT NULL,
    details VARCHAR(500) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Idempotent Synchronization & Conflict Ledger
CREATE TABLE IF NOT EXISTS amal_sync_idempotency_keys (
    idempotency_key VARCHAR(200) PRIMARY KEY,
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE CASCADE,
    entity_type VARCHAR(40) NOT NULL,
    entity_id VARCHAR(128) NOT NULL,
    response_code INTEGER NOT NULL DEFAULT 200,
    response_json TEXT,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. Strict Row-Level Security (RLS) Tenant Isolation
ALTER TABLE amal_tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_business_ownership ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_inventory_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_marketing_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_audit_logs ENABLE ROW LEVEL SECURITY;

-- Policy helper expression: owner matches current user OR platform super admin set by backend
CREATE POLICY tenant_isolation_tenants ON amal_tenants
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_businesses ON amal_businesses
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_ownership ON amal_business_ownership
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_branches ON amal_branches
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_memberships ON amal_tenant_memberships
    USING (user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_employees ON amal_employees
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_product_categories ON amal_product_categories
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_products ON amal_products
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_inventory ON amal_inventory_ledger
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_customers ON amal_customers
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_orders ON amal_orders
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_order_items ON amal_order_items
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_payments ON amal_payments
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_subscriptions ON amal_subscriptions
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_qr ON amal_qr_codes
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_campaigns ON amal_marketing_campaigns
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_tickets ON amal_support_tickets
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

CREATE POLICY tenant_isolation_audits ON amal_audit_logs
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
           OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN'));

INSERT INTO amal_schema_migrations (version, description)
VALUES ('0001', 'Initial AMAL multi-tenant schema with RLS, inventory ledger, payments, subscriptions, and idempotency')
ON CONFLICT (version) DO NOTHING;

COMMIT;
