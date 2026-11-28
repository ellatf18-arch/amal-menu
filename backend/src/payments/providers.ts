import { ServiceUnavailableError, UnauthorizedError, ValidationError } from "../errors.js";
import { PaymentMethod, PaymentProviderName, WorkerEnv } from "../types.js";
import { roundMoney } from "../validation/validators.js";

export interface VerifiedProviderWebhook {
  provider: PaymentProviderName;
  eventId: string;
  txReference: string;
  amountEtb: number;
  currencyCode: "ETB" | "USD" | "EUR";
  status: "SUCCESS" | "FAILED";
  payloadSha256: string;
}

export interface PaymentProviderAdapter {
  readonly provider: PaymentProviderName;
  readonly acceptedMethods: ReadonlySet<PaymentMethod>;
  verifyWebhook(params: {
    rawBody: string;
    headers: Headers;
    env: WorkerEnv;
    nowEpochSec?: number;
  }): Promise<VerifiedProviderWebhook>;
}

const ALLOWED_CURRENCIES = new Set(["ETB", "USD", "EUR"]);

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function signProviderWebhookPayload(
  secret: string,
  timestampSec: number,
  rawBody: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestampSec}.${rawBody}`)
  );
  return Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualHex(expectedHex: string, actualHex: string): boolean {
  const a = expectedHex.trim().toLowerCase();
  const b = actualHex.trim().toLowerCase();
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function parseCommonWebhookPayload(rawBody: string): {
  eventId: string;
  txReference: string;
  amountEtb: number;
  currencyCode: "ETB" | "USD" | "EUR";
  status: "SUCCESS" | "FAILED";
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new ValidationError("Webhook payload must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ValidationError("Webhook payload must be a JSON object.");
  }
  const obj = parsed as Record<string, unknown>;
  const eventId = typeof obj.eventId === "string" ? obj.eventId.trim() : "";
  const txReference = typeof obj.txReference === "string" ? obj.txReference.trim() : "";
  const amountEtb = typeof obj.amountEtb === "number" && Number.isFinite(obj.amountEtb) ? roundMoney(obj.amountEtb) : NaN;
  const currencyCodeRaw = typeof obj.currencyCode === "string" ? obj.currencyCode.trim().toUpperCase() : "ETB";
  const statusRaw = typeof obj.status === "string" ? obj.status.trim().toUpperCase() : "";

  if (!eventId || eventId.length > 160) {
    throw new ValidationError("Webhook payload missing valid eventId.");
  }
  if (!txReference || txReference.length > 120) {
    throw new ValidationError("Webhook payload missing valid txReference.");
  }
  if (!Number.isFinite(amountEtb) || amountEtb <= 0) {
    throw new ValidationError("Webhook payload missing valid positive amountEtb.");
  }
  if (!ALLOWED_CURRENCIES.has(currencyCodeRaw)) {
    throw new ValidationError("Webhook payload has unsupported currencyCode.");
  }
  if (statusRaw !== "SUCCESS" && statusRaw !== "FAILED") {
    throw new ValidationError("Webhook payload status must be SUCCESS or FAILED.");
  }

  return {
    eventId,
    txReference,
    amountEtb,
    currencyCode: currencyCodeRaw as "ETB" | "USD" | "EUR",
    status: statusRaw
  };
}

async function verifySignedWebhook(params: {
  provider: PaymentProviderName;
  secret: string | undefined;
  signatureHeader: string | null;
  timestampHeader: string | null;
  rawBody: string;
  nowEpochSec: number;
}): Promise<VerifiedProviderWebhook> {
  if (!params.secret || !params.secret.trim()) {
    throw new ServiceUnavailableError(
      `${params.provider} webhook secret is not configured on this worker.`,
      "PROVIDER_WEBHOOK_NOT_CONFIGURED"
    );
  }
  if (!params.signatureHeader || !params.timestampHeader) {
    throw new UnauthorizedError(
      `Missing ${params.provider} webhook signature or timestamp header.`,
      "INVALID_WEBHOOK_SIGNATURE"
    );
  }
  const ts = Number.parseInt(params.timestampHeader.trim(), 10);
  if (!Number.isFinite(ts) || Math.abs(params.nowEpochSec - ts) > 300) {
    throw new UnauthorizedError(
      `${params.provider} webhook timestamp is expired or outside replay window.`,
      "STALE_WEBHOOK_TIMESTAMP"
    );
  }
  const expectedSig = await signProviderWebhookPayload(params.secret, ts, params.rawBody);
  if (!timingSafeEqualHex(expectedSig, params.signatureHeader)) {
    throw new UnauthorizedError(
      `${params.provider} webhook HMAC signature verification failed.`,
      "INVALID_WEBHOOK_SIGNATURE"
    );
  }

  const parsed = parseCommonWebhookPayload(params.rawBody);
  const payloadSha256 = await sha256Hex(params.rawBody);
  return {
    provider: params.provider,
    ...parsed,
    payloadSha256
  };
}

export class TelebirrAdapter implements PaymentProviderAdapter {
  readonly provider: PaymentProviderName = "TELEBIRR";
  readonly acceptedMethods: ReadonlySet<PaymentMethod> = new Set(["TELEBIRR"]);

  verifyWebhook(params: {
    rawBody: string;
    headers: Headers;
    env: WorkerEnv;
    nowEpochSec?: number;
  }): Promise<VerifiedProviderWebhook> {
    return verifySignedWebhook({
      provider: this.provider,
      secret: params.env.TELEBIRR_WEBHOOK_SECRET,
      signatureHeader: params.headers.get("X-Telebirr-Signature"),
      timestampHeader: params.headers.get("X-Telebirr-Timestamp"),
      rawBody: params.rawBody,
      nowEpochSec: params.nowEpochSec ?? Math.floor(Date.now() / 1000)
    });
  }
}

export class CbeBirrAdapter implements PaymentProviderAdapter {
  readonly provider: PaymentProviderName = "CBE_BIRR";
  readonly acceptedMethods: ReadonlySet<PaymentMethod> = new Set(["CBE_BIRR", "BANK_TRANSFER"]);

  verifyWebhook(params: {
    rawBody: string;
    headers: Headers;
    env: WorkerEnv;
    nowEpochSec?: number;
  }): Promise<VerifiedProviderWebhook> {
    return verifySignedWebhook({
      provider: this.provider,
      secret: params.env.CBE_BIRR_WEBHOOK_SECRET,
      signatureHeader: params.headers.get("X-CbeBirr-Signature"),
      timestampHeader: params.headers.get("X-CbeBirr-Timestamp"),
      rawBody: params.rawBody,
      nowEpochSec: params.nowEpochSec ?? Math.floor(Date.now() / 1000)
    });
  }
}

export class ChapaAdapter implements PaymentProviderAdapter {
  readonly provider: PaymentProviderName = "CHAPA";
  readonly acceptedMethods: ReadonlySet<PaymentMethod> = new Set([
    "CHAPA",
    "TELEBIRR",
    "CBE_BIRR",
    "BANK_TRANSFER"
  ]);

  verifyWebhook(params: {
    rawBody: string;
    headers: Headers;
    env: WorkerEnv;
    nowEpochSec?: number;
  }): Promise<VerifiedProviderWebhook> {
    return verifySignedWebhook({
      provider: this.provider,
      secret: params.env.CHAPA_WEBHOOK_SECRET,
      signatureHeader: params.headers.get("X-Chapa-Signature") || params.headers.get("Chapa-Signature"),
      timestampHeader: params.headers.get("X-Chapa-Timestamp") || params.headers.get("X-Webhook-Timestamp"),
      rawBody: params.rawBody,
      nowEpochSec: params.nowEpochSec ?? Math.floor(Date.now() / 1000)
    });
  }
}

const ADAPTER_REGISTRY: Record<PaymentProviderName, PaymentProviderAdapter> = {
  TELEBIRR: new TelebirrAdapter(),
  CBE_BIRR: new CbeBirrAdapter(),
  CHAPA: new ChapaAdapter()
};

export function resolvePaymentProviderAdapter(rawProvider: string): PaymentProviderAdapter {
  const normalized = rawProvider.trim().toUpperCase().replace(/-/g, "_");
  if (normalized === "TELEBIRR" || normalized === "CBE_BIRR" || normalized === "CHAPA") {
    return ADAPTER_REGISTRY[normalized];
  }
  throw new ValidationError(`Unsupported payment provider '${rawProvider}'.`);
}
