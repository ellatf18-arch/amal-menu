-- Migration 0002: Security Hardening, Non-Owner RLS Enforcement, Provider Webhooks, Refunds, Employee Invitations & Audit Immutability
-- Safe, idempotent DDL. Apply to Neon staging branch before production.

BEGIN;

-- 1. User session revocation timestamp support
ALTER TABLE amal_users
    ADD COLUMN IF NOT EXISTS min_token_iat BIGINT NOT NULL DEFAULT 0 CHECK (min_token_iat >= 0);

-- 2. Track order creator so authenticated customers can place & view their own marketplace orders under strict RLS
ALTER TABLE amal_orders
    ADD COLUMN IF NOT EXISTS created_by_user_id UUID REFERENCES amal_users(id) ON DELETE SET NULL;

ALTER TABLE amal_payments
    ADD COLUMN IF NOT EXISTS created_by_user_id UUID REFERENCES amal_users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS provider VARCHAR(30),
    ADD COLUMN IF NOT EXISTS provider_event_id VARCHAR(160),
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS refunded_by_user_id UUID REFERENCES amal_users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS refund_reason VARCHAR(300);

-- Allow CHAPA alongside TELEBIRR, CBE_BIRR, BANK_TRANSFER, CASH
ALTER TABLE amal_orders DROP CONSTRAINT IF EXISTS amal_orders_payment_method_check;
ALTER TABLE amal_orders
    ADD CONSTRAINT amal_orders_payment_method_check
    CHECK (payment_method IN ('TELEBIRR', 'CBE_BIRR', 'CHAPA', 'BANK_TRANSFER', 'CASH'));

ALTER TABLE amal_payments DROP CONSTRAINT IF EXISTS amal_payments_payment_method_check;
ALTER TABLE amal_payments
    ADD CONSTRAINT amal_payments_payment_method_check
    CHECK (payment_method IN ('TELEBIRR', 'CBE_BIRR', 'CHAPA', 'BANK_TRANSFER', 'CASH'));

-- 3. Provider Webhook Event Replay Ledger (Idempotency across Telebirr, CBE Birr & Chapa)
CREATE TABLE IF NOT EXISTS amal_webhook_events (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('whk_' || replace(gen_random_uuid()::text, '-', '')),
    provider VARCHAR(30) NOT NULL CHECK (provider IN ('TELEBIRR', 'CBE_BIRR', 'CHAPA')),
    event_id VARCHAR(160) NOT NULL,
    tx_reference VARCHAR(120) NOT NULL,
    payment_id VARCHAR(128) REFERENCES amal_payments(id) ON DELETE SET NULL,
    payload_sha256 VARCHAR(64) NOT NULL,
    processing_status VARCHAR(30) NOT NULL CHECK (processing_status IN ('PROCESSED', 'REJECTED', 'DUPLICATE')),
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (provider, event_id)
);

-- 4. Payment Refunds Ledger
CREATE TABLE IF NOT EXISTS amal_payment_refunds (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('ref_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE RESTRICT,
    payment_id VARCHAR(128) NOT NULL UNIQUE REFERENCES amal_payments(id) ON DELETE RESTRICT,
    order_id VARCHAR(128) NOT NULL REFERENCES amal_orders(id) ON DELETE RESTRICT,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    requested_by_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    amount_etb NUMERIC(14, 2) NOT NULL CHECK (amount_etb > 0),
    reason VARCHAR(300) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Employee Invitations (Tenant-scoped staff onboarding)
CREATE TABLE IF NOT EXISTS amal_employee_invitations (
    id VARCHAR(128) PRIMARY KEY DEFAULT ('inv_' || replace(gen_random_uuid()::text, '-', '')),
    tenant_id VARCHAR(128) NOT NULL REFERENCES amal_tenants(id) ON DELETE CASCADE,
    business_id VARCHAR(128) NOT NULL REFERENCES amal_businesses(id) ON DELETE CASCADE,
    branch_id VARCHAR(128) REFERENCES amal_branches(id) ON DELETE SET NULL,
    owner_user_id UUID NOT NULL REFERENCES amal_users(id) ON DELETE RESTRICT,
    invite_code VARCHAR(64) NOT NULL UNIQUE,
    email VARCHAR(120) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    role_code VARCHAR(40) NOT NULL,
    phone VARCHAR(40) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'REVOKED')),
    accepted_by_user_id UUID REFERENCES amal_users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    accepted_at TIMESTAMPTZ
);

-- 6. Append-Only Audit Log Immutability Trigger (Database-level enforcement)
CREATE OR REPLACE FUNCTION amal_prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'amal_audit_logs is append-only; % operation is prohibited', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_amal_audit_logs_immutable ON amal_audit_logs;
CREATE TRIGGER trg_amal_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON amal_audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION amal_prevent_audit_log_mutation();

-- 7. Enforce FORCE ROW LEVEL SECURITY on all tenant-owned tables (prevents table-owner bypass)
ALTER TABLE amal_tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_tenants FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_businesses FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_business_ownership ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_business_ownership FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_branches FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_tenant_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_employees FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_employee_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_employee_invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_product_categories FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_products FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_inventory_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_inventory_ledger FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_customers FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_orders FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_order_items FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_payments FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_payment_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_payment_refunds FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_qr_codes FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_marketing_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_marketing_campaigns FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_support_tickets FORCE ROW LEVEL SECURITY;
ALTER TABLE amal_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_audit_logs FORCE ROW LEVEL SECURITY;

