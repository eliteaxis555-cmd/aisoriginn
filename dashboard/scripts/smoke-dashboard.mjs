import { createServerClient } from "@supabase/ssr";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const base = process.env.SMOKE_BASE_URL ?? "http://localhost:3100";
const email = process.env.SMOKE_EMAIL ?? "ravi@srivaastu.in";
const password = process.env.SMOKE_PASSWORD ?? "Vaani@2026";

if (!url || !anon) {
  console.error("Missing Supabase env.");
  process.exit(1);
}

const jar = [];
const supabase = createServerClient(url, anon, {
  cookies: {
    getAll: () => [],
    setAll: (cookies) => {
      for (const cookie of cookies) jar.push(cookie);
    },
  },
});

const { error } = await supabase.auth.signInWithPassword({ email, password });
if (error) {
  console.error("sign-in failed:", error.message);
  process.exit(1);
}

const cookieHeader = jar.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
console.log("session cookies:", jar.map((cookie) => cookie.name).join(", "));

const routes = [
  "/overview",
  "/campaigns",
  "/leads",
  "/leads/import",
  "/calls",
  "/calls/6c1b6702-a8bc-49eb-b7f9-79886ca1c17a",
  "/leads/37e74eed-d78a-4ffc-9bd3-b19dc4371a7a",
  "/appointments",
  "/appointments/settings",
  "/knowledge",
  "/agents",
  "/reports",
  "/settings",
  "/settings/members",
  "/settings/integrations",
  "/settings/providers",
  "/settings/api",
  "/settings/billing",
];

let failed = 0;
for (const route of routes) {
  const response = await fetch(`${base}${route}`, { headers: { cookie: cookieHeader }, redirect: "manual" });
  const body = await response.text();
  const bad = /Something went wrong|Application error|NOT_AUTHENTICATED|NO_ORGANIZATION/.test(body);
  if (response.status !== 200 || bad) {
    failed += 1;
    console.log(`${response.status} ${route}${bad ? " <-- ERROR PAGE" : ""}`);
  } else {
    const telugu = body.includes("నమస్కారం");
    console.log(`200 ${route}${telugu ? " (Telugu rendered)" : ""}`);
  }
}

console.log(failed === 0 ? "all live routes ok" : `${failed} routes failed`);
