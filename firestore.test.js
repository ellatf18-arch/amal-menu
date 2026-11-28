const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const ALICE_UID = "alice_jimma_owner";
const BOB_UID = "bob_customer";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

test("Unauthenticated user cannot read or write user profiles, businesses, or marketplace", async () => {
  const unauthDb = testEnv.unauthenticatedContext().firestore();
  const now = new Date(Date.now() - 1000);
  await assertFails(unauthDb.collection("users").doc(ALICE_UID).get());
  await assertFails(unauthDb.collection("public_marketplace").where("available", "==", true).get());
  await assertFails(
    unauthDb.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      displayName: "Unauth",
      activeRole: "CUSTOMER",
      languageCode: "EN",
      currencyCode: "ETB",
      accountStatus: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    })
  );
});

test("Customer cannot self-assign PLATFORM_ADMIN or PLATFORM_SUPER_ADMIN", async () => {
  const bobDb = testEnv.authenticatedContext(BOB_UID, { email: "bob@example.com", email_verified: true }).firestore();
  const now = new Date(Date.now() - 1000);
  await assertFails(
    bobDb.collection("users").doc(BOB_UID).set({
      userId: BOB_UID,
      displayName: "Bob Escalator",
      activeRole: "PLATFORM_SUPER_ADMIN",
      languageCode: "EN",
      currencyCode: "ETB",
      accountStatus: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    })
  );
});

test("User profile creation, update, and shadow field rejection work as expected", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID, { email: "alice@example.com", email_verified: true }).firestore();
  const created = new Date(Date.now() - 10000);

  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).set({
      userId: ALICE_UID,
      displayName: "Abebe Bikila",
      email: "alice@example.com",
      activeRole: "RESTAURANT_OWNER",
      languageCode: "OM",
      currencyCode: "ETB",
      accountStatus: "ACTIVE",
      loyaltyPoints: 120,
      createdAt: created,
      updatedAt: created,
    })
  );

  // Reject ghost field
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).update({
      isVerified: true,
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Reject status tampering
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).update({
      accountStatus: "SUSPENDED",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Valid update
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).update({
      languageCode: "AM",
      updatedAt: new Date(Date.now() - 500),
    })
  );
});

