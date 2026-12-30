import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import redis from "@/lib/redis";

const excludedOrigin = "http://192.168.1.20:30000";
const countTtlSeconds = 60 * 60 * 24 * 365;

function getClientIp(request) {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    (process.env.NODE_ENV !== "production" ? "local-development" : "")
  );
}

export async function POST(request) {
  const requestOrigin = request.headers.get("origin") || request.nextUrl.origin;
  let origin;
  try {
    origin = new URL(requestOrigin).origin;
  } catch {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  if (origin === excludedOrigin) {
    return NextResponse.json({ excluded: true, count: null });
  }

  const expectedOrigin = process.env.SITE_ORIGIN || request.nextUrl.origin;
  if (origin !== new URL(expectedOrigin).origin) {
    return NextResponse.json({ error: "Request not allowed." }, { status: 403 });
  }

  const ip = getClientIp(request);
  if (!ip) {
    return NextResponse.json({ error: "Search count is unavailable." }, { status: 503 });
  }
  const ipHash = createHash("sha256").update(ip).digest("hex").slice(0, 24);
  const key = `ai-search:completed:ip:${ipHash}`;

  try {
    let count;
    if (process.env.NODE_ENV !== "production") {
      const store = globalThis.aiSearchCompletionCounts || (globalThis.aiSearchCompletionCounts = new Map());
      const current = store.get(ipHash);
      const now = Date.now();
      if (current && current.expiresAt > now) {
        count = current.count + 1;
      } else {
        count = 1;
      }
      store.set(ipHash, { count, expiresAt: now + countTtlSeconds * 1000 });
      if (store.size > 5000) {
        for (const [storedIpHash, entry] of store) {
          if (entry.expiresAt <= now) store.delete(storedIpHash);
        }
      }
    } else {
      count = await redis.incr(key);
      if (count === 1) await redis.expire(key, countTtlSeconds);
    }

    return NextResponse.json({ excluded: false, count: Number(count) });
  } catch {
    return NextResponse.json(
      { error: "Search count is temporarily unavailable." },
      { status: 503, headers: { "X-Robots-Tag": "noindex, nofollow" } }
    );
  }
}