-- 8. Membership-aware & Customer-safe RLS Policy Upgrades
DROP POLICY IF EXISTS tenant_isolation_tenants ON amal_tenants;
CREATE POLICY tenant_isolation_tenants ON amal_tenants
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_tenants.id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_businesses ON amal_businesses;
CREATE POLICY tenant_isolation_businesses ON amal_businesses
    FOR SELECT
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_businesses.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
        OR (
            current_setting('app.current_scope', TRUE) IN ('MARKETPLACE_DISCOVERY', 'CUSTOMER_CHECKOUT')
            AND approval_status = 'APPROVED'
            AND ordering_enabled = TRUE
        )
    );

CREATE POLICY tenant_write_businesses ON amal_businesses
    FOR ALL
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
    )
    WITH CHECK (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
    );

DROP POLICY IF EXISTS tenant_isolation_products ON amal_products;
CREATE POLICY tenant_isolation_products ON amal_products
    FOR SELECT
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_products.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
        OR (
            current_setting('app.current_scope', TRUE) IN ('MARKETPLACE_DISCOVERY', 'CUSTOMER_CHECKOUT')
            AND available = TRUE
            AND approved = TRUE
        )
    );

CREATE POLICY tenant_write_products ON amal_products
    FOR ALL
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) = 'CUSTOMER_CHECKOUT'
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_products.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    )
    WITH CHECK (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) = 'CUSTOMER_CHECKOUT'
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_products.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_inventory ON amal_inventory_ledger;
CREATE POLICY tenant_isolation_inventory ON amal_inventory_ledger
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) = 'CUSTOMER_CHECKOUT'
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_inventory_ledger.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_orders ON amal_orders;
CREATE POLICY tenant_isolation_orders ON amal_orders
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR created_by_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) = 'PAYMENT_WEBHOOK_VERIFIER'
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_orders.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_branches ON amal_branches;
CREATE POLICY tenant_isolation_branches ON amal_branches
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_branches.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_employees ON amal_employees;
CREATE POLICY tenant_isolation_employees ON amal_employees
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_employees.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_subscriptions ON amal_subscriptions;
CREATE POLICY tenant_isolation_subscriptions ON amal_subscriptions
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_subscriptions.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_order_items ON amal_order_items;
CREATE POLICY tenant_isolation_order_items ON amal_order_items
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_orders o
            WHERE o.id = amal_order_items.order_id
              AND (
                  o.created_by_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
                  OR EXISTS (
                      SELECT 1 FROM amal_tenant_memberships m
                      WHERE m.tenant_id = o.tenant_id
                        AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
                        AND m.active = TRUE
                  )
              )
        )
    );

DROP POLICY IF EXISTS tenant_isolation_payments ON amal_payments;
CREATE POLICY tenant_isolation_payments ON amal_payments
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR created_by_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) = 'PAYMENT_WEBHOOK_VERIFIER'
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_payments.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

CREATE POLICY tenant_isolation_refunds ON amal_payment_refunds
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR requested_by_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
    );

CREATE POLICY tenant_isolation_employee_invitations ON amal_employee_invitations
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR accepted_by_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR (
            current_setting('app.current_scope', TRUE) = 'EMPLOYEE_INVITE_ACCEPT'
            AND status = 'PENDING'
        )
    )
    WITH CHECK (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR accepted_by_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
    );

DROP POLICY IF EXISTS tenant_isolation_audits ON amal_audit_logs;
CREATE POLICY tenant_select_audits ON amal_audit_logs
    FOR SELECT
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR (
            tenant_id IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM amal_tenant_memberships m
                WHERE m.tenant_id = amal_audit_logs.tenant_id
                  AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
                  AND m.active = TRUE
            )
        )
    );

CREATE POLICY tenant_insert_audits ON amal_audit_logs
    FOR INSERT
    WITH CHECK (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) IN ('CUSTOMER_CHECKOUT', 'CUSTOMER_PAYMENT_SUBMIT', 'PAYMENT_WEBHOOK_VERIFIER', 'EMPLOYEE_INVITE_ACCEPT')
        OR (
            tenant_id IS NOT NULL
            AND EXISTS (
                SELECT 1 FROM amal_tenant_memberships m
                WHERE m.tenant_id = amal_audit_logs.tenant_id
                  AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
                  AND m.active = TRUE
            )
        )
    );

-- 9. Create non-owner, non-BYPASSRLS application DB role for runtime queries (Neon pooled role compatible)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'amal_app') THEN
        CREATE ROLE amal_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO amal_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    amal_users,
    amal_business_categories,
    amal_tenants,
    amal_businesses,
    amal_business_ownership,
    amal_branches,
    amal_tenant_memberships,
    amal_employees,
    amal_employee_invitations,
    amal_product_categories,
    amal_products,
    amal_inventory_ledger,
    amal_customers,
    amal_orders,
    amal_order_items,
    amal_payments,
    amal_payment_refunds,
    amal_webhook_events,
    amal_subscriptions,
    amal_qr_codes,
    amal_marketing_campaigns,
    amal_support_tickets,
    amal_sync_idempotency_keys
TO amal_app;

-- Least privilege: amal_app can only SELECT & INSERT on audit logs (never UPDATE or DELETE)
GRANT SELECT, INSERT ON amal_audit_logs TO amal_app;
GRANT SELECT ON amal_schema_migrations TO amal_app;

INSERT INTO amal_schema_migrations (version, description)
VALUES ('0002', 'Payment webhook verification & refunds, FORCE ROW LEVEL SECURITY, amal_app non-owner role, employee invitations, and append-only audit log trigger')
ON CONFLICT (version) DO NOTHING;

COMMIT;
