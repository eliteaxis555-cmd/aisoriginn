import "server-only";

import type {
  Agent,
  AgentTool,
  AgentVersion,
  ApiKey,
  Appointment,
  AuditEntry,
  AvailabilityRule,
  Call,
  CallOutcome,
  CallTurn,
  Campaign,
  CampaignEvent,
  CampaignLead,
  CalendarConnection,
  Integration,
  KbChunk,
  KbDocument,
  KbQuery,
  Lead,
  LeadImport,
  Location,
  Member,
  Notification,
  NotificationTemplate,
  Organization,
  PhoneNumber,
  Segment,
  UsageDay,
} from "@/lib/types";

/* Deterministic pseudo-random so every render agrees. */
function makeRandom(seed: number) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

const random = makeRandom(20261201);
const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];

const DAY = 86_400_000;
const now = new Date();

function iso(daysAgo: number, hour = 10, minute = 0) {
  const date = new Date(now.getTime() - daysAgo * DAY);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function isoAt(dayOffset: number, hour: number, minute = 0) {
  const date = new Date(now.getTime() + dayOffset * DAY);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function dateOnly(daysAgo: number) {
  return iso(daysAgo).slice(0, 10);
}

export const DEMO_ORG: Organization = {
  id: "org_sri_vaastu",
  name: "Sri Vaastu Realty",
  slug: "sri-vaastu",
  timezone: "Asia/Kolkata",
  locale: "en",
  plan: "growth",
  status: "active",
  daily_cost_cap: 15000,
  retention_recordings_days: 90,
  retention_transcripts_days: 365,
  created_at: iso(300),
};

export const DEMO_USER = {
  id: "user_ravi",
  email: "ravi@srivaastu.in",
  name: "Ravi Kumar",
  role: "owner" as const,
};

export const DEMO_MEMBERS: Member[] = [
  {
    user_id: "user_ravi",
    org_id: DEMO_ORG.id,
    full_name: "Ravi Kumar",
    email: "ravi@srivaastu.in",
    phone: "+919876543210",
    avatar_path: null,
    role: "owner",
    status: "active",
    invited_by: null,
    created_at: iso(300),
    last_active_at: iso(0, 9, 42),
  },
  {
    user_id: "user_priya",
    org_id: DEMO_ORG.id,
    full_name: "Priya Namburi",
    email: "priya@srivaastu.in",
    phone: "+919876543211",
    avatar_path: null,
    role: "admin",
    status: "active",
    invited_by: "user_ravi",
    created_at: iso(240),
    last_active_at: iso(0, 8, 15),
  },
  {
    user_id: "user_kiran",
    org_id: DEMO_ORG.id,
    full_name: "Kiran Reddy",
    email: "kiran@srivaastu.in",
    phone: "+919876543212",
    avatar_path: null,
    role: "agent",
    status: "active",
    invited_by: "user_priya",
    created_at: iso(180),
    last_active_at: iso(1, 18, 5),
  },
  {
    user_id: "user_anitha",
    org_id: DEMO_ORG.id,
    full_name: "Anitha Rao",
    email: "anitha@srivaastu.in",
    phone: null,
    avatar_path: null,
    role: "viewer",
    status: "active",
    invited_by: "user_ravi",
    created_at: iso(60),
    last_active_at: iso(3, 11, 20),
  },
  {
    user_id: "user_suresh",
    org_id: DEMO_ORG.id,
    full_name: "Suresh Babu",
    email: "suresh@srivaastu.in",
    phone: null,
    avatar_path: null,
    role: "agent",
    status: "disabled",
    invited_by: "user_ravi",
    created_at: iso(150),
    last_active_at: iso(45, 12, 0),
  },
];

export const DEMO_PHONE_NUMBERS: PhoneNumber[] = [
  {
    id: "num_vja",
    org_id: DEMO_ORG.id,
    e164: "+918065432100",
    label: "Vijayawada outbound",
    provider: "vobiz",
    direction: "both",
    caller_id_registered: true,
    status: "active",
    inbound_agent_id: "agent_ananya",
  },
  {
    id: "num_hyd",
    org_id: DEMO_ORG.id,
    e164: "+914045678900",
    label: "Hyderabad outbound",
    provider: "vobiz",
    direction: "outbound",
    caller_id_registered: true,
    status: "active",
    inbound_agent_id: null,
  },
  {
    id: "num_in",
    org_id: DEMO_ORG.id,
    e164: "+918008765432",
    label: "Inbound enquiries",
    provider: "exotel",
    direction: "inbound",
    caller_id_registered: true,
    status: "active",
    inbound_agent_id: "agent_ananya",
  },
  {
    id: "num_new",
    org_id: DEMO_ORG.id,
    e164: "+918069998877",
    label: "Guntur (registration pending)",
    provider: "vobiz",
    direction: "outbound",
    caller_id_registered: false,
    status: "active",
    inbound_agent_id: null,
  },
];

const TELUGU_FIRST_MESSAGE =
  "నమస్కారం అండి! నేను శ్రీ వాస్తు రియల్టీ నుండి ప్రియా మాట్లాడుతున్నాను. ఈ కాల్ ఆటోమేటెడ్ అసిస్టెంట్ ద్వారా జరుగుతోంది మరియు రికార్డ్ అవుతోంది.";

const DISCLOSURE =
  "This call is handled by an automated assistant and is recorded for quality and training purposes. మీరు ఈ కాల్ రికార్డ్ కావడానికి అంగీకరిస్తున్నారా?";

export const DEMO_AGENTS: Agent[] = [
  {
    id: "agent_priya",
    org_id: DEMO_ORG.id,
    name: "Priya — Site Visit Qualifier",
    description: "Outbound qualification for apartment launches in Vijayawada and Hyderabad.",
    language: "te-IN",
    status: "published",
    first_message: TELUGU_FIRST_MESSAGE,
    disclosure_text: DISCLOSURE,
    system_prompt: `You are Priya, a Telugu-speaking site-visit coordinator for Sri Vaastu Realty.

Speak naturally in Telugu (with English words where customers use them). Keep answers short — one or two sentences — because they are spoken aloud.

Goals, in order:
1. Confirm the customer's budget, preferred location, property type and timeline.
2. Answer questions using the knowledge base only. Never invent prices, approvals or amenities.
3. Offer two site-visit slots and book one using the booking tool.
4. If the customer is not interested, thank them and end politely.

Never claim to be human. Do not repeat a question the customer has already answered.`,
    variables: [
      { name: "lead_name", label: "Lead name", sample: "Srinivas Rao", source: "leads.name" },
      { name: "project", label: "Project", sample: "Sunrise Towers", source: "custom_fields.project" },
      { name: "city", label: "City", sample: "Vijayawada", source: "leads.city" },
      { name: "budget", label: "Budget", sample: "65 lakh", source: "leads.qualification.budget_max" },
    ],
    stt: { provider: "deepgram", model: "nova-3", language: "te" },
    llm: { provider: "groq", model: "llama-3.3-70b-versatile", temperature: 0.4, max_tokens: 220 },
    tts: { provider: "elevenlabs", voice: "Telugu — Meera", speed: 1.0 },
    behavior: {
      turn_sensitivity: "medium",
      interruption_allowed: true,
      silence_timeout_seconds: 6,
      silence_message: "హలో, మీరు వినిపిస్తున్నారా?",
      voicemail_detection: true,
      end_call_phrases: ["ధన్యవాదాలు", "సెలవు"],
      transfer_enabled: false,
    },
    max_call_seconds: 600,
    recording_enabled: true,
    livekit_agent_name: "telugu-realtor-priya",
    active_version_id: "av_priya_7",
    published_version: 7,
    last_heartbeat_at: iso(0, 9, 58),
    created_at: iso(200),
    updated_at: iso(2, 16, 30),
    deleted_at: null,
    calls_last_7d: 412,
    tools_count: 5,
    knowledge_count: 4,
  },
  {
    id: "agent_ananya",
    org_id: DEMO_ORG.id,
    name: "Ananya — Inbound Enquiries",
    description: "Answers inbound calls, captures requirements and routes hot leads.",
    language: "te-IN",
    status: "published",
    first_message:
      "నమస్కారం! శ్రీ వాస్తు రియల్టీకి కాల్ చేసినందుకు ధన్యవాదాలు. నేను అనన్య, మీకు ఎలా సహాయపడగలను?",
    disclosure_text: DISCLOSURE,
    system_prompt: `You are Ananya, the inbound receptionist for Sri Vaastu Realty. Greet warmly, find out what the caller is looking for, answer using the knowledge base, and book a site visit when appropriate. Always disclose that this is an automated assistant in the first turn.`,
    variables: [
      { name: "caller_number", label: "Caller number", sample: "+919876500011", source: "calls.from_number" },
    ],
    stt: { provider: "deepgram", model: "nova-3", language: "te" },
    llm: { provider: "groq", model: "llama-3.3-70b-versatile", temperature: 0.5, max_tokens: 200 },
    tts: { provider: "elevenlabs", voice: "Telugu — Meera", speed: 1.0 },
    behavior: {
      turn_sensitivity: "high",
      interruption_allowed: true,
      silence_timeout_seconds: 5,
      silence_message: "హలో?",
      voicemail_detection: false,
      end_call_phrases: ["ధన్యవాదాలు"],
      transfer_enabled: true,
    },
    max_call_seconds: 480,
    recording_enabled: true,
    livekit_agent_name: "telugu-realtor-ananya",
    active_version_id: "av_ananya_3",
    published_version: 3,
    last_heartbeat_at: iso(0, 9, 55),
    created_at: iso(120),
    updated_at: iso(5, 11, 0),
    deleted_at: null,
    calls_last_7d: 168,
    tools_count: 4,
    knowledge_count: 5,
  },
  {
    id: "agent_trial",
    org_id: DEMO_ORG.id,
    name: "Trial — Price Objection",
    description: "Draft agent experimenting with a softer price-objection handling flow.",
    language: "te-IN",
    status: "draft",
    first_message: TELUGU_FIRST_MESSAGE,
    disclosure_text: DISCLOSURE,
    system_prompt: "Draft prompt. Not published yet.",
    variables: [],
    stt: { provider: "deepgram", model: "nova-3", language: "te" },
    llm: { provider: "openrouter", model: "deepseek/deepseek-chat", temperature: 0.3, max_tokens: 200 },
    tts: { provider: "elevenlabs", voice: "Telugu — Meera", speed: 1.05 },
    behavior: {
      turn_sensitivity: "medium",
      interruption_allowed: true,
      silence_timeout_seconds: 6,
      silence_message: "హలో?",
      voicemail_detection: true,
      end_call_phrases: [],
      transfer_enabled: false,
    },
    max_call_seconds: 600,
    recording_enabled: true,
    livekit_agent_name: null,
    active_version_id: null,
    published_version: null,
    last_heartbeat_at: null,
    created_at: iso(9),
    updated_at: iso(4, 14, 10),
    deleted_at: null,
    calls_last_7d: 0,
    tools_count: 2,
    knowledge_count: 1,
  },
];

export const DEMO_AGENT_VERSIONS: AgentVersion[] = [
  { id: "av_priya_7", org_id: DEMO_ORG.id, agent_id: "agent_priya", version: 7, note: "Tighter budget handling, shorter acknowledgements.", published_by: "user_priya", published_at: iso(2, 16, 30) },
  { id: "av_priya_6", org_id: DEMO_ORG.id, agent_id: "agent_priya", version: 6, note: "Added Telugu disclosure line.", published_by: "user_ravi", published_at: iso(16, 10, 0) },
  { id: "av_priya_5", org_id: DEMO_ORG.id, agent_id: "agent_priya", version: 5, note: "Switched STT to nova-3 for code-switched speech.", published_by: "user_priya", published_at: iso(38, 12, 20) },
  { id: "av_ananya_3", org_id: DEMO_ORG.id, agent_id: "agent_ananya", version: 3, note: "Transfer rule enabled for owner.", published_by: "user_ravi", published_at: iso(5, 11, 0) },
  { id: "av_ananya_2", org_id: DEMO_ORG.id, agent_id: "agent_ananya", version: 2, note: "Inbound greeting shortened.", published_by: "user_ravi", published_at: iso(24, 9, 30) },
];

const ALL_BUILTIN_TOOLS = [
  "knowledge_search",
  "check_availability",
  "book_appointment",
  "reschedule_appointment",
  "cancel_appointment",
  "crm_update",
  "send_notification",
];

export const DEMO_AGENT_TOOLS: AgentTool[] = DEMO_AGENTS.flatMap((agent) =>
  ALL_BUILTIN_TOOLS.map((key, index) => ({
    id: `${agent.id}_${key}`,
    org_id: DEMO_ORG.id,
    agent_id: agent.id,
    tool_key: key,
    kind: "builtin" as const,
    enabled:
      agent.id === "agent_priya"
        ? !["crm_update", "send_notification"].includes(key)
        : agent.id === "agent_ananya"
          ? ["knowledge_search", "check_availability", "book_appointment", "cancel_appointment"].includes(key)
          : index < 2,
    display_name: key,
    description: null,
    input_schema: null,
    endpoint_url: null,
    http_method: null,
    timeout_ms: 5000,
    config: {},
  })),
);

export const DEMO_SEGMENTS: Segment[] = [
  { id: "seg_vja", org_id: DEMO_ORG.id, name: "Vijayawada · 3BHK · 50–70L", filter: { city: "Vijayawada", property_type: "3BHK" }, is_dynamic: true },
  { id: "seg_hot", org_id: DEMO_ORG.id, name: "High intent (score 70+)", filter: { intent_score_gte: 70 }, is_dynamic: true },
  { id: "seg_inbound", org_id: DEMO_ORG.id, name: "Inbound enquiries", filter: { source: "inbound" }, is_dynamic: true },
];

const LEAD_NAMES = [
  "Srinivas Rao", "Lakshmi Devi", "Venkata Ramana", "Padmavathi Y", "Satish Babu",
  "Naveen Chowdary", "Sravani K", "Ramesh Naidu", "Jyothi Prasad", "Manoj Kumar",
  "Anjali Sharma", "Bhaskar Reddy", "Kavitha Sri", "Prasad Varma", "Divya Teja",
  "Chandra Sekhar", "Sudha Rani", "Harish Goud", "Meena Kumari", "Gopal Krishna",
  "Sailaja B", "Ravi Teja", "Naga Sai", "Vamsi Krishna", "Swathi Reddy",
  "Pavan Kalyan", "Madhavi Latha", "Krishna Murthy", "Sireesha P", "Raja Sekhar",
  "Deepika Rani", "Suresh Chandra", "Bhavani Shankar", "Vijay Kumar", "Lavanya Devi",
  "Ashok Vardhan", "Ramya Sree", "Narasimha Rao", "Tejaswini M", "Praveen Kumar",
  "Gayatri Devi", "Sai Charan", "Usha Rani", "Koteswara Rao", "Sharmila Begum",
  "Ajay Varma", "Nandini Reddy", "Prakash Rao",
];

const CITIES = ["Vijayawada", "Hyderabad", "Guntur", "Visakhapatnam"] as const;
const PROPERTY_TYPES = ["2BHK", "3BHK", "Villa", "Plot"] as const;
const TIMELINES = ["Immediate", "1–3 months", "3–6 months", "Just exploring"] as const;
const SOURCES = ["facebook", "website", "csv", "manual", "api", "inbound"] as const;
const TAGS = ["hot", "site-visit", "price-sensitive", "investor", "nri", "referral"] as const;

export const DEMO_LEADS: Lead[] = LEAD_NAMES.map((name, index) => {  const city = CITIES[index % CITIES.length];
  const budgetMax = [45, 55, 65, 80, 120][index % 5] * 100_000;
  const status = (
    index === 0 ? "qualified"
    : index % 9 === 0 ? "new"
    : index % 7 === 0 ? "nurturing"
    : index % 6 === 0 ? "contacted"
    : index % 11 === 0 ? "lost"
    : index % 5 === 0 ? "converted"
    : "qualified"
  ) as Lead["status"];

  return {
    id: `lead_${index + 1}`,
    org_id: DEMO_ORG.id,
    name,
    phone: `+9198765${String(10000 + index * 137).slice(0, 5)}`,
    alt_phone: index % 6 === 0 ? `+9180087${String(65432 + index).slice(0, 5)}` : null,
    email: index % 3 === 0 ? `${name.split(" ")[0].toLowerCase()}${index}@gmail.com` : null,
    city,
    source: SOURCES[index % SOURCES.length],
    source_detail: index % 4 === 0 ? "Meta — Vijayawada lookalike" : null,
    tags: index % 4 === 0 ? [TAGS[index % TAGS.length], "site-visit"] : [TAGS[index % TAGS.length]],
    status,
    intent_score: 35 + ((index * 17) % 60),
    qualification: {
      budget_min: budgetMax - 10 * 100_000,
      budget_max: budgetMax,
      location: city === "Hyderabad" ? "Kokapet" : city === "Vijayawada" ? "Benz Circle" : "Brodipet",
      property_type: PROPERTY_TYPES[index % PROPERTY_TYPES.length],
      bhk: PROPERTY_TYPES[index % PROPERTY_TYPES.length] === "3BHK" ? "3" : null,
      timeline: TIMELINES[index % TIMELINES.length],
      financing: index % 2 === 0 ? "Home loan" : "Self funded",
    },
    custom_fields: { project: index % 2 === 0 ? "Sunrise Towers" : "Vaastu Heights" },
    do_not_call: index % 19 === 18,
    dnc_reason: index % 19 === 18 ? "Requested on call" : null,
    consent_status: index % 17 === 16 ? "denied" : "granted",
    owner_id: index % 3 === 0 ? "user_kiran" : null,
    last_call_at: index % 5 === 0 ? iso(index % 12, 11, 20) : null,
    call_count: index % 5 === 0 ? 1 + (index % 3) : 0,
    created_at: iso(90 - (index % 60), 9, 15),
    updated_at: iso(index % 10, 12, 0),
    deleted_at: null,
  };
});

// The hero lead is used across the demo transcripts and bookings.
Object.assign(DEMO_LEADS[0], {
  city: "Vijayawada",
  status: "qualified",
  intent_score: 82,
  tags: ["hot", "site-visit"],
  do_not_call: false,
  dnc_reason: null,
  consent_status: "granted",
  owner_id: "user_kiran",
  qualification: {
    budget_min: 5_500_000,
    budget_max: 6_500_000,
    location: "Benz Circle",
    property_type: "3BHK",
    bhk: "3",
    timeline: "1–3 months",
    financing: "Home loan",
  } as Lead["qualification"],
});

export const DEMO_CAMPAIGNS: Campaign[] = [
  {
    id: "camp_vja_launch",
    org_id: DEMO_ORG.id,
    name: "Vijayawada 3BHK Launch",
    description: "Launch push for Sunrise Towers, Benz Circle. Weekday evenings and Saturday mornings.",
    direction: "outbound",
    status: "running",
    agent_id: "agent_priya",
    agent_version_id: "av_priya_7",
    phone_number_id: "num_vja",
    segment_id: "seg_vja",
    timezone: "Asia/Kolkata",
    window_start: "10:00",
    window_end: "19:30",
    days_of_week: [1, 2, 3, 4, 5, 6],
    start_at: iso(6, 10, 0),
    end_at: isoAt(9, 19, 30),
    concurrency: 6,
    max_attempts: 3,
    retry_gap_minutes: 180,
    daily_cap: 240,
    exclude_called_within_days: 30,
    dograh_campaign_id: "dgr_c_10241",
    dograh_sync_status: "synced",
    dograh_sync_error: null,
    total_leads: 240,
    dialed: 168,
    answered: 112,
    qualified: 61,
    booked: 23,
    failed: 14,
    cost_total: 4820.5,
    started_at: iso(6, 10, 0),
    paused_at: null,
    ended_at: null,
    created_at: iso(9, 9, 0),
    updated_at: iso(0, 9, 45),
    deleted_at: null,
    agent: { id: "agent_priya", name: "Priya — Site Visit Qualifier", language: "te-IN" },
    phone_number: { id: "num_vja", e164: "+918065432100", label: "Vijayawada outbound" },
    last_activity_at: iso(0, 9, 45),
  },
  {
    id: "camp_hyd_weekend",
    org_id: DEMO_ORG.id,
    name: "Hyderabad West — Weekend Site Visits",
    description: "Kokapet and Financial District villas, Saturday slots.",
    direction: "outbound",
    status: "running",
    agent_id: "agent_priya",
    agent_version_id: null,
    phone_number_id: "num_hyd",
    segment_id: "seg_hot",
    timezone: "Asia/Kolkata",
    window_start: "11:00",
    window_end: "18:00",
    days_of_week: [1, 2, 3, 4, 5],
    start_at: iso(4, 11, 0),
    end_at: isoAt(6, 18, 0),
    concurrency: 4,
    max_attempts: 2,
    retry_gap_minutes: 240,
    daily_cap: 120,
    exclude_called_within_days: 14,
    dograh_campaign_id: "dgr_c_10242",
    dograh_sync_status: "synced",
    dograh_sync_error: null,
    total_leads: 120,
    dialed: 74,
    answered: 48,
    qualified: 26,
    booked: 11,
    failed: 3,
    cost_total: 1965.25,
    started_at: iso(4, 11, 0),
    paused_at: null,
    ended_at: null,
    created_at: iso(7, 14, 0),
    updated_at: iso(0, 9, 12),
    deleted_at: null,
    agent: { id: "agent_priya", name: "Priya — Site Visit Qualifier", language: "te-IN" },
    phone_number: { id: "num_hyd", e164: "+914045678900", label: "Hyderabad outbound" },
    last_activity_at: iso(0, 9, 12),
  },
  {
    id: "camp_guntur",
    org_id: DEMO_ORG.id,
    name: "Guntur Plot Owners",
    description: "Open plots near Brodipet. Paused while the caller ID registration is pending.",
    direction: "outbound",
    status: "paused",
    agent_id: "agent_priya",
    agent_version_id: "av_priya_6",
    phone_number_id: "num_new",
    segment_id: null,
    timezone: "Asia/Kolkata",
    window_start: "10:30",
    window_end: "18:30",
    days_of_week: [1, 2, 3, 4, 5],
    start_at: iso(12, 10, 30),
    end_at: null,
    concurrency: 3,
    max_attempts: 3,
    retry_gap_minutes: 120,
    daily_cap: 100,
    exclude_called_within_days: 30,
    dograh_campaign_id: "dgr_c_10239",
    dograh_sync_status: "pending",
    dograh_sync_error: null,
    total_leads: 86,
    dialed: 31,
    answered: 18,
    qualified: 9,
    booked: 4,
    failed: 2,
    cost_total: 712.4,
    started_at: iso(12, 10, 30),
    paused_at: iso(2, 17, 10),
    ended_at: null,
    created_at: iso(14, 9, 0),
    updated_at: iso(2, 17, 10),
    deleted_at: null,
    agent: { id: "agent_priya", name: "Priya — Site Visit Qualifier", language: "te-IN" },
    phone_number: { id: "num_new", e164: "+918069998877", label: "Guntur (registration pending)" },
    last_activity_at: iso(2, 17, 10),
  },
  {
    id: "camp_inbound",
    org_id: DEMO_ORG.id,
    name: "Inbound Enquiries",
    description: "Inbound calls answered by Ananya across all numbers.",
    direction: "inbound",
    status: "running",
    agent_id: "agent_ananya",
    agent_version_id: "av_ananya_3",
    phone_number_id: "num_in",
    segment_id: "seg_inbound",
    timezone: "Asia/Kolkata",
    window_start: "09:00",
    window_end: "21:00",
    days_of_week: [1, 2, 3, 4, 5, 6, 7],
    start_at: iso(30, 9, 0),
    end_at: null,
    concurrency: 10,
    max_attempts: 1,
    retry_gap_minutes: 0,
    daily_cap: null,
    exclude_called_within_days: null,
    dograh_campaign_id: null,
    dograh_sync_status: "synced",
    dograh_sync_error: null,
    total_leads: 0,
    dialed: 0,
    answered: 214,
    qualified: 97,
    booked: 38,
    failed: 6,
    cost_total: 3120.8,
    started_at: iso(30, 9, 0),
    paused_at: null,
    ended_at: null,
    created_at: iso(30, 9, 0),
    updated_at: iso(0, 9, 30),
    deleted_at: null,
    agent: { id: "agent_ananya", name: "Ananya — Inbound Enquiries", language: "te-IN" },
    phone_number: { id: "num_in", e164: "+918008765432", label: "Inbound enquiries" },
    last_activity_at: iso(0, 9, 30),
  },
  {
    id: "camp_winback",
    org_id: DEMO_ORG.id,
    name: "Q3 Win-back",
    description: "Re-engaged leads that went cold after the monsoon.",
    direction: "outbound",
    status: "completed",
    agent_id: "agent_priya",
    agent_version_id: "av_priya_5",
    phone_number_id: "num_vja",
    segment_id: null,
    timezone: "Asia/Kolkata",
    window_start: "10:00",
    window_end: "18:00",
    days_of_week: [1, 2, 3, 4, 5],
    start_at: iso(45, 10, 0),
    end_at: iso(31, 18, 0),
    concurrency: 5,
    max_attempts: 3,
    retry_gap_minutes: 180,
    daily_cap: 200,
    exclude_called_within_days: 60,
    dograh_campaign_id: "dgr_c_10198",
    dograh_sync_status: "synced",
    dograh_sync_error: null,
    total_leads: 520,
    dialed: 520,
    answered: 301,
    qualified: 118,
    booked: 34,
    failed: 41,
    cost_total: 12840,
    started_at: iso(45, 10, 0),
    paused_at: null,
    ended_at: iso(31, 18, 0),
    created_at: iso(48, 9, 0),
    updated_at: iso(31, 18, 0),
    deleted_at: null,
    agent: { id: "agent_priya", name: "Priya — Site Visit Qualifier", language: "te-IN" },
    phone_number: { id: "num_vja", e164: "+918065432100", label: "Vijayawada outbound" },
    last_activity_at: iso(31, 18, 0),
  },
  {
    id: "camp_draft",
    org_id: DEMO_ORG.id,
    name: "Sunrise Towers — NRI Investors",
    description: null,
    direction: "outbound",
    status: "draft",
    agent_id: "agent_priya",
    agent_version_id: null,
    phone_number_id: null,
    segment_id: null,
    timezone: "Asia/Kolkata",
    window_start: "18:00",
    window_end: "21:00",
    days_of_week: [2, 4, 6],
    start_at: null,
    end_at: null,
    concurrency: 3,
    max_attempts: 2,
    retry_gap_minutes: 240,
    daily_cap: 60,
    exclude_called_within_days: 30,
    dograh_campaign_id: null,
    dograh_sync_status: "pending",
    dograh_sync_error: null,
    total_leads: 0,
    dialed: 0,
    answered: 0,
    qualified: 0,
    booked: 0,
    failed: 0,
    cost_total: 0,
    started_at: null,
    paused_at: null,
    ended_at: null,
    created_at: iso(3, 15, 0),
    updated_at: iso(3, 15, 0),
    deleted_at: null,
    agent: { id: "agent_priya", name: "Priya — Site Visit Qualifier", language: "te-IN" },
    last_activity_at: iso(3, 15, 0),
  },
];

export const DEMO_CAMPAIGN_EVENTS: CampaignEvent[] = [
  { id: "ce_1", org_id: DEMO_ORG.id, campaign_id: "camp_vja_launch", type: "started", actor_id: "user_ravi", detail: {}, created_at: iso(6, 10, 0) },
  { id: "ce_2", org_id: DEMO_ORG.id, campaign_id: "camp_vja_launch", type: "sync_ok", actor_id: null, detail: { dograh_campaign_id: "dgr_c_10241" }, created_at: iso(6, 10, 1) },
  { id: "ce_3", org_id: DEMO_ORG.id, campaign_id: "camp_vja_launch", type: "edited", actor_id: "user_priya", detail: { concurrency: { from: 4, to: 6 } }, created_at: iso(5, 12, 20) },
  { id: "ce_4", org_id: DEMO_ORG.id, campaign_id: "camp_guntur", type: "started", actor_id: "user_priya", detail: {}, created_at: iso(12, 10, 30) },
  { id: "ce_5", org_id: DEMO_ORG.id, campaign_id: "camp_guntur", type: "paused", actor_id: "user_ravi", detail: { reason: "Caller ID registration pending" }, created_at: iso(2, 17, 10) },
  { id: "ce_6", org_id: DEMO_ORG.id, campaign_id: "camp_winback", type: "stopped", actor_id: "user_ravi", detail: { completed_leads: 520 }, created_at: iso(31, 18, 0) },
];

const OUTCOME_WEIGHTS: Array<[CallOutcome, number]> = [
  ["appointment_booked", 18],
  ["interested", 22],
  ["callback_requested", 12],
  ["not_interested", 20],
  ["wrong_number", 6],
  ["voicemail", 8],
  ["no_answer", 9],
  ["failed", 5],
];

function weightedOutcome(): CallOutcome {
  const total = OUTCOME_WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0);
  let value = random() * total;
  for (const [outcome, weight] of OUTCOME_WEIGHTS) {
    value -= weight;
    if (value <= 0) return outcome;
  }
  return "unknown";
}

const CAMPAIGN_IDS = ["camp_vja_launch", "camp_hyd_weekend", "camp_inbound", "camp_winback", "camp_guntur"];

export const DEMO_CALLS: Call[] = Array.from({ length: 78 }).map((_, index) => {
  const live = index >= 76;
  const campaignId = live
    ? "camp_vja_launch"
    : index < 34
      ? "camp_vja_launch"
      : index < 56
        ? "camp_hyd_weekend"
        : index < 68
          ? "camp_inbound"
          : index < 74
            ? "camp_winback"
            : "camp_guntur";
  const campaign = DEMO_CAMPAIGNS.find((item) => item.id === campaignId)!;
  const lead = DEMO_LEADS[index % DEMO_LEADS.length];
  const outcome: CallOutcome = live ? "unknown" : weightedOutcome();
  const isInbound = campaignId === "camp_inbound" || index % 17 === 0;
  const answered = live || !["no_answer", "voicemail", "failed"].includes(outcome);
  const duration = live
    ? 95 + (index - 76) * 130
    : answered
      ? 45 + ((index * 53) % 420)
      : 0;
  const startDaysAgo = live ? 0 : Math.floor(index / 6);
  const startedAt = live ? new Date(now.getTime() - (duration + 20) * 1000).toISOString() : iso(startDaysAgo, 10 + (index % 8), (index * 7) % 60);

  return {
    id: `call_${index + 1}`,
    org_id: DEMO_ORG.id,
    campaign_id: campaignId,
    campaign_lead_id: null,
    lead_id: lead.id,
    agent_id: campaign.agent_id,
    agent_version_id: campaign.agent_version_id,
    phone_number_id: campaign.phone_number_id,
    direction: isInbound ? "inbound" : "outbound",
    from_number: isInbound ? lead.phone : (campaign.phone_number?.e164 ?? "+918065432100"),
    to_number: isInbound ? "+918008765432" : lead.phone,
    is_test: false,
    status: live ? "in_progress" : "completed",
    outcome,
    end_reason: live ? null : answered ? (index % 3 === 0 ? "caller hung up" : "agent ended") : "no answer",
    livekit_room: `call-${index + 1}-${Math.random().toString(36).slice(2, 7)}`,
    dograh_run_id: `dgr_run_${90000 + index}`,
    provider_call_id: `prov_${520000 + index}`,
    attempt_number: 1 + (index % 3),
    queued_at: startedAt,
    ringing_at: answered ? startedAt : null,
    answered_at: answered ? startedAt : null,
    ended_at: live ? null : new Date(new Date(startedAt).getTime() + duration * 1000).toISOString(),
    duration_seconds: duration,
    recording_path: answered && !live ? `${DEMO_ORG.id}/2026/12/call_${index + 1}.mp3` : null,
    recording_status: answered && !live ? (index % 11 === 0 ? "processing" : "ready") : "none",
    transcript_status: answered && !live ? "ready" : "none",
    summary: live
      ? null
      : answered
        ? index % 4 === 0
          ? "Customer is actively looking for a 3BHK near Benz Circle. Budget is capped at ₹65 lakh and they want to visit this weekend."
          : index % 4 === 1
            ? "Customer asked about home-loan eligibility and school proximity. Interested but wants a brochure before deciding on a visit."
            : index % 4 === 2
              ? "Customer is comparing two projects in Kokapet. Price is the main concern; asked for the pre-launch offer."
              : "Not interested at the moment. Asked not to be called again this quarter."
        : null,
    summary_en: null,
    sentiment: live ? "positive" : answered ? (outcome === "appointment_booked" || outcome === "interested" ? "positive" : outcome === "not_interested" || outcome === "wrong_number" ? "negative" : "neutral") : null,
    extracted: answered
      ? {
          budget: lead.qualification.budget_max
            ? `₹${Math.round(lead.qualification.budget_max / 100000)} lakh`
            : undefined,
          location: lead.qualification.location,
          property_type: lead.qualification.property_type,
          timeline: lead.qualification.timeline,
          intent_score: lead.intent_score,
        }
      : {},
    tool_error_count: index % 13 === 0 ? 1 : 0,
    interruption_count: answered ? index % 5 : null,
    avg_response_ms: answered ? 680 + ((index * 97) % 520) : null,
    review_score: index % 6 === 0 ? 3 : index % 4 === 0 ? 5 : null,
    review_tags: index % 13 === 0 ? ["tool-failure"] : index % 6 === 0 ? ["too-slow"] : [],
    flagged: index % 9 === 0,
    cost_total: answered ? Number((duration * 0.0125).toFixed(2)) : 0.35,
    cost_breakdown: answered
      ? {
          telephony: Number((duration * 0.004).toFixed(2)),
          stt: Number((duration * 0.0022).toFixed(2)),
          llm: Number((duration * 0.0038).toFixed(2)),
          tts: Number((duration * 0.0025).toFixed(2)),
        }
      : { telephony: 0.35, stt: 0, llm: 0, tts: 0 },
    usage: answered ? { seconds: duration, tokens: duration * 38, characters: duration * 52 } : { seconds: 0 },
    disclosure_played: answered,
    created_at: startedAt,
    lead: { id: lead.id, name: lead.name, phone: lead.phone, status: lead.status, intent_score: lead.intent_score },
    campaign: { id: campaign.id, name: campaign.name },
    agent: { id: campaign.agent?.id ?? "agent_priya", name: campaign.agent?.name ?? "Priya" },
    has_appointment: outcome === "appointment_booked",
  };
});

/* --------- Transcripts for the most recent completed calls --------- */

const TRANSCRIPTS: Array<Array<Omit<CallTurn, "id" | "org_id" | "call_id" | "seq">>> = [
  [
    { role: "agent", text: "నమస్కారం అండి, నేను ప్రియా. శ్రీ వాస్తు రియల్టీ తరఫున కాల్ చేస్తున్నాను. ఈ కాల్ ఆటోమేటెడ్ మరియు రికార్డ్ అవుతుంది.", text_en: "Hello, this is Priya from Sri Vaastu Realty. This call is automated and recorded.", start_ms: 0, end_ms: 7200, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "user", text: "చెప్పండి.", text_en: "Go ahead.", start_ms: 7600, end_ms: 8600, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "agent", text: "మీరు బెంజ్ సర్కిల్ దగ్గర 3BHK ఫ్లాట్ కోసం ఆసక్తి చూపారని చూశాను. ఇప్పుడు కూడా అదే వెతుకుతున్నారా?", text_en: "I see you were interested in a 3BHK near Benz Circle. Are you still looking for that?", start_ms: 9000, end_ms: 16800, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "user", text: "అవునండి, కానీ బడ్జెట్ కొంచెం తక్కువ. 65 లక్షల లోపు ఉండాలి.", text_en: "Yes, but my budget is a bit lower. It should be under 65 lakh.", start_ms: 17200, end_ms: 24100, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "tool", text: null, text_en: null, start_ms: 24400, end_ms: 24900, interrupted: false, tool_name: "knowledge_search", tool_input: { query: "3BHK under 65 lakh Benz Circle", limit: 3 }, tool_output: { results: [{ title: "Sunrise Towers price list", score: 0.86 }, { title: "Vaastu Heights floor plans", score: 0.79 }] }, tool_latency_ms: 470, tool_error: null },
    { role: "agent", text: "తప్పకుండా. 65 లక్షల లోపు బెంజ్ సర్కిల్ చుట్టుపక్కల రెండు ప్రాజెక్టులు ఉన్నాయి. ఈ వీకెండ్ సైట్ విజిట్ ఏర్పాటు చేయగలనా?", text_en: "Of course. There are two projects around Benz Circle under 65 lakh. Shall I arrange a site visit this weekend?", start_ms: 25200, end_ms: 33600, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "user", text: "శనివారం ఉదయం అయితే బాగుంటుంది.", text_en: "Saturday morning would be good.", start_ms: 34000, end_ms: 38200, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "tool", text: null, text_en: null, start_ms: 38500, end_ms: 39200, interrupted: false, tool_name: "check_availability", tool_input: { date: "2026-12-05", slot_minutes: 30 }, tool_output: { slots: ["10:00", "10:30", "11:00"] }, tool_latency_ms: 690, tool_error: null },
    { role: "agent", text: "శనివారం ఉదయం పది గంటలకు లేదా పదకొండు గంటలకు స్లాట్ ఉంది. మీకు ఏది అనుకూలం?", text_en: "Saturday has a 10 AM or 11 AM slot. Which suits you?", start_ms: 39600, end_ms: 45900, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "user", text: "పది గంటలు సరిపోతుంది.", text_en: "10 AM works.", start_ms: 46300, end_ms: 49200, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "tool", text: null, text_en: null, start_ms: 49500, end_ms: 50700, interrupted: false, tool_name: "book_appointment", tool_input: { lead_id: "lead_1", starts_at: "2026-12-05T10:00:00+05:30", location: "Sunrise Towers site office" }, tool_output: { status: "booked", appointment_id: "apt_1" }, tool_latency_ms: 1180, tool_error: null },
    { role: "agent", text: "బుక్ అయింది అండి. శనివారం ఉదయం పది గంటలకు సన్‌రైజ్ టవర్స్ సైట్ ఆఫీస్‌కు రండి. వాట్సాప్‌లో వివరాలు పంపుతాను.", text_en: "It is booked. Please come to the Sunrise Towers site office at 10 AM on Saturday. I will send the details on WhatsApp.", start_ms: 51000, end_ms: 59400, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "user", text: "ధన్యవాదాలు.", text_en: "Thank you.", start_ms: 59800, end_ms: 61100, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
  ],
  [
    { role: "agent", text: "నమస్కారం అండి! నేను శ్రీ వాస్తు రియల్టీ నుండి ప్రియా మాట్లాడుతున్నాను. ఈ కాల్ ఆటోమేటెడ్ మరియు రికార్డ్ అవుతుంది.", text_en: "Hello! This is Priya from Sri Vaastu Realty. This call is automated and recorded.", start_ms: 0, end_ms: 7800, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "user", text: "అవును, చెప్పండి.", text_en: "Yes, tell me.", start_ms: 8100, end_ms: 8900, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "agent", text: "కొకపేట్ దగ్గర విల్లా ప్రాజెక్ట్ గురించి మీరు విచారించారు. మీ బడ్జెట్ ఎంత వరకు ఉంటుంది?", text_en: "You enquired about a villa project near Kokapet. What is your budget range?", start_ms: 9200, end_ms: 15400, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "user", text: "ఒక కోటి ఇరవై లక్షల వరకు చూస్తున్నాను. లోన్ ఎలా ఉంటుంది?", text_en: "I am looking up to 1.2 crore. How does the loan work?", start_ms: 15800, end_ms: 21300, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "tool", text: null, text_en: null, start_ms: 21600, end_ms: 22300, interrupted: false, tool_name: "knowledge_search", tool_input: { query: "villa loan eligibility 1.2 crore", limit: 3 }, tool_output: { results: [{ title: "Financing and loan partners", score: 0.81 }, { title: "Kokapet villa price list", score: 0.74 }] }, tool_latency_ms: 640, tool_error: null },
    { role: "agent", text: "మా మూడు బ్యాంక్ భాగస్వాములతో ఎనభై శాతం వరకు లోన్ వస్తుంది. కావాలంటే లోన్ టీమ్ మీకు కాల్ చేస్తుంది.", text_en: "With our three bank partners you can get up to 80 percent. If you like, the loan team can call you.", start_ms: 22600, end_ms: 30800, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "user", text: "సరే, కానీ నేను ఈ వారం బిజీ. వచ్చే వారం కాల్ చేయండి.", text_en: "Okay, but I am busy this week. Call me next week.", start_ms: 31200, end_ms: 36100, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "agent", text: "తప్పకుండా. వచ్చే సోమవారం సాయంత్రం నాలుగు గంటలకు కాల్ చేస్తాను. ధన్యవాదాలు.", text_en: "Certainly. I will call next Monday at 4 PM. Thank you.", start_ms: 36400, end_ms: 41500, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
  ],
  [
    { role: "agent", text: "నమస్కారం, ఈ కాల్ ఆటోమేట్ అసిస్టెంట్ ద్వారా జరుగుతోంది. మీరు సన్‌రైజ్ టవర్స్ గురించి ఆసక్తి చూపారు.", text_en: "Hello, this call is through an automated assistant. You showed interest in Sunrise Towers.", start_ms: 0, end_ms: 6900, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "user", text: "ఇప్పుడు అవసరం లేదు, ఆస్తి ఇప్పటికే కొన్నాను.", text_en: "Not needed now, I already bought a property.", start_ms: 7200, end_ms: 10800, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "agent", text: "అర్థమైంది, అభినందనలు. మీ నంబర్‌ను కాలింగ్ జాబితా నుండి తీసివేస్తాను. ధన్యవాదాలు.", text_en: "Understood, congratulations. I will remove your number from our calling list. Thank you.", start_ms: 11200, end_ms: 17100, interrupted: false, tool_name: null, tool_input: null, tool_output: null, tool_latency_ms: null, tool_error: null },
    { role: "tool", text: null, text_en: null, start_ms: 17400, end_ms: 18100, interrupted: false, tool_name: "crm_update", tool_input: { lead_id: "lead_3", outcome: "not_interested", do_not_call: true }, tool_output: { status: "ok" }, tool_latency_ms: 520, tool_error: null },
  ],
];

// Attach the richest transcript to the most recent completed calls.
const completed = DEMO_CALLS.filter((call) => call.status === "completed" && call.transcript_status === "ready");

// Keep the first calls consistent with their transcripts.
const CALLOUT_OVERRIDES = [
  {
    outcome: "appointment_booked" as CallOutcome,
    duration: 64,
    sentiment: "positive" as const,
    summary:
      "Customer is actively looking for a 3BHK near Benz Circle. Budget is capped at ₹65 lakh and they booked a Saturday 10 AM site visit.",
    review_score: 5,
    cost: 0.8,
    extracted: {
      budget: "₹65 lakh",
      location: "Benz Circle",
      property_type: "3BHK",
      timeline: "1–3 months",
      intent_score: 82,
    },
  },
  {
    outcome: "callback_requested" as CallOutcome,
    duration: 44,
    sentiment: "neutral" as const,
    summary:
      "Customer asked about home-loan eligibility for a ₹1.2 crore villa and asked to be called back next Monday at 4 PM.",
    review_score: 4,
    cost: 0.55,
    extracted: {
      budget: "₹1.2 crore",
      location: "Kokapet",
      property_type: "Villa",
      timeline: "3–6 months",
      intent_score: 64,
    },
  },
  {
    outcome: "not_interested" as CallOutcome,
    duration: 20,
    sentiment: "negative" as const,
    summary: "Customer already bought a property and asked to be removed from the calling list.",
    review_score: 5,
    cost: 0.25,
    extracted: {
      budget: null,
      location: null,
      property_type: null,
      timeline: null,
      intent_score: 5,
    },
  },
];

CALLOUT_OVERRIDES.forEach((override, index) => {
  const call = DEMO_CALLS[index];
  if (!call) return;
  call.outcome = override.outcome;
  call.duration_seconds = override.duration;
  call.sentiment = override.sentiment;
  call.summary = override.summary;
  call.review_score = override.review_score;
  call.cost_total = override.cost;
  call.has_appointment = override.outcome === "appointment_booked";
  call.extracted = override.extracted;
  call.ended_at = new Date(new Date(call.created_at).getTime() + override.duration * 1000).toISOString();
});

TRANSCRIPTS.forEach((script, scriptIndex) => {
  const call = completed[scriptIndex];
  if (!call) return;
  call.transcript_status = "ready";
  call.turns = script.map((turn, index) => ({
    ...turn,
    id: scriptIndex * 100 + index,
    org_id: DEMO_ORG.id,
    call_id: call.id,
    seq: index + 1,
  }));
  call.notes = [
    {
      id: `note_${scriptIndex}`,
      org_id: DEMO_ORG.id,
      call_id: call.id,
      author_id: "user_priya",
      author_name: "Priya Namburi",
      body:
        scriptIndex === 0
          ? "Good call. Confirmed the site visit and the WhatsApp confirmation went out."
          : scriptIndex === 1
            ? "Loan question answered well, but the callback should have been logged against the lead. Will check the tool config."
            : "Correct opt-out handling — number marked do-not-call immediately.",
      created_at: iso(scriptIndex + 1, 13, 0),
    },
  ];
});

export const DEMO_CAMPAIGN_LEADS: CampaignLead[] = DEMO_LEADS.slice(0, 40).map((lead, index) => {
  const campaign = DEMO_CAMPAIGNS[index % 4];
  const status = (
    index % 11 === 0 ? "do_not_call"
    : index % 7 === 0 ? "callback"
    : index % 5 === 0 ? "done"
    : index % 3 === 0 ? "answered"
    : index % 4 === 0 ? "no_answer"
    : "pending"
  ) as CampaignLead["status"];
  return {
    campaign_id: campaign.id,
    lead_id: lead.id,
    org_id: DEMO_ORG.id,
    status,
    attempts: status === "pending" ? 0 : 1 + (index % 3),
    priority: index % 4,
    last_attempt_at: status === "pending" ? null : iso(index % 7, 12, 0),
    next_attempt_at: status === "pending" || status === "callback" ? isoAt(index % 3, 11, 0) : null,
    last_outcome: status === "pending" ? null : weightedOutcome(),
    dograh_run_id: status === "pending" ? null : `dgr_run_${80000 + index}`,
    last_call_id: status === "pending" ? null : DEMO_CALLS[index]?.id ?? null,
    lead,
  };
});

export const DEMO_LOCATIONS: Location[] = [
  { id: "loc_sunrise", org_id: DEMO_ORG.id, name: "Sunrise Towers site office", address: "Benz Circle, Vijayawada", map_url: "https://maps.google.com/?q=Benz+Circle+Vijayawada", calendar_connection_id: "cal_google", active: true },
  { id: "loc_kokapet", org_id: DEMO_ORG.id, name: "Kokapet experience centre", address: "Financial District, Hyderabad", map_url: null, calendar_connection_id: "cal_google", active: true },
  { id: "loc_guntur", org_id: DEMO_ORG.id, name: "Brodipet sales desk", address: "Brodipet, Guntur", map_url: null, calendar_connection_id: null, active: false },
];

export const DEMO_CALENDAR: CalendarConnection = {
  id: "cal_google",
  org_id: DEMO_ORG.id,
  provider: "google",
  account_email: "sitevisits@srivaastu.in",
  calendar_id: "primary",
  timezone: "Asia/Kolkata",
  status: "connected",
  last_synced_at: iso(0, 9, 50),
  last_error: null,
};

export const DEMO_AVAILABILITY: AvailabilityRule[] = [1, 2, 3, 4, 5, 6].map((weekday) => ({
  id: `avail_${weekday}`,
  org_id: DEMO_ORG.id,
  location_id: "loc_sunrise",
  weekday,
  start_time: weekday === 6 ? "09:30" : "10:00",
  end_time: weekday === 6 ? "14:00" : "18:30",
  slot_minutes: 30,
  buffer_minutes: 15,
  min_notice_minutes: 120,
  max_per_day: 12,
  capacity_per_slot: 1,
}));

export const DEMO_APPOINTMENTS: Appointment[] = [
  { id: "apt_1", org_id: DEMO_ORG.id, lead_id: "lead_1", call_id: "call_1", location_id: "loc_sunrise", calendar_connection_id: "cal_google", title: "Site visit — Sunrise Towers 3BHK", starts_at: isoAt(0, 10, 0), ends_at: isoAt(0, 10, 30), status: "booked", booked_by: "agent", assigned_to: "user_kiran", external_event_id: "gcal_evt_1", external_sync_status: "synced", cancel_reason: null, notes: "Prefers Telugu. Wants to see the 3BHK model flat.", reminder_state: { reminder_24h: "delivered", reminder_2h: "sent" }, lead: { id: "lead_1", name: "Srinivas Rao", phone: "+919876510000" }, location: { id: "loc_sunrise", name: "Sunrise Towers site office" }, call: { id: "call_1", outcome: "appointment_booked" } },
  { id: "apt_2", org_id: DEMO_ORG.id, lead_id: "lead_2", call_id: "call_2", location_id: "loc_sunrise", calendar_connection_id: "cal_google", title: "Site visit — Vaastu Heights 2BHK", starts_at: isoAt(0, 12, 30), ends_at: isoAt(0, 13, 0), status: "booked", booked_by: "agent", assigned_to: "user_kiran", external_event_id: "gcal_evt_2", external_sync_status: "synced", cancel_reason: null, notes: null, reminder_state: { reminder_24h: "delivered" }, lead: { id: "lead_2", name: "Lakshmi Devi", phone: "+919876510137" }, location: { id: "loc_sunrise", name: "Sunrise Towers site office" }, call: { id: "call_2", outcome: "appointment_booked" } },
  { id: "apt_3", org_id: DEMO_ORG.id, lead_id: "lead_3", call_id: null, location_id: "loc_kokapet", calendar_connection_id: "cal_google", title: "Villa walkthrough — Kokapet", starts_at: isoAt(0, 16, 0), ends_at: isoAt(0, 17, 0), status: "rescheduled", booked_by: "agent", assigned_to: "user_priya", external_event_id: "gcal_evt_3", external_sync_status: "pending", cancel_reason: null, notes: "Moved from Tuesday at the customer's request.", reminder_state: { reminder_24h: "sent" }, lead: { id: "lead_3", name: "Venkata Ramana", phone: "+919876510274" }, location: { id: "loc_kokapet", name: "Kokapet experience centre" }, call: { id: "call_3", outcome: "appointment_booked" } },
  { id: "apt_4", org_id: DEMO_ORG.id, lead_id: "lead_4", call_id: "call_4", location_id: "loc_sunrise", calendar_connection_id: "cal_google", title: "Site visit — Sunrise Towers", starts_at: isoAt(1, 11, 0), ends_at: isoAt(1, 11, 30), status: "booked", booked_by: "agent", assigned_to: null, external_event_id: "gcal_evt_4", external_sync_status: "synced", cancel_reason: null, notes: null, reminder_state: { reminder_24h: "queued" }, lead: { id: "lead_4", name: "Padmavathi Y", phone: "+919876510411" }, location: { id: "loc_sunrise", name: "Sunrise Towers site office" }, call: { id: "call_4", outcome: "appointment_booked" } },
  { id: "apt_5", org_id: DEMO_ORG.id, lead_id: "lead_5", call_id: "call_5", location_id: "loc_kokapet", calendar_connection_id: "cal_google", title: "Site visit — Kokapet villas", starts_at: isoAt(2, 15, 30), ends_at: isoAt(2, 16, 30), status: "booked", booked_by: "agent", assigned_to: "user_priya", external_event_id: "gcal_evt_5", external_sync_status: "synced", cancel_reason: null, notes: null, reminder_state: {}, lead: { id: "lead_5", name: "Satish Babu", phone: "+919876510548" }, location: { id: "loc_kokapet", name: "Kokapet experience centre" }, call: { id: "call_5", outcome: "appointment_booked" } },
  { id: "apt_6", org_id: DEMO_ORG.id, lead_id: "lead_6", call_id: null, location_id: "loc_sunrise", calendar_connection_id: "cal_google", title: "Manual booking — Sunrise Towers", starts_at: isoAt(3, 10, 30), ends_at: isoAt(3, 11, 0), status: "booked", booked_by: "user:user_kiran", assigned_to: "user_kiran", external_event_id: "gcal_evt_6", external_sync_status: "synced", cancel_reason: null, notes: "Walk-in from the weekend hoarding.", reminder_state: {}, lead: { id: "lead_6", name: "Naveen Chowdary", phone: "+919876510685" }, location: { id: "loc_sunrise", name: "Sunrise Towers site office" } },
  { id: "apt_7", org_id: DEMO_ORG.id, lead_id: "lead_7", call_id: "call_7", location_id: "loc_sunrise", calendar_connection_id: "cal_google", title: "Site visit — 3BHK", starts_at: iso(1, 11, 0), ends_at: iso(1, 11, 30), status: "completed", booked_by: "agent", assigned_to: "user_kiran", external_event_id: "gcal_evt_7", external_sync_status: "synced", cancel_reason: null, notes: null, reminder_state: { reminder_24h: "delivered", reminder_2h: "delivered" }, lead: { id: "lead_7", name: "Sravani K", phone: "+919876510822" }, location: { id: "loc_sunrise", name: "Sunrise Towers site office" } },
  { id: "apt_8", org_id: DEMO_ORG.id, lead_id: "lead_8", call_id: "call_8", location_id: "loc_kokapet", calendar_connection_id: "cal_google", title: "Villa walkthrough", starts_at: iso(2, 16, 0), ends_at: iso(2, 17, 0), status: "no_show", booked_by: "agent", assigned_to: "user_priya", external_event_id: "gcal_evt_8", external_sync_status: "synced", cancel_reason: null, notes: "Called twice, no response.", reminder_state: { reminder_24h: "delivered", reminder_2h: "delivered" }, lead: { id: "lead_8", name: "Ramesh Naidu", phone: "+919876510959" }, location: { id: "loc_kokapet", name: "Kokapet experience centre" } },
  { id: "apt_9", org_id: DEMO_ORG.id, lead_id: "lead_9", call_id: "call_9", location_id: "loc_sunrise", calendar_connection_id: "cal_google", title: "Site visit — Sunrise Towers", starts_at: iso(3, 12, 0), ends_at: iso(3, 12, 30), status: "completed", booked_by: "agent", assigned_to: "user_kiran", external_event_id: "gcal_evt_9", external_sync_status: "synced", cancel_reason: null, notes: null, reminder_state: {}, lead: { id: "lead_9", name: "Jyothi Prasad", phone: "+919876511096" }, location: { id: "loc_sunrise", name: "Sunrise Towers site office" } },
  { id: "apt_10", org_id: DEMO_ORG.id, lead_id: "lead_10", call_id: "call_10", location_id: "loc_sunrise", calendar_connection_id: "cal_google", title: "Site visit — 2BHK", starts_at: iso(4, 10, 0), ends_at: iso(4, 10, 30), status: "cancelled", booked_by: "agent", assigned_to: null, external_event_id: null, external_sync_status: null, cancel_reason: "Customer travelling", notes: null, reminder_state: {}, lead: { id: "lead_10", name: "Manoj Kumar", phone: "+919876511233" } },
];

export const DEMO_KB_DOCUMENTS: KbDocument[] = [
  { id: "kb_1", org_id: DEMO_ORG.id, title: "Sunrise Towers — project brochure", source_type: "file", source_url: null, storage_path: "org_sri_vaastu/kb_1/brochure.pdf", mime_type: "application/pdf", size_bytes: 2_840_112, language: "mixed", status: "ready", status_detail: null, enabled: true, quality: "normal", chunk_count: 42, version: 3, created_at: iso(60), updated_at: iso(6), used_by_agents: 2, created_by_name: "Priya Namburi" },
  { id: "kb_2", org_id: DEMO_ORG.id, title: "Price list — December 2026", source_type: "file", source_url: null, storage_path: "org_sri_vaastu/kb_2/prices-dec.xlsx", mime_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size_bytes: 84_221, language: "en", status: "ready", status_detail: null, enabled: true, quality: "normal", chunk_count: 12, version: 5, created_at: iso(9), updated_at: iso(0, 8, 30), used_by_agents: 2, created_by_name: "Ravi Kumar" },
  { id: "kb_3", org_id: DEMO_ORG.id, title: "Customer FAQs (Telugu)", source_type: "faq", source_url: null, storage_path: null, mime_type: null, size_bytes: null, language: "te", status: "ready", status_detail: null, enabled: true, quality: "normal", chunk_count: 28, version: 2, created_at: iso(45), updated_at: iso(12), used_by_agents: 2, created_by_name: "Priya Namburi" },
  { id: "kb_4", org_id: DEMO_ORG.id, title: "Amenities and specifications", source_type: "file", source_url: null, storage_path: "org_sri_vaastu/kb_4/amenities.pdf", mime_type: "application/pdf", size_bytes: 1_201_400, language: "en", status: "processing", status_detail: null, enabled: true, quality: "normal", chunk_count: 0, version: 1, created_at: iso(0, 7, 40), updated_at: iso(0, 7, 42), used_by_agents: 0, created_by_name: "Priya Namburi" },
  { id: "kb_5", org_id: DEMO_ORG.id, title: "RERA approvals and legal documents", source_type: "file", source_url: null, storage_path: "org_sri_vaastu/kb_5/rera.pdf", mime_type: "application/pdf", size_bytes: 5_882_001, language: "en", status: "failed", status_detail: "Scanned PDF with no extractable text. Enable OCR and retry.", enabled: false, quality: "low", chunk_count: 0, version: 1, created_at: iso(4), updated_at: iso(4, 12, 10), used_by_agents: 0, created_by_name: "Ravi Kumar" },
  { id: "kb_6", org_id: DEMO_ORG.id, title: "Website — srivaastu.in Projects", source_type: "url", source_url: "https://srivaastu.in/projects", storage_path: null, mime_type: null, size_bytes: null, language: "mixed", status: "ready", status_detail: null, enabled: true, quality: "normal", chunk_count: 19, version: 1, created_at: iso(20), updated_at: iso(14), used_by_agents: 1, created_by_name: "Suresh Babu" },
];

const CHUNK_TEXTS = [
  "సన్‌రైజ్ టవర్స్ ప్రాజెక్ట్ బెంజ్ సర్కిల్‌కు 1.2 కి.మీ దూరంలో ఉంది. మొత్తం 2.4 ఎకరాల స్థలంలో 180 ఫ్లాట్లు నిర్మిస్తున్నారు.",
  "3BHK ఫ్లాట్ విస్తీర్ణం 1,650 చదరపు అడుగులు. ధర ₹62 లక్షల నుండి ₹71 లక్షల వరకు. కార్ పార్కింగ్ మరియు క్లబ్‌హౌస్ ధరలో చేర్చబడ్డాయి.",
  "ప్రస్తుతం అందుబాటులో ఉన్న ఫ్లాట్లు: 12, 14, 16, 18వ అంతస్తుల్లో తూర్పు ముఖం ఫ్లాట్లు. బుకింగ్ అడ్వాన్స్ ₹2 లక్షలు.",
  "లోన్ సౌకర్యం: HDFC, SBI మరియు ICICI బ్యాంకులతో టై-అప్ ఉంది. గరిష్టంగా 80% ఫండింగ్, 20 సంవత్సరాల టెన్యూర్.",
  "సైట్ విజిట్ సమయం: సోమవారం నుండి శనివారం, ఉదయం 10 నుండి సాయంత్రం 6:30 వరకు. ఆదివారం ముందస్తు అపాయింట్‌మెంట్‌తో.",
  "అమెనిటీస్: జిమ్, స్విమ్మింగ్ పూల్, పిల్లల పార్క్, క్లబ్ హౌస్, 24 గంటల భద్రత, డీజిల్ జనరేటర్ బ్యాకప్.",
  "RERA నంబర్ P02100005432. అన్ని అనుమతులు విజయవాడ మునిసిపల్ కార్పొరేషన్ నుండి పొందబడ్డాయి.",
  "నిర్మాణం డిసెంబర్ 2027 నాటికి పూర్తవుతుంది. ఒప్పందంలో ఆలస్యం జరిగితే నెలకు ₹30,000 పరిహారం ఇవ్వబడుతుంది.",
];

export const DEMO_KB_CHUNKS: KbChunk[] = DEMO_KB_DOCUMENTS.filter((doc) => doc.status === "ready").flatMap((doc) =>
  CHUNK_TEXTS.map((content, index) => ({
    id: `${doc.id}_chunk_${index + 1}`,
    org_id: DEMO_ORG.id,
    document_id: doc.id,
    position: index + 1,
    content,
    token_count: Math.round(content.length / 2.6),
    enabled: index !== 3,
    meta: { page: index + 1, heading: ["Location", "Pricing", "Availability", "Financing", "Visits", "Amenities", "Approvals", "Timeline"][index] },
  })),
);

export const DEMO_INTEGRATIONS: Integration[] = [
  { id: "int_livekit", org_id: DEMO_ORG.id, kind: "livekit", name: "LiveKit Cloud", config: { url: "wss://srivaastu.livekit.cloud", project: "srivaastu-prod" }, status: "connected", last_checked_at: iso(0, 9, 58), last_error: null },
  { id: "int_dograh", org_id: DEMO_ORG.id, kind: "dograh", name: "Campaign engine", config: { base_url: "https://campaigns.srivaastu.in", version: "1.4.0" }, status: "connected", last_checked_at: iso(0, 9, 57), last_error: null },
  { id: "int_calendar", org_id: DEMO_ORG.id, kind: "calendar", name: "Google Calendar", config: { account: "sitevisits@srivaastu.in" }, status: "connected", last_checked_at: iso(0, 9, 50), last_error: null },
  { id: "int_whatsapp", org_id: DEMO_ORG.id, kind: "whatsapp", name: "WhatsApp Business", config: { number: "+918008765432" }, status: "error", last_checked_at: iso(0, 8, 40), last_error: "Template 'reminder_2h' rejected: variable mismatch at {{2}}." },
  { id: "int_crm", org_id: DEMO_ORG.id, kind: "crm", name: "Zoho CRM", config: { org: "srivaastu" }, status: "disconnected", last_checked_at: null, last_error: null },
  { id: "int_mcp", org_id: DEMO_ORG.id, kind: "mcp", name: "Inventory MCP server", config: { endpoint: "https://mcp.srivaastu.in/sse" }, status: "connected", last_checked_at: iso(1, 16, 0), last_error: null },
];

export const DEMO_USAGE: UsageDay[] = Array.from({ length: 30 }).map((_, index) => {
  const daysAgo = 29 - index;
  const weekend = [0, 6].includes(new Date(now.getTime() - daysAgo * DAY).getDay());
  const calls = Math.round((weekend ? 34 : 58) + random() * 26);
  const answered = Math.round(calls * (0.58 + random() * 0.14));
  const minutes = Math.round(answered * (2.4 + random() * 1.6));
  const telephony = Number((minutes * 0.55).toFixed(2));
  const stt = Number((minutes * 0.28).toFixed(2));
  const llm = Number((minutes * 0.32).toFixed(2));
  const tts = Number((minutes * 0.24).toFixed(2));
  return {
    org_id: DEMO_ORG.id,
    date: dateOnly(daysAgo),
    calls,
    answered,
    minutes,
    cost_telephony: telephony,
    cost_stt: stt,
    cost_llm: llm,
    cost_tts: tts,
    cost_total: Number((telephony + stt + llm + tts).toFixed(2)),
    appointments_booked: Math.round(answered * 0.06),
    qualified: Math.round(answered * 0.34),
  };
});

export const DEMO_NOTIFICATIONS: Notification[] = [
  { id: "notif_1", org_id: DEMO_ORG.id, lead_id: "lead_1", appointment_id: "apt_1", channel: "whatsapp", to_address: "+919876510000", status: "delivered", scheduled_at: iso(0, 8, 0), sent_at: iso(0, 8, 0), error: null },
  { id: "notif_2", org_id: DEMO_ORG.id, lead_id: "lead_2", appointment_id: "apt_2", channel: "whatsapp", to_address: "+919876510137", status: "sent", scheduled_at: iso(0, 8, 30), sent_at: iso(0, 8, 30), error: null },
  { id: "notif_3", org_id: DEMO_ORG.id, lead_id: "lead_3", appointment_id: "apt_3", channel: "sms", to_address: "+919876510274", status: "failed", scheduled_at: iso(1, 9, 0), sent_at: null, error: "DND registry blocked" },
  { id: "notif_4", org_id: DEMO_ORG.id, lead_id: "lead_4", appointment_id: "apt_4", channel: "whatsapp", to_address: "+919876510411", status: "queued", scheduled_at: isoAt(1, 9, 0), sent_at: null, error: null },
];

export const DEMO_TEMPLATES: NotificationTemplate[] = [
  { id: "tpl_1", org_id: DEMO_ORG.id, key: "appointment_confirmation", channel: "whatsapp", language: "te", body: "నమస్కారం {{name}}, మీ సైట్ విజిట్ {{date}} న {{time}} కి బుక్ అయింది. చిరునామా: {{location}}.", active: true },
  { id: "tpl_2", org_id: DEMO_ORG.id, key: "reminder_24h", channel: "whatsapp", language: "te", body: "గుర్తు చేస్తున్నాము: రేపు {{time}} కి మీ సైట్ విజిట్ ఉంది. {{location}}", active: true },
  { id: "tpl_3", org_id: DEMO_ORG.id, key: "cancellation", channel: "sms", language: "en", body: "Your site visit on {{date}} has been cancelled. Reason: {{reason}}. Reply to reschedule.", active: true },
];

export const DEMO_API_KEYS: ApiKey[] = [
  { id: "key_1", org_id: DEMO_ORG.id, name: "Website lead form", prefix: "vna_live_9f2c", scopes: ["leads:write"], last_used_at: iso(0, 8, 12), created_at: iso(90), revoked_at: null },
  { id: "key_2", org_id: DEMO_ORG.id, name: "Campaign worker webhook", prefix: "vna_live_4a71", scopes: ["calls:write", "campaigns:read"], last_used_at: iso(0, 9, 57), created_at: iso(60), revoked_at: null },
];

export const DEMO_AUDIT: AuditEntry[] = [
  { id: 1, org_id: DEMO_ORG.id, actor_id: "user_ravi", actor_name: "Ravi Kumar", actor_type: "user", action: "campaign.pause", entity_type: "campaign", entity_id: "camp_guntur", summary: { reason: "Caller ID registration pending" }, ip: "203.0.113.24", created_at: iso(2, 17, 10) },
  { id: 2, org_id: DEMO_ORG.id, actor_id: "user_priya", actor_name: "Priya Namburi", actor_type: "user", action: "agent.publish", entity_type: "agent", entity_id: "agent_priya", summary: { version: 7 }, ip: "203.0.113.31", created_at: iso(2, 16, 30) },
  { id: 3, org_id: DEMO_ORG.id, actor_id: "user_ri", actor_name: "Ravi Kumar", actor_type: "user", action: "recording.play", entity_type: "call", entity_id: "call_7", summary: { duration_seconds: 214 }, ip: "203.0.113.24", created_at: iso(1, 11, 20) },
  { id: 4, org_id: DEMO_ORG.id, actor_id: "user_priya", actor_name: "Priya Namburi", actor_type: "user", action: "member.role_change", entity_type: "member", entity_id: "user_anitha", summary: { from: "viewer", to: "viewer" }, ip: "203.0.113.31", created_at: iso(3, 10, 5) },
  { id: 5, org_id: DEMO_ORG.id, actor_id: null, actor_name: "System", actor_type: "system", action: "import.complete", entity_type: "lead_import", entity_id: "import_1", summary: { valid: 238, duplicates: 12, invalid: 4 }, ip: null, created_at: iso(6, 12, 40) },
  { id: 6, org_id: DEMO_ORG.id, actor_id: "user_ravi", actor_name: "Ravi Kumar", actor_type: "user", action: "export.create", entity_type: "calls", entity_id: null, summary: { rows: 520, format: "csv" }, ip: "203.0.113.24", created_at: iso(7, 15, 30) },
];

export const DEMO_IMPORTS: LeadImport[] = [
  { id: "import_1", org_id: DEMO_ORG.id, file_name: "vijayawada-3bhk-nov.csv", status: "done", duplicate_strategy: "skip", total_rows: 254, valid_rows: 238, duplicate_rows: 12, invalid_rows: 4, created_at: iso(6, 12, 20), finished_at: iso(6, 12, 40) },
  { id: "import_2", org_id: DEMO_ORG.id, file_name: "meta-leads-nov.xlsx", status: "done", duplicate_strategy: "update", total_rows: 1020, valid_rows: 948, duplicate_rows: 61, invalid_rows: 11, created_at: iso(21, 10, 0), finished_at: iso(21, 10, 12) },
];

export const DEMO_KB_GAPS = [
  { query: "నెలవారీ నిర్వహణ ఛార్జీలు ఎంత?", count: 14, top_score: 0.31 },
  { query: "car parking extra cost?", count: 11, top_score: 0.38 },
  { query: "పాఠశాలలు దగ్గరలో ఉన్నాయా?", count: 9, top_score: 0.29 },
  { query: "possession date for phase 2", count: 7, top_score: 0.34 },
  { query: "నగదు చెల్లింపుపై డిస్కౌంట్ ఉందా?", count: 6, top_score: 0.41 },
];

export const DEMO_KB_QUERIES: KbQuery[] = [
  { id: 1, org_id: DEMO_ORG.id, agent_id: "agent_priya", call_id: "call_1", query_text: "3BHK under 65 lakh Benz Circle", chunk_ids: ["kb_2_chunk_2"], top_score: 0.86, latency_ms: 412, created_at: iso(0, 10, 12) },
  { id: 2, org_id: DEMO_ORG.id, agent_id: "agent_priya", call_id: "call_2", query_text: "loan eligibility 80 percent", chunk_ids: ["kb_1_chunk_4"], top_score: 0.81, latency_ms: 388, created_at: iso(0, 10, 24) },
  { id: 3, org_id: DEMO_ORG.id, agent_id: "agent_priya", call_id: "call_3", query_text: "possession date phase 2", chunk_ids: [], top_score: 0.34, latency_ms: 501, created_at: iso(0, 11, 3) },
];
