import { ServiceUnavailableError, UnauthorizedError } from "../errors.js";
import { VerifiedFirebaseToken } from "../types.js";

export interface JwkKey extends JsonWebKey {
  kid: string;
  alg?: string;
  use?: string;
}

export interface JwksProvider {
  getKeys(): Promise<JwkKey[]>;
}

const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

export class RemoteFirebaseJwksProvider implements JwksProvider {
  private cachedKeys: JwkKey[] = [];
  private expiresAtMs = 0;

  async getKeys(): Promise<JwkKey[]> {
    const now = Date.now();
    if (this.cachedKeys.length > 0 && now < this.expiresAtMs) {
      return this.cachedKeys;
    }

    const res = await fetch(FIREBASE_JWKS_URL, {
      headers: { Accept: "application/json" }
    });
    if (!res.ok) {
      throw new ServiceUnavailableError("Unable to fetch Firebase public signing keys.");
    }

    const cacheControl = res.headers.get("cache-control") ?? "";
    const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
    const maxAgeSec = maxAgeMatch?.[1] ? Number.parseInt(maxAgeMatch[1], 10) : 3600;

    const payload = (await res.json()) as { keys?: JwkKey[] };
    if (!Array.isArray(payload.keys) || payload.keys.length === 0) {
      throw new ServiceUnavailableError("Firebase JWKS response contained no keys.");
    }

    this.cachedKeys = payload.keys;
    this.expiresAtMs = now + Math.max(60, maxAgeSec) * 1000;
    return this.cachedKeys;
  }
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = base64UrlToUint8Array(segment);
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json) as T;
}

export interface FirebaseJwtVerifier {
  verify(token: string, expectedProjectId: string, nowEpochSec?: number): Promise<VerifiedFirebaseToken>;
}

export class WebCryptoFirebaseJwtVerifier implements FirebaseJwtVerifier {
  constructor(private readonly jwksProvider: JwksProvider = new RemoteFirebaseJwksProvider()) {}

  async verify(
    token: string,
    expectedProjectId: string,
    nowEpochSec = Math.floor(Date.now() / 1000)
  ): Promise<VerifiedFirebaseToken> {
    if (!expectedProjectId || !expectedProjectId.trim()) {
      throw new ServiceUnavailableError(
        "Server configuration incomplete: FIREBASE_PROJECT_ID is not set.",
        "MISSING_FIREBASE_PROJECT_ID"
      );
    }

    const parts = token.split(".");
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new UnauthorizedError("Malformed Bearer JWT.", "INVALID_TOKEN_FORMAT");
    }

    let header: { alg?: string; kid?: string; typ?: string };
    let claims: Record<string, unknown>;
    try {
      header = decodeBase64UrlJson(parts[0]);
      claims = decodeBase64UrlJson(parts[1]);
    } catch {
      throw new UnauthorizedError("Unreadable JWT header or payload.", "INVALID_TOKEN_ENCODING");
    }

    if (header.alg !== "RS256" || !header.kid) {
      throw new UnauthorizedError("Unsupported JWT signing algorithm or missing kid.", "INVALID_TOKEN_ALG");
    }

    const keys = await this.jwksProvider.getKeys();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      throw new UnauthorizedError("Unknown Firebase signing key ID.", "UNKNOWN_KEY_ID");
    }

    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const signatureBytes = base64UrlToUint8Array(parts[2]);

    const signatureValid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      cryptoKey,
      signatureBytes,
      signedData
    );
    if (!signatureValid) {
      throw new UnauthorizedError("Invalid Firebase ID token signature.", "INVALID_SIGNATURE");
    }

    const exp = typeof claims.exp === "number" ? claims.exp : 0;
    const iat = typeof claims.iat === "number" ? claims.iat : 0;
    const sub = typeof claims.sub === "string" ? claims.sub.trim() : "";
    const aud = typeof claims.aud === "string" ? claims.aud : "";
    const iss = typeof claims.iss === "string" ? claims.iss : "";
    const expectedIss = `https://securetoken.google.com/${expectedProjectId}`;

    if (exp <= nowEpochSec) {
      throw new UnauthorizedError("Firebase ID token has expired.", "TOKEN_EXPIRED");
    }
    if (iat > nowEpochSec + 300) {
      throw new UnauthorizedError("Firebase ID token issued-at timestamp is invalid.", "TOKEN_NOT_YET_VALID");
    }
    if (aud !== expectedProjectId || iss !== expectedIss) {
      throw new UnauthorizedError("Firebase ID token audience or issuer mismatch.", "INVALID_TOKEN_CLAIMS");
    }
    if (!sub || sub.length > 128) {
      throw new UnauthorizedError("Firebase ID token missing valid subject.", "MISSING_SUBJECT");
    }

    return {
      uid: sub,
      email: typeof claims.email === "string" ? claims.email : null,
      emailVerified: claims.email_verified === true,
      name: typeof claims.name === "string" ? claims.name : null,
      issuer: iss,
      audience: aud,
      issuedAt: iat,
      expiresAt: exp
    };
  }
}

export function extractBearerToken(authHeader: string | null): string {
  if (!authHeader) {
    throw new UnauthorizedError("Missing Authorization header.", "MISSING_AUTH_HEADER");
  }
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim());
  if (!match || !match[1]) {
    throw new UnauthorizedError("Authorization header must use Bearer <token>.", "INVALID_AUTH_SCHEME");
  }
  return match[1];
}

export async function verifyInternalWorkerSignature(
  secret: string | undefined,
  timestampHeader: string | null,
  signatureHeader: string | null,
  bodyText: string
): Promise<boolean> {
  if (!secret || !timestampHeader || !signatureHeader) return false;
  const ts = Number.parseInt(timestampHeader, 10);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    return false;
  }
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
    new TextEncoder().encode(`${timestampHeader}.${bodyText}`)
  );
  const expectedHex = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (expectedHex.length !== signatureHeader.length) return false;
  let diff = 0;
  for (let i = 0; i < expectedHex.length; i++) {
    diff |= expectedHex.charCodeAt(i) ^ signatureHeader.charCodeAt(i);
  }
  return diff === 0;
}