test("Tenant isolation & pending approval: Bob cannot hijack Alice's business and non-admin cannot self-approve", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 5000);

  // Non-admin client cannot self-approve a business on creation
  await assertFails(
    aliceDb.collection("users").doc(ALICE_UID).collection("businesses").doc("biz_self_approved").set({
      ownerId: ALICE_UID,
      name: "Unauthorized Self Approved",
      category: "CAFE",
      branchCount: 1,
      subscriptionTier: "PREMIUM",
      approvalStatus: "APPROVED",
      address: "Awetu Street, Jimma",
      phone: "+251911000111",
      latitude: 7.6739,
      longitude: 36.8344,
      orderingEnabled: true,
      bookingEnabled: false,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Valid PENDING business creation succeeds
  await assertSucceeds(
    aliceDb.collection("users").doc(ALICE_UID).collection("businesses").doc("biz_1").set({
      ownerId: ALICE_UID,
      name: "Kaffa Heritage Roastery",
      category: "CAFE",
      branchCount: 1,
      subscriptionTier: "PREMIUM",
      approvalStatus: "PENDING",
      address: "Awetu Street, Jimma",
      phone: "+251911000111",
      latitude: 7.6739,
      longitude: 36.8344,
      orderingEnabled: true,
      bookingEnabled: false,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Self-assignable CAFE_OWNER & BRANCH_MANAGER roles succeed
  await assertSucceeds(
    bobDb.collection("users").doc(BOB_UID).set({
      userId: BOB_UID,
      displayName: "Bob Manager",
      activeRole: "BRANCH_MANAGER",
      languageCode: "EN",
      currencyCode: "ETB",
      accountStatus: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    })
  );

  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("businesses").get());
  await assertFails(bobDb.collection("users").doc(ALICE_UID).collection("businesses").doc("biz_1").get());
  await assertFails(
    bobDb.collection("users").doc(ALICE_UID).collection("businesses").doc("biz_1").update({
      name: "Hijacked",
      updatedAt: new Date(Date.now() - 1000),
    })
  );
});

test("Order terminal state lock, CHAPA method, blocked client RECORDED escalation & immutable audit logs", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const adminDb = testEnv.authenticatedContext("platform_admin_uid", {
    email: "eliastofik123@gmail.com",
    email_verified: true,
  }).firestore();
  const now = new Date(Date.now() - 5000);

  const orderRef = aliceDb.collection("users").doc(ALICE_UID).collection("orders").doc("ord_1");
  await assertSucceeds(
    orderRef.set({
      ownerId: ALICE_UID,
      businessId: "biz_1",
      orderType: "RESTAURANT",
      customerName: "Chaltu",
      tableOrRoomRef: "Table 4",
      itemsSummary: "2x Jimma Macchiato, 1x Chechebsa",
      totalEtb: 420.0,
      status: "PENDING",
      paymentMethod: "CHAPA",
      paymentStatus: "PENDING_VERIFICATION",
      txReference: "CHAPA-998123",
      createdAt: now,
      updatedAt: now,
    })
  );

  // Non-admin client CANNOT mark order paymentStatus as RECORDED or REFUNDED
  await assertFails(
    orderRef.update({
      status: "COMPLETED",
      paymentStatus: "RECORDED",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Admin / backend verifier CAN settle paymentStatus to RECORDED
  await assertSucceeds(
    adminDb.collection("users").doc(ALICE_UID).collection("orders").doc("ord_1").update({
      status: "COMPLETED",
      paymentStatus: "RECORDED",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Terminal state lock prevents mutation once COMPLETED
  await assertFails(
    orderRef.update({
      status: "PENDING",
      updatedAt: new Date(Date.now() - 500),
    })
  );

  // Audit logs are append-only
  const logRef = aliceDb.collection("users").doc(ALICE_UID).collection("audit_logs").doc("log_1");
  await assertSucceeds(
    logRef.set({
      ownerId: ALICE_UID,
      actorUid: ALICE_UID,
      actorRole: "RESTAURANT_OWNER",
      action: "ORDER_COMPLETED",
      targetType: "ORDER",
      targetId: "ord_1",
      details: "Completed Table 4 order",
      createdAt: now,
    })
  );
  await assertFails(logRef.update({ details: "Tampered" }));
  await assertFails(logRef.delete());
});

test("Public marketplace allows filtered available queries and blocks cross-owner writes", async () => {
  const aliceDb = testEnv.authenticatedContext(ALICE_UID).firestore();
  const bobDb = testEnv.authenticatedContext(BOB_UID).firestore();
  const now = new Date(Date.now() - 3000);

  await assertSucceeds(
    aliceDb.collection("public_marketplace").doc("lst_1").set({
      ownerId: ALICE_UID,
      businessId: "biz_1",
      businessName: "Kaffa Heritage Roastery",
      category: "CAFE",
      itemType: "PRODUCT",
      title: "Jimma Single-Origin Roasted Beans 500g",
      description: "Washed highland Arabica from Jimma zone",
      priceEtb: 850.0,
      latitude: 7.6739,
      longitude: 36.8344,
      city: "Jimma",
      available: true,
      createdAt: now,
      updatedAt: now,
    })
  );

  // Filtered available query succeeds for Bob
  await assertSucceeds(bobDb.collection("public_marketplace").where("available", "==", true).get());
  // Unfiltered query on public_marketplace fails (rules are not filters!)
  await assertFails(bobDb.collection("public_marketplace").get());
  // Bob cannot overwrite Alice's listing
  await assertFails(
    bobDb.collection("public_marketplace").doc("lst_1").update({
      priceEtb: 1.0,
      updatedAt: new Date(Date.now() - 500),
    })
  );
});
