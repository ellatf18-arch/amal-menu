-- AMAL Authoritative Neon PostgreSQL Schema & Row-Level Security (RLS) Blueprint
-- Designed for 1:1 reconciliation with Android FirestoreModels & Room entities.
-- Apply to a staging Neon branch first; never execute destructive statements on production without approval.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Unified Identity Table (Single Auth Source of Truth via Firebase UID)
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

-- 2. Tenants / Businesses
CREATE TABLE IF NOT EXISTS amal_businesses (
    id VARCHAR(128) PRIMARY KEY,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(30) NOT NULL CHECK (category IN ('HOTEL', 'RESTAURANT', 'CAFE', 'BAKERY', 'JUICE', 'FAST_FOOD', 'RETAIL', 'GROCERY', 'SERVICE')),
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
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tenant Memberships (Branch & Role Permissions)
CREATE TABLE IF NOT EXISTS amal_tenant_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    branch_id VARCHAR(128),
    role_code VARCHAR(40) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, business_id, role_code)
);

-- 4. Branches
CREATE TABLE IF NOT EXISTS amal_branches (
    id VARCHAR(128) PRIMARY KEY,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    address VARCHAR(240) NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Catalog & Inventory (Enforces unique SKU per business owner)
CREATE TABLE IF NOT EXISTS amal_catalog_items (
    id VARCHAR(128) PRIMARY KEY,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    branch_id VARCHAR(128) REFERENCES amal_branches(id) ON DELETE SET NULL,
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
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner_user_id, sku)
);

-- 6. Orders, Bookings & Payment Reference Tracking
CREATE TABLE IF NOT EXISTS amal_orders (
    id VARCHAR(128) PRIMARY KEY,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE RESTRICT,
    branch_id VARCHAR(128) REFERENCES amal_branches(id) ON DELETE SET NULL,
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
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. QR Codes, Marketing, Employees, Support Tickets, Immutable Audit Logs
CREATE TABLE IF NOT EXISTS amal_qr_codes (
    id VARCHAR(128) PRIMARY KEY,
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

CREATE TABLE IF NOT EXISTS amal_employees (
    id VARCHAR(128) PRIMARY KEY,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    branch_id VARCHAR(128) REFERENCES amal_branches(id) ON DELETE SET NULL,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    full_name VARCHAR(100) NOT NULL,
    role_code VARCHAR(40) NOT NULL,
    phone VARCHAR(40) NOT NULL,
    shift_status VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS amal_support_tickets (
    id VARCHAR(128) PRIMARY KEY,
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
    id VARCHAR(128) PRIMARY KEY,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    actor_firebase_uid VARCHAR(128) NOT NULL,
    actor_role VARCHAR(60) NOT NULL,
    action VARCHAR(120) NOT NULL,
    target_type VARCHAR(60) NOT NULL,
    target_id VARCHAR(128) NOT NULL,
    details VARCHAR(500) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Idempotent Mobile-to-Neon Reconciliation Ledger
CREATE TABLE IF NOT EXISTS amal_sync_idempotency_keys (
    idempotency_key VARCHAR(200) PRIMARY KEY,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE CASCADE,
    entity_type VARCHAR(40) NOT NULL,
    entity_id VARCHAR(128) NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Strict Row-Level Security (RLS) Tenant Isolation
ALTER TABLE amal_businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_marketing_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_audit_logs ENABLE ROW LEVEL SECURITY;

-- Backend sets `SET LOCAL app.current_user_id = '<uuid>';` per authenticated request
CREATE POLICY tenant_isolation_businesses ON amal_businesses
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID);

CREATE POLICY tenant_isolation_branches ON amal_branches
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID);

CREATE POLICY tenant_isolation_catalog ON amal_catalog_items
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID);

CREATE POLICY tenant_isolation_orders ON amal_orders
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID);

CREATE POLICY tenant_isolation_qr ON amal_qr_codes
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID);

CREATE POLICY tenant_isolation_campaigns ON amal_marketing_campaigns
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID);

CREATE POLICY tenant_isolation_employees ON amal_employees
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID);

CREATE POLICY tenant_isolation_tickets ON amal_support_tickets
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID);

CREATE POLICY tenant_isolation_audits ON amal_audit_logs
    USING (owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID);

COMMIT;
