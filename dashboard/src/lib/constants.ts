import type {
  AgentStatus,
  AppointmentStatus,
  CallOutcome,
  CallStatus,
  CampaignLeadStatus,
  CampaignStatus,
  DocStatus,
  IntegrationStatus,
  LeadStatus,
  NotifStatus,
  Sentiment,
  SyncStatus,
} from "@/lib/types";

export type Tone = "neutral" | "primary" | "success" | "warning" | "danger" | "info" | "muted";

export interface StatusMeta {
  label: string;
  tone: Tone;
}

export const CAMPAIGN_STATUS: Record<CampaignStatus, StatusMeta> = {
  draft: { label: "Draft", tone: "muted" },
  scheduled: { label: "Scheduled", tone: "info" },
  starting: { label: "Starting", tone: "info" },
  running: { label: "Running", tone: "success" },
  paused: { label: "Paused", tone: "warning" },
  completed: { label: "Completed", tone: "primary" },
  stopped: { label: "Stopped", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
};

export const CAMPAIGN_LEAD_STATUS: Record<CampaignLeadStatus, StatusMeta> = {
  pending: { label: "Pending", tone: "muted" },
  calling: { label: "Calling", tone: "info" },
  answered: { label: "Answered", tone: "primary" },
  no_answer: { label: "No answer", tone: "neutral" },
  busy: { label: "Busy", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  callback: { label: "Callback", tone: "info" },
  done: { label: "Done", tone: "success" },
  skipped: { label: "Skipped", tone: "muted" },
  do_not_call: { label: "Do not call", tone: "danger" },
};

export const LEAD_STATUS: Record<LeadStatus, StatusMeta> = {
  new: { label: "New", tone: "muted" },
  contacted: { label: "Contacted", tone: "info" },
  qualified: { label: "Qualified", tone: "success" },
  nurturing: { label: "Nurturing", tone: "warning" },
  converted: { label: "Converted", tone: "primary" },
  lost: { label: "Lost", tone: "neutral" },
  do_not_call: { label: "Do not call", tone: "danger" },
};

export const CALL_STATUS: Record<CallStatus, StatusMeta> = {
  queued: { label: "Queued", tone: "muted" },
  ringing: { label: "Ringing", tone: "info" },
  in_progress: { label: "Live", tone: "success" },
  completed: { label: "Completed", tone: "primary" },
  no_answer: { label: "No answer", tone: "neutral" },
  busy: { label: "Busy", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "muted" },
};

export const CALL_OUTCOME: Record<CallOutcome, StatusMeta> = {
  appointment_booked: { label: "Appointment booked", tone: "success" },
  interested: { label: "Interested", tone: "primary" },
  callback_requested: { label: "Callback requested", tone: "info" },
  not_interested: { label: "Not interested", tone: "neutral" },
  wrong_number: { label: "Wrong number", tone: "warning" },
  voicemail: { label: "Voicemail", tone: "muted" },
  no_answer: { label: "No answer", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
  unknown: { label: "Unknown", tone: "muted" },
};

export const APPOINTMENT_STATUS: Record<AppointmentStatus, StatusMeta> = {
  booked: { label: "Booked", tone: "primary" },
  rescheduled: { label: "Rescheduled", tone: "info" },
  cancelled: { label: "Cancelled", tone: "danger" },
  completed: { label: "Completed", tone: "success" },
  no_show: { label: "No show", tone: "warning" },
};

export const DOC_STATUS: Record<DocStatus, StatusMeta> = {
  queued: { label: "Queued", tone: "muted" },
  processing: { label: "Processing", tone: "info" },
  ready: { label: "Ready", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
};

export const AGENT_STATUS: Record<AgentStatus, StatusMeta> = {
  draft: { label: "Draft", tone: "muted" },
  published: { label: "Published", tone: "success" },
  archived: { label: "Archived", tone: "neutral" },
};

export const INTEGRATION_STATUS: Record<IntegrationStatus, StatusMeta> = {
  disconnected: { label: "Not connected", tone: "muted" },
  connected: { label: "Connected", tone: "success" },
  error: { label: "Error", tone: "danger" },
};

export const SYNC_STATUS: Record<SyncStatus, StatusMeta> = {
  pending: { label: "Syncing", tone: "info" },
  synced: { label: "Synced", tone: "success" },
  error: { label: "Sync error", tone: "danger" },
};

export const NOTIF_STATUS: Record<NotifStatus, StatusMeta> = {
  queued: { label: "Queued", tone: "muted" },
  sent: { label: "Sent", tone: "info" },
  delivered: { label: "Delivered", tone: "success" },
  read: { label: "Read", tone: "primary" },
  failed: { label: "Failed", tone: "danger" },
};

export const SENTIMENT: Record<Sentiment, StatusMeta> = {
  positive: { label: "Positive", tone: "success" },
  neutral: { label: "Neutral", tone: "neutral" },
  negative: { label: "Negative", tone: "danger" },
};

export const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  agent: "Agent",
  viewer: "Viewer",
};

export const WEEKDAYS = [
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
  { value: 7, short: "Sun", long: "Sunday" },
];

export const TOOL_CATALOG = [
  {
    key: "knowledge_search",
    name: "Knowledge search",
    description: "Answer questions from your project documents and FAQs.",
  },
  {
    key: "check_availability",
    name: "Check availability",
    description: "Look up open site-visit slots before booking.",
  },
  {
    key: "book_appointment",
    name: "Book appointment",
    description: "Create a site visit and write it to the calendar.",
  },
  {
    key: "reschedule_appointment",
    name: "Reschedule appointment",
    description: "Move an existing booking to a new slot.",
  },
  {
    key: "cancel_appointment",
    name: "Cancel appointment",
    description: "Cancel a booking and notify the lead.",
  },
  {
    key: "crm_update",
    name: "Update CRM",
    description: "Push qualification results to the CRM record.",
  },
  {
    key: "send_notification",
    name: "Send notification",
    description: "Send a WhatsApp, SMS or email message.",
  },
] as const;

export const OUTCOME_ORDER: CallOutcome[] = [
  "appointment_booked",
  "interested",
  "callback_requested",
  "not_interested",
  "wrong_number",
  "voicemail",
  "no_answer",
  "failed",
  "unknown",
];
