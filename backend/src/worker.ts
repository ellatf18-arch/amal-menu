import { FirebaseJwtVerifier, WebCryptoFirebaseJwtVerifier } from "./auth/firebaseJwt.js";
import { NeonDataStore } from "./db/neonAdapter.js";
import { AmalDataStore } from "./db/store.js";
import { toErrorResponse } from "./errors.js";
import { buildCorsHeaders } from "./middleware/cors.js";
import { SlidingWindowRateLimiter } from "./middleware/rateLimit.js";
import { routeApiV1 } from "./routes/v1.js";
import { WorkerEnv } from "./types.js";

export interface AppHandlerDependencies {
  store?: AmalDataStore;
  jwtVerifier?: FirebaseJwtVerifier;
  rateLimiter?: SlidingWindowRateLimiter;
}

export function createAmalWorkerApp(deps: AppHandlerDependencies = {}) {
  const rateLimiter = deps.rateLimiter ?? new SlidingWindowRateLimiter();
  const jwtVerifier = deps.jwtVerifier ?? new WebCryptoFirebaseJwtVerifier();

  return {
    async fetch(request: Request, env: WorkerEnv): Promise<Response> {
      const requestId = crypto.randomUUID();
      const corsHeaders = buildCorsHeaders(request, env.ALLOWED_ORIGINS);

      if (request.method.toUpperCase() === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      try {
        const clientIp =
          request.headers.get("CF-Connecting-IP") ||
          request.headers.get("X-Forwarded-For") ||
          "local";
        const maxReq = Number.parseInt(env.RATE_LIMIT_MAX_REQUESTS || "120", 10) || 120;
        const windowSec = Number.parseInt(env.RATE_LIMIT_WINDOW_SECONDS || "60", 10) || 60;
        rateLimiter.check(clientIp, maxReq, windowSec);

        const url = new URL(request.url);
        const store = deps.store ?? new NeonDataStore(env.DATABASE_URL);
        const response = await routeApiV1(request, url, requestId, {
          store,
          jwtVerifier,
          env
        });

        const mergedHeaders = new Headers(response.headers);
        for (const [k, v] of Object.entries(corsHeaders)) {
          mergedHeaders.set(k, v);
        }
        return new Response(response.body, {
          status: response.status,
          headers: mergedHeaders
        });
      } catch (error) {
        const errResp = toErrorResponse(error, requestId);
        const mergedHeaders = new Headers(errResp.headers);
        for (const [k, v] of Object.entries(corsHeaders)) {
          mergedHeaders.set(k, v);
        }
        return new Response(errResp.body, {
          status: errResp.status,
          headers: mergedHeaders
        });
      }
    }
  };
}

const defaultWorker = createAmalWorkerApp();
export default defaultWorker;
