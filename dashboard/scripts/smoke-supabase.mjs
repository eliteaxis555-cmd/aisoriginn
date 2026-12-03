import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const email = process.env.SMOKE_EMAIL ?? "ravi@srivaastu.in";
const password = process.env.SMOKE_PASSWORD ?? "Vaani@2026";

if (!url || !anon) {
  console.error("Missing Supabase env. Run with: node --env-file=.env.local scripts/smoke-supabase.mjs");
  process.exit(1);
}

const supabase = createClient(url, anon, { auth: { persistSession: false } });

const { data: auth, error: authError } = await supabase.auth.signInWithPassword({ email, password });
if (authError) {
  console.error("sign-in failed:", authError.message);
  process.exit(1);
}
console.log("signed in:", auth.user.email);

const { data: member } = await supabase
  .from("members")
  .select("org_id, role")
  .eq("user_id", auth.user.id)
  .eq("status", "active")
  .limit(1)
  .maybeSingle();

if (!member) {
  console.error("no membership");
  process.exit(1);
}
console.log("org:", member.org_id, "role:", member.role);

const suffix = Date.now().toString().slice(-6);
const phones = [`+9190000${suffix}1`, `+9190000${suffix}2`];

const { error: cleanupError } = await supabase.from("leads").delete().in("phone", phones);
if (cleanupError) console.log("pre-clean:", cleanupError.message);

const { data: inserted, error: insertError } = await supabase
  .from("leads")
  .insert(
    phones.map((phone, index) => ({
      org_id: member.org_id,
      name: `Smoke Test ${index + 1}`,
      phone,
      city: "Vijayawada",
      source: "csv",
      tags: ["smoke", "site-visit"],
      status: "new",
      qualification: { budget_min: 5500000, budget_max: 6500000, location: "Benz Circle", property_type: "3BHK", timeline: "1-3 months" },
      custom_fields: { project: "Sunrise Towers" },
      consent_status: "unknown",
      created_by: auth.user.id,
    })),
  )
  .select("id, phone, qualification, tags, custom_fields");

if (insertError) {
  console.error("insert failed:", insertError.code, insertError.message);
  process.exit(1);
}
console.log("inserted:", inserted.length);
console.log("qualification stored:", JSON.stringify(inserted[0].qualification));
console.log("tags stored:", JSON.stringify(inserted[0].tags));

const { error: dupError } = await supabase.from("leads").insert({
  org_id: member.org_id,
  phone: phones[0],
  source: "csv",
});
console.log("duplicate blocked:", dupError?.code === "23505");

const { data: importRow, error: importError } = await supabase
  .from("lead_imports")
  .insert({
    org_id: member.org_id,
    file_name: `smoke-${suffix}.csv`,
    file_path: `${member.org_id}/smoke.csv`,
    mapping: { phone: 0, name: 1 },
    duplicate_strategy: "skip",
    status: "importing",
    total_rows: 2,
    valid_rows: 2,
    created_by: auth.user.id,
  })
  .select("id")
  .single();
console.log("import row created:", Boolean(importRow), importError?.message ?? "");

if (importRow) {
  const { error: updateError } = await supabase
    .from("lead_imports")
    .update({ status: "done", finished_at: new Date().toISOString() })
    .eq("id", importRow.id);
  console.log("import row updated:", !updateError);
  await supabase.from("lead_imports").delete().eq("id", importRow.id);
}

const { error: deleteError } = await supabase.from("leads").delete().in("phone", phones);
console.log("cleanup:", deleteError ? deleteError.message : "ok");
