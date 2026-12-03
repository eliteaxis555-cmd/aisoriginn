import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, readFileSync, existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("Missing Supabase env.");
  process.exit(1);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

const { data: org } = await admin.from("organizations").select("id, name").limit(1).maybeSingle();
if (!org) {
  console.error("No organization. Run bootstrap first.");
  process.exit(1);
}

const { data: agent } = await admin
  .from("agents")
  .select("id, name")
  .eq("org_id", org.id)
  .order("created_at")
  .limit(1)
  .maybeSingle();
if (!agent) {
  console.error("No agent in organization.");
  process.exit(1);
}

const secret = `vaani_agent_${randomBytes(24).toString("hex")}`;
const hash = createHash("sha256").update(secret).digest("hex");

const { error } = await admin.from("agent_credentials").insert({
  org_id: org.id,
  agent_id: agent.id,
  secret_hash: hash,
});
if (error) {
  console.error("credential insert failed:", error.message);
  process.exit(1);
}

const envPath = "../.env";
const baseUrl = process.env.PLATFORM_BASE_URL ?? "http://localhost:3000";
const block = [
  "",
  "# Vaani platform (agent -> dashboard API)",
  `PLATFORM_ENABLED=true`,
  `PLATFORM_BASE_URL=${baseUrl}`,
  `PLATFORM_AGENT_ID=${agent.id}`,
  `PLATFORM_AGENT_SECRET=${secret}`,
  "",
].join("\n");

const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
const cleaned = existing
  .split(/\r?\n/)
  .filter((line) => !/^PLATFORM_(ENABLED|BASE_URL|AGENT_ID|AGENT_SECRET)=/.test(line))
  .join("\n");
appendFileSync(envPath, `${cleaned.trimEnd()}\n${block}`);

console.log(`agent: ${agent.name} (${agent.id})`);
console.log(`credential provisioned; secret written to ../.env (${secret.slice(0, 16)}…)`);
console.log(`base url: ${baseUrl}`);
