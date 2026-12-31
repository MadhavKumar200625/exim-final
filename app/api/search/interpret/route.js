import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { countries } from "@/lib/data";
import redis from "@/lib/redis";

const allowedFields = ["country", "type", "product", "hscode", "countryin", "port"];
const turnstileTestSiteKey = "1x00000000000000000000AA";
const turnstileTestSecretKey = "1x0000000000000000000000000000000AA";
const countryNames = Object.keys(countries);
const countryLookup = new Map(
  countryNames.map((name) => [normalizeName(name), name])
);

function normalizeName(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "'")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function nullableStringSchema() {
  return { anyOf: [{ type: "string" }, { type: "null" }] };
}

// Short wire keys keep the required structured response comfortably within the
// 100-token output ceiling. The route expands these to the existing UI fields.
const modelFields = {
  c: "country",
  t: "type",
  p: "product",
  h: "hscode",
  i: "countryin",
  o: "port",
};

const schema = {
  type: "object",
  additionalProperties: false,
  required: [...Object.keys(modelFields), "q"],
  properties: {
    c: nullableStringSchema(),
    t: { anyOf: [{ type: "string", enum: ["import", "export"] }, { type: "null" }] },
    p: nullableStringSchema(),
    h: nullableStringSchema(),
    i: nullableStringSchema(),
    o: nullableStringSchema(),
    q: { type: "number" },
  },
};

const systemPrompt = `Extract trade-search filters from the user's text in any language. Return only the schema. Keys: c=main country, t=import/export, p=product in concise English, h=HS code, i=partner country, o=port, q=confidence 0..1. Use null when absent or unclear. Use canonical English country names; preserve HS codes and port names. Main country is import destination or export origin; partner country is import origin or export destination. Never invent values. Lower q below 0.9 for any ambiguity. Set c and t when clear.`;

const rateLimitScript = `
local perMinute = redis.call('INCR', KEYS[1])
if perMinute == 1 then redis.call('EXPIRE', KEYS[1], 90) end
local perDay = redis.call('INCR', KEYS[2])
if perDay == 1 then redis.call('EXPIRE', KEYS[2], 172800) end
local globalMinute = redis.call('INCR', KEYS[3])
if globalMinute == 1 then redis.call('EXPIRE', KEYS[3], 90) end
local globalDay = redis.call('INCR', KEYS[4])
if globalDay == 1 then redis.call('EXPIRE', KEYS[4], 172800) end
return {perMinute, perDay, globalMinute, globalDay}
`;

function getClientIp(request) {
  const ip =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (ip) return ip;
  return process.env.NODE_ENV !== "production" ? "local-development" : "";
}

async function checkRateLimit(ip) {
  const ipHash = createHash("sha256").update(ip).digest("hex").slice(0, 24);
  const minuteBucket = Math.floor(Date.now() / 60_000);
  const dayBucket = new Date().toISOString().slice(0, 10);
  const dailyReset = new Date();
  dailyReset.setUTCHours(24, 0, 0, 0);

  if (process.env.NODE_ENV !== "production") {
    const store = globalThis.aiSearchRateBuckets || (globalThis.aiSearchRateBuckets = new Map());
    const now = Date.now();
    const increment = (key, ttlMs) => {
      const current = store.get(key);
      if (!current || current.expiresAt <= now) {
        store.set(key, { count: 1, expiresAt: now + ttlMs });
        return 1;
      }
      current.count += 1;
      return current.count;
    };
    if (store.size > 5000) {
      for (const [key, value] of store) {
        if (value.expiresAt <= now) store.delete(key);
      }
    }
    const counts = [
      increment(`local:ip:${ipHash}:minute:${minuteBucket}`, 90_000),
      increment(`local:ip:${ipHash}:day:${dayBucket}`, 172_800_000),
      increment(`local:global:minute:${minuteBucket}`, 90_000),
      increment(`local:global:day:${dayBucket}`, 172_800_000),
    ];
    const [perMinute, perDay, globalMinute, globalDay] = counts;
    const dailyLimitHit = perDay > 500 || globalDay > 10000;
    return {
      limited: perMinute > 20 || perDay > 500 || globalMinute > 120 || globalDay > 10000,
      retryAfter: dailyLimitHit
        ? Math.max(1, Math.ceil((dailyReset.getTime() - now) / 1000))
        : 60,
    };
  }

  const keys = [
    `ai-search:ip:${ipHash}:minute:${minuteBucket}`,
    `ai-search:ip:${ipHash}:day:${dayBucket}`,
    `ai-search:global:minute:${minuteBucket}`,
    `ai-search:global:day:${dayBucket}`,
  ];
  const counts = await redis.eval(rateLimitScript, keys.length, ...keys);
  const [perMinute, perDay, globalMinute, globalDay] = counts.map(Number);
  const dailyLimitHit = perDay > 500 || globalDay > 10000;
  return {
    limited: perMinute > 20 || perDay > 500 || globalMinute > 120 || globalDay > 10000,
    retryAfter: dailyLimitHit
      ? Math.max(1, Math.ceil((dailyReset.getTime() - Date.now()) / 1000))
      : 60,
  };
}

