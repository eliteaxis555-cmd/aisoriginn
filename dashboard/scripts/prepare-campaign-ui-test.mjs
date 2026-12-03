import { createClient } from "@supabase/supabase-js";

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } },
);

const ORG_ID = "106a833f-1472-418c-82e1-7112af389db3";
const AGENT_ID = "da39a0c2-1ad3-469a-915c-74d4c026ef01";
const suffix = String(Date.now()).slice(-5);
const phones = [`+9198888${suffix}1`, `+9198888${suffix}2`];
const WINDOW_START = process.env.WINDOW_START ?? "00:00";
const WINDOW_END = process.env.WINDOW_END ?? "23:59";

const { data: leads, error: leadError } = await admin
  .from("leads")
  .insert(phones.map((phone, index) => ({ org_id: ORG_ID, name: `UI Campaign Lead ${index + 1}`, phone, status: "new" })))
  .select("id, phone");
if (leadError) throw new Error(leadError.message);

const { data: campaign, error: campaignError } = await admin
  .from("campaigns")
  .insert({
    org_id: ORG_ID,
    name: `__ui_campaign_test_${suffix}`,
    status: "draft",
    direction: "outbound",
    agent_id: AGENT_ID,
    timezone: "Asia/Kolkata",
    window_start: WINDOW_START,
    window_end: WINDOW_END,
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    concurrency: 1,
    max_attempts: 1,
    retry_gap_minutes: 0,
    total_leads: leads.length,
  })
  .select("id, name")
  .single();
if (campaignError) throw new Error(campaignError.message);

const { error: linkError } = await admin.from("campaign_leads").insert(
  leads.map((lead) => ({
    campaign_id: campaign.id,
    lead_id: lead.id,
    org_id: ORG_ID,
    status: "pending",
  })),
);
if (linkError) throw new Error(linkError.message);

console.log(JSON.stringify({ campaignId: campaign.id, campaignName: campaign.name, leadIds: leads.map((lead) => lead.id) }));
