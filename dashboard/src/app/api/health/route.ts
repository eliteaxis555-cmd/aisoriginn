import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Public liveness/readiness probe for Cloud Run, Render and uptime checks.
 * It reports only whether the dashboard can reach Supabase; no secrets, no
 * tenant data. The agent's own auth is separate (`/api/agent/v1/*`).
 */
export async function GET() {
  const started = Date.now();
  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin.from("organizations").select("id").limit(1);
    if (error) {
      return Response.json(
        { ok: false, db: false, error: error.message, db_ms: Date.now() - started },
        { status: 503, headers: { "cache-control": "no-store" } },
      );
    }
    return Response.json(
      {
        ok: true,
        db: true,
        db_ms: Date.now() - started,
        revision:
          process.env.K_REVISION ??
          process.env.RENDER_GIT_COMMIT ??
          process.env.GIT_COMMIT ??
          null,
        time: new Date().toISOString(),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      {
        ok: false,
        db: false,
        error: error instanceof Error ? error.message : "health_check_failed",
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