async function verifyHumanToken(token, ip, hostname) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || typeof token !== "string" || token.length > 2048) {
    return { valid: false, errorCodes: ["missing_or_invalid_token"] };
  }

  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret, response: token, remoteip: ip }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return { valid: false, errorCodes: [`siteverify_http_${response.status}`] };
  const result = await response.json();
  const errorCodes = Array.isArray(result["error-codes"])
    ? result["error-codes"].filter((code) => typeof code === "string").slice(0, 8)
    : [];
  const isLocalTestPair =
    process.env.NODE_ENV !== "production" &&
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY === turnstileTestSiteKey &&
    secret === turnstileTestSecretKey;
  const valid = isLocalTestPair
    ? result.success === true && result.hostname === "example.com"
    : result.success === true && result.action === "trade_search" && result.hostname === hostname;

  return {
    valid,
    errorCodes,
    hostname: typeof result.hostname === "string" ? result.hostname : undefined,
    action: typeof result.action === "string" ? result.action : undefined,
  };
}

function normalizeInterpretation(parsed) {
  const rawFilters = Object.fromEntries(
    Object.entries(modelFields).map(([modelKey, field]) => [field, parsed?.[modelKey]])
  );
  const filters = {};

  for (const field of allowedFields) {
    const value = rawFilters[field];
    filters[field] = typeof value === "string" ? value.trim() : "";
  }

  if (filters.type) filters.type = filters.type.toLowerCase();
  if (filters.type && !["import", "export"].includes(filters.type)) filters.type = "";

  const rawCountryIn = filters.countryin;
  for (const field of ["country", "countryin"]) {
    if (!filters[field]) continue;
    filters[field] = countryLookup.get(normalizeName(filters[field])) || "";
  }

  const confidence = Number(parsed?.q);
  return {
    filters,
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0,
    invalidCountryIn: Boolean(rawCountryIn && !filters.countryin),
  };
}

function writeSearchLog(level, fields) {
  const entry = JSON.stringify({ event: "ai_search", at: new Date().toISOString(), ...fields });
  (level === "error" ? console.error : console.info)(entry);
}

function sanitizeProviderMessage(message) {
  return typeof message === "string"
    ? message.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 180)
    : undefined;
}

async function readProviderError(response) {
  try {
    const body = await response.json();
    return {
      providerCode: body?.error?.code ?? body?.error?.status,
      providerStatus: body?.error?.status,
      providerMessage: sanitizeProviderMessage(body?.error?.message),
    };
  } catch {
    return {};
  }
}

function modelErrorResponse(stage, diagnostic, extra = {}) {
  const isDevelopment = process.env.NODE_ENV !== "production";
  writeSearchLog("error", { stage, diagnostic, ...extra });
  return NextResponse.json(
    {
      error: "Could not understand the search right now. Please try again.",
      ...(isDevelopment ? { diagnostic } : {}),
    },
    { status: 502, headers: { "X-Robots-Tag": "noindex, nofollow" } }
  );
}

