import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const turnstileTestSiteKey = "1x00000000000000000000AA";

export async function GET() {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";
  if (process.env.NODE_ENV === "production" && siteKey === turnstileTestSiteKey) {
    return NextResponse.json(
      { siteKey: "", error: "Production AI search requires a live Turnstile site key." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { siteKey },
    { headers: { "Cache-Control": "no-store" } }
  );
}
