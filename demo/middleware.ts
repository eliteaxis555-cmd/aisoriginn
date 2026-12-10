import { NextResponse, type NextRequest } from "next/server";

/**
 * Works for both `next dev` (localhost) and a deployed dashboard origin.
 * An unknown browser sends no Origin header, which fetches are not restricted
 * by anyway; browsers always send it, so only listed origins are accepted.
 */
const ALLOWED = (process.env.DEMO_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

export function middleware(request: NextRequest) {
  const origin = request.headers.get("origin");

  if (origin && ALLOWED.length > 0 && !ALLOWED.includes(origin)) {
    return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
  }

  const response = NextResponse.next();
  if (origin) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Vary", "Origin");
    response.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.headers.set("Access-Control-Allow-Headers", "Content-Type");
  }
  return response;
}

export function OPTIONS(request: NextRequest) {
  return middleware(request);
}

export const config = {
  matcher: "/api/token",
};