export async function POST(request) {
  if (process.env.NODE_ENV === "production" && !process.env.SITE_ORIGIN) {
    return NextResponse.json({ error: "AI search security is not configured." }, { status: 503 });
  }
  const expectedOrigin =
    process.env.NODE_ENV === "production"
      ? process.env.SITE_ORIGIN
      : request.nextUrl.origin;
  const requestOrigin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const contentType = request.headers.get("content-type") || "";
  let sameOrigin = false;
  try {
    sameOrigin = Boolean(requestOrigin) && new URL(requestOrigin).origin === new URL(expectedOrigin).origin;
  } catch {
    sameOrigin = false;
  }
  if (
    !sameOrigin ||
    (fetchSite && fetchSite !== "same-origin") ||
    !contentType.toLowerCase().startsWith("application/json")
  ) {
    return NextResponse.json({ error: "Search request not allowed." }, { status: 403 });
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 16_384) {
    return NextResponse.json({ error: "Search request is too large." }, { status: 413 });
  }

  const ip = getClientIp(request);
  if (!ip) {
    return NextResponse.json({ error: "Security checks are unavailable." }, { status: 503 });
  }
  try {
    const limit = await checkRateLimit(ip);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many AI searches. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }
      );
    }
  } catch {
    // Fail closed so a Redis outage cannot expose an unmetered paid endpoint.
    return NextResponse.json({ error: "AI search is temporarily unavailable." }, { status: 503 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter a search in the text box." }, { status: 400 });
  }

  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (!query || query.length > 1000) {
    return NextResponse.json(
      { error: "Search text must be between 1 and 1000 characters." },
      { status: 400 }
    );
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || !process.env.TURNSTILE_SECRET_KEY || !process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) {
    return NextResponse.json(
      { error: "AI search security is not configured yet." },
      { status: 503, headers: { "X-Robots-Tag": "noindex, nofollow" } }
    );
  }
  if (
    process.env.NODE_ENV === "production" &&
    (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY === turnstileTestSiteKey ||
      process.env.TURNSTILE_SECRET_KEY === turnstileTestSecretKey)
  ) {
    return NextResponse.json(
      { error: "Production AI search cannot use Turnstile test keys." },
      { status: 503, headers: { "X-Robots-Tag": "noindex, nofollow" } }
    );
  }

  let modelStage = "turnstile_verification";
  const startedAt = Date.now();
  try {
    const hostname = new URL(expectedOrigin).hostname;
    const verification = await verifyHumanToken(body?.turnstileToken, ip, hostname);
    if (!verification.valid) {
      writeSearchLog("error", {
        stage: modelStage,
        diagnostic: "turnstile_rejected",
        errorCodes: verification.errorCodes,
        verifiedHostname: verification.hostname,
        verifiedAction: verification.action,
        expectedHostname: hostname,
      });
      return NextResponse.json({ error: "Security verification failed. Please try again." }, { status: 403 });
    }

    const model = process.env.OPENAI_SEARCH_MODEL || "gpt-6-luna";
    const openAiRequest = {
      model,
      instructions: systemPrompt,
      input: query,
      max_output_tokens: 100,
      store: false,
      reasoning: { effort: "none" },
      text: {
        format: {
          type: "json_schema",
          name: "trade_search_filters",
          strict: true,
          schema,
        },
      },
    };
    const countRequest = {
      model,
      instructions: systemPrompt,
      input: query,
      reasoning: { effort: "none" },
      text: openAiRequest.text,
    };
    const requestHeaders = {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    };

    modelStage = "token_count_request";
    writeSearchLog("info", { stage: modelStage, model });
    const countResponse = await fetch(
      "https://api.openai.com/v1/responses/input_tokens",
      {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify(countRequest),
        signal: AbortSignal.timeout(12000),
      }
    );
    if (!countResponse.ok) {
      return modelErrorResponse(modelStage, `http_${countResponse.status}`, {
        httpStatus: countResponse.status,
        requestId: countResponse.headers.get("x-request-id") || undefined,
        ...(await readProviderError(countResponse)),
      });
    }
    const count = await countResponse.json();
    if (!Number.isInteger(count.input_tokens)) throw new Error("Could not count input tokens");
    writeSearchLog("info", { stage: "token_count_complete", inputTokens: count.input_tokens });
    if (count.input_tokens > 300) {
      return NextResponse.json(
        { error: "This search is over the 300-token input limit. Please shorten the request and try again." },
        { status: 413 }
      );
    }

    modelStage = "generation_request";
    const response = await fetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify(openAiRequest),
        signal: AbortSignal.timeout(12000),
      }
    );

    if (!response.ok) {
      if (response.status === 429) {
        const providerError = await readProviderError(response);
        writeSearchLog("error", {
          stage: modelStage,
          diagnostic: "quota_or_rate_limit",
          httpStatus: response.status,
          ...providerError,
        });
        return NextResponse.json(
          {
            error: "AI search is busy right now. Please try again later.",
            ...(process.env.NODE_ENV !== "production" ? { diagnostic: "provider_429" } : {}),
          },
          { status: 429, headers: { "Retry-After": "60" } }
        );
      }
      return modelErrorResponse(modelStage, `http_${response.status}`, {
        httpStatus: response.status,
        requestId: response.headers.get("x-request-id") || undefined,
        ...(await readProviderError(response)),
      });
    }

    modelStage = "response_parsing";
    const result = await response.json();
    if (result.status !== "completed") {
      return modelErrorResponse(modelStage, `incomplete_response_${result.status || "missing"}`, {
        incompleteReason: result.incomplete_details?.reason,
        inputTokens: result.usage?.input_tokens,
        outputTokens: result.usage?.output_tokens,
        reasoningTokens: result.usage?.output_tokens_details?.reasoning_tokens,
      });
    }
    const outputText = result.output
      ?.filter((item) => item.type === "message")
      .flatMap((item) => item.content || [])
      .find((item) => item.type === "output_text")?.text;
    if (!outputText) return modelErrorResponse(modelStage, "empty_model_response");

    const interpretation = normalizeInterpretation(JSON.parse(outputText));
    const missingRequired = !interpretation.filters.country || !interpretation.filters.type;

    writeSearchLog("info", {
      stage: "complete",
      model,
      inputTokens: count.input_tokens,
      outputTokens: result.usage?.output_tokens,
      reasoningTokens: result.usage?.output_tokens_details?.reasoning_tokens,
      durationMs: Date.now() - startedAt,
      needsConfirmation:
        missingRequired || interpretation.invalidCountryIn || interpretation.confidence < 0.9,
    });
    return NextResponse.json({
      ...interpretation,
      needsConfirmation:
        missingRequired || interpretation.invalidCountryIn || interpretation.confidence < 0.9,
    });
  } catch (error) {
    const reason = error instanceof SyntaxError
      ? "invalid_model_json"
      : error?.name === "TimeoutError" || error?.name === "AbortError"
        ? "provider_timeout"
        : error?.message === "Could not count input tokens"
          ? "invalid_token_count_response"
          : "request_or_response_error";
    return modelErrorResponse(modelStage, reason, { errorName: error?.name || "Error" });
  }
}
