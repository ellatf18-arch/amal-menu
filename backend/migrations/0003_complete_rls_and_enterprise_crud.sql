-- Migration 0003: Complete FORCE RLS Coverage (amal_sync_idempotency_keys + amal_users),
-- Membership-Aware Policies for Enterprise Modules (Categories, Customers, QR, Campaigns, Tickets),
-- & Least-Privilege Grant Tightening
-- Safe, idempotent DDL. Apply to Neon staging branch before production.

BEGIN;

-- 1. Enable & FORCE Row-Level Security on remaining tenant & identity tables
ALTER TABLE amal_sync_idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_sync_idempotency_keys FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_idempotency ON amal_sync_idempotency_keys;
CREATE POLICY tenant_isolation_idempotency ON amal_sync_idempotency_keys
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_sync_idempotency_keys.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    )
    WITH CHECK (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_sync_idempotency_keys.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

-- 2. Enable & FORCE Row-Level Security on amal_users (identity registry)
-- Scoped so normal tenant sessions see only their own user row or admin; auth bootstrap uses AUTH_BOOTSTRAP scope.
ALTER TABLE amal_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE amal_users FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_users ON amal_users;
CREATE POLICY tenant_isolation_users ON amal_users
    USING (
        id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) IN ('AUTH_BOOTSTRAP', 'EMPLOYEE_INVITE_ACCEPT')
    )
    WITH CHECK (
        id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) = 'AUTH_BOOTSTRAP'
    );

-- 3. Upgrade enterprise module RLS policies to support active tenant memberships safely
DROP POLICY IF EXISTS tenant_isolation_ownership ON amal_business_ownership;
CREATE POLICY tenant_isolation_ownership ON amal_business_ownership
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_businesses b
            JOIN amal_tenant_memberships m ON m.tenant_id = b.tenant_id
            WHERE b.id = amal_business_ownership.business_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_memberships ON amal_tenant_memberships;
CREATE POLICY tenant_isolation_memberships ON amal_tenant_memberships
    USING (
        user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenants t
            WHERE t.id = amal_tenant_memberships.tenant_id
              AND t.owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        )
        OR current_setting('app.current_scope', TRUE) = 'EMPLOYEE_INVITE_ACCEPT'
    );

DROP POLICY IF EXISTS tenant_isolation_product_categories ON amal_product_categories;
CREATE POLICY tenant_isolation_product_categories ON amal_product_categories
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) = 'MARKETPLACE_DISCOVERY'
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_product_categories.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_customers ON amal_customers;
CREATE POLICY tenant_isolation_customers ON amal_customers
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_customers.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_qr ON amal_qr_codes;
CREATE POLICY tenant_isolation_qr ON amal_qr_codes
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) = 'QR_SCAN_RECORD'
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_qr_codes.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_campaigns ON amal_marketing_campaigns;
CREATE POLICY tenant_isolation_campaigns ON amal_marketing_campaigns
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_marketing_campaigns.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_isolation_tickets ON amal_support_tickets;
CREATE POLICY tenant_isolation_tickets ON amal_support_tickets
    USING (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR EXISTS (
            SELECT 1 FROM amal_tenant_memberships m
            WHERE m.tenant_id = amal_support_tickets.tenant_id
              AND m.user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
              AND m.active = TRUE
        )
    );

DROP POLICY IF EXISTS tenant_insert_audits ON amal_audit_logs;
CREATE POLICY tenant_insert_audits ON amal_audit_logs
    FOR INSERT
    WITH CHECK (
        owner_user_id = NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID
        OR current_setting('app.current_role', TRUE) IN ('PLATFORM_ADMIN', 'PLATFORM_SUPER_ADMIN')
        OR current_setting('app.current_scope', TRUE) IN (
            'AUTH_BOOTSTRAP',
            'CUSTOMER_CHECKOUT',
            'CUSTOMER_PAYMENT_SUBMIT',
            'PAYMENT_WEBHOOK_VERIFIER',
            'EMPLOYEE_INVITE_ACCEPT',
            'QR_SCAN_RECORD'
        )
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

-- 4. Revoke excessive DELETE grants on append/audit/identity ledgers for runtime role
REVOKE DELETE ON amal_users, amal_webhook_events, amal_payment_refunds FROM amal_app;

-- 5. Supporting indexes for enterprise queries
CREATE INDEX IF NOT EXISTS idx_amal_qr_codes_tenant_biz ON amal_qr_codes(tenant_id, business_id);
CREATE INDEX IF NOT EXISTS idx_amal_campaigns_tenant_biz ON amal_marketing_campaigns(tenant_id, business_id);
CREATE INDEX IF NOT EXISTS idx_amal_tickets_tenant_status ON amal_support_tickets(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_amal_customers_tenant ON amal_customers(tenant_id);
CREATE INDEX IF NOT EXISTS idx_amal_product_categories_tenant ON amal_product_categories(tenant_id, business_id);

INSERT INTO amal_schema_migrations (version, description)
VALUES ('0003', 'Complete FORCE ROW LEVEL SECURITY on amal_sync_idempotency_keys and amal_users, membership-aware policies for all tenant tables, and least-privilege grant tightening')
ON CONFLICT (version) DO NOTHING;

COMMIT;
