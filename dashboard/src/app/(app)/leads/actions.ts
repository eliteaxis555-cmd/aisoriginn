"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

const PHONE_RE = /^\+[1-9][0-9]{7,14}$/;

export interface ImportPayload {
  fileName: string;
  headers: string[];
  rows: string[][];
  mapping: Record<string, number | undefined>;
  duplicateStrategy: "skip" | "update";
}

export interface ImportResult {
  ok: boolean;
  message: string;
  imported: number;
  updated: number;
  duplicates: number;
  invalid: number;
  importId?: string;
  errors: Array<{ row: number; reason: string; value: string }>;
}

function normalizePhone(raw: string) {
  const digits = String(raw ?? "").replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return digits;
}

function parseMoney(raw: string): number | null {
  if (!raw) return null;
  const text = String(raw).toLowerCase().replace(/[,₹\s]/g, "");
  const match = text.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  let value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  if (text.includes("crore") || text.includes("cr")) value *= 10_000_000;
  else if (text.includes("lakh") || text.includes("lac")) value *= 100_000;
  else if (value > 0 && value < 1000) value *= 100_000; // "65" in a budget column means 65 lakh
  return Math.round(value);
}

function splitList(raw: string) {
  return String(raw ?? "")
    .split(/[,;|]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function sanitizeKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

export async function importLeadsAction(payload: ImportPayload): Promise<ImportResult> {
  const empty: ImportResult = {
    ok: false,
    message: "Nothing to import.",
    imported: 0,
    updated: 0,
    duplicates: 0,
    invalid: 0,
    errors: [],
  };

  if (!isSupabaseConfigured()) {
    return {
      ...empty,
      ok: true,
      message: "Demo mode: import validated but not persisted. Connect Supabase to save.",
      imported: payload.rows.length,
    };
  }

  const phoneColumn = payload.mapping.phone;
  if (phoneColumn == null) {
    return { ...empty, message: "Map the phone column before importing." };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ...empty, message: "Your session expired. Sign in again." };

  const { data: membership } = await supabase
    .from("members")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (!membership) return { ...empty, message: "No organization found for this account." };
  if (!["owner", "admin"].includes(membership.role)) {
    return { ...empty, message: "Only owners and admins can import leads." };
  }

  const orgId = membership.org_id as string;

  const { data: existing } = await supabase
    .from("leads")
    .select("id, phone")
    .eq("org_id", orgId)
    .is("deleted_at", null);
  const byPhone = new Map<string, string>(((existing ?? []) as Array<{ id: string; phone: string }>).map((row) => [row.phone, row.id]));

  const seen = new Set<string>();
  const errors: ImportResult["errors"] = [];
  const toInsert: Record<string, unknown>[] = [];
  const toUpdate: Array<{ id: string; patch: Record<string, unknown> }> = [];
  let duplicates = 0;
  let invalid = 0;

  payload.rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const rawPhone = row[phoneColumn] ?? "";
    const phone = normalizePhone(rawPhone);

    if (!PHONE_RE.test(phone)) {
      invalid += 1;
      errors.push({ row: rowNumber, reason: "Phone is not a valid E.164 number", value: rawPhone });
      return;
    }
    if (seen.has(phone)) {
      duplicates += 1;
      errors.push({ row: rowNumber, reason: "Duplicate inside this file", value: rawPhone });
      return;
    }
    seen.add(phone);

    const get = (field: string) => {
      const column = payload.mapping[field];
      return column == null ? "" : String(row[column] ?? "").trim();
    };

    const qualification: Record<string, unknown> = {};
    const budgetMin = parseMoney(get("budget_min"));
    const budgetMax = parseMoney(get("budget_max"));
    if (budgetMin != null) qualification.budget_min = budgetMin;
    if (budgetMax != null) qualification.budget_max = budgetMax;
    for (const field of ["location", "property_type", "timeline"] as const) {
      const value = get(field);
      if (value) qualification[field] = value;
    }

    const customFields: Record<string, string> = {};
    payload.headers.forEach((header, columnIndex) => {
      const used = Object.values(payload.mapping).includes(columnIndex);
      if (used || !header.trim()) return;
      const value = String(row[columnIndex] ?? "").trim();
      if (value) customFields[sanitizeKey(header)] = value;
    });

    const record: Record<string, unknown> = {
      org_id: orgId,
      name: get("name") || null,
      phone,
      email: get("email") || null,
      city: get("city") || null,
      source: get("source") || "csv",
      tags: splitList(get("tags")),
      status: "new",
      qualification,
      custom_fields: customFields,
      consent_status: "unknown",
      created_by: user.id,
    };

    const existingId = byPhone.get(phone);
    if (existingId) {
      duplicates += 1;
      if (payload.duplicateStrategy === "update") {
        toUpdate.push({
          id: existingId,
          patch: {
            name: record.name ?? undefined,
            email: record.email ?? undefined,
            city: record.city ?? undefined,
            tags: record.tags,
            qualification,
            custom_fields: customFields,
          },
        });
      } else {
        errors.push({ row: rowNumber, reason: "Already exists in your leads", value: rawPhone });
      }
      return;
    }

    toInsert.push(record);
  });

  const { data: importRow, error: importError } = await supabase
    .from("lead_imports")
    .insert({
      org_id: orgId,
      file_name: payload.fileName,
      file_path: `${orgId}/inline-${Date.now()}.csv`,
      mapping: payload.mapping,
      duplicate_strategy: payload.duplicateStrategy,
      status: "importing",
      total_rows: payload.rows.length,
      valid_rows: toInsert.length,
      duplicate_rows: duplicates,
      invalid_rows: invalid,
      created_by: user.id,
    })
    .select("id")
    .single();

  if (importError || !importRow) {
    return { ...empty, message: importError?.message ?? "Could not create the import record." };
  }

  let imported = 0;
  let updated = 0;

  if (toInsert.length > 0) {
    const withImport = toInsert.map((record) => ({ ...record, import_id: importRow.id }));
    for (let index = 0; index < withImport.length; index += 100) {
      const batch = withImport.slice(index, index + 100);
      const { error } = await supabase.from("leads").insert(batch);
      if (error) {
        await supabase
          .from("lead_imports")
          .update({ status: "failed", finished_at: new Date().toISOString() })
          .eq("id", importRow.id);
        return { ...empty, message: `Import failed: ${error.message}` };
      }
      imported += batch.length;
    }
  }

  for (const item of toUpdate) {
    const { error } = await supabase.from("leads").update(item.patch).eq("id", item.id).eq("org_id", orgId);
    if (!error) updated += 1;
  }

  await supabase
    .from("lead_imports")
    .update({
      status: "done",
      valid_rows: imported,
      duplicate_rows: duplicates,
      invalid_rows: invalid,
      finished_at: new Date().toISOString(),
    })
    .eq("id", importRow.id);

  revalidatePath("/leads");
  revalidatePath("/overview");

  return {
    ok: true,
    message: `${imported} leads imported${updated ? `, ${updated} updated` : ""}.`,
    imported,
    updated,
    duplicates,
    invalid,
    importId: importRow.id,
    errors: errors.slice(0, 100),
  };
}

export interface CreateLeadInput {
  name: string;
  phone: string;
  city?: string;
  source?: string;
  notes?: string;
  tags?: string[];
}

export async function createLeadAction(input: CreateLeadInput) {
  if (!isSupabaseConfigured()) {
    return { ok: true, message: "Demo mode: lead not persisted." };
  }

  const phone = normalizePhone(input.phone);
  if (!PHONE_RE.test(phone)) {
    return { ok: false, message: "Phone must be E.164, for example +919876543210." };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Your session expired." };

  const { data: membership } = await supabase
    .from("members")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (!membership) return { ok: false, message: "No organization found." };
  if (!["owner", "admin", "agent"].includes(membership.role)) {
    return { ok: false, message: "You do not have permission to add leads." };
  }

  const { data, error } = await supabase
    .from("leads")
    .insert({
      org_id: membership.org_id,
      name: input.name || null,
      phone,
      city: input.city || null,
      source: input.source || "manual",
      tags: input.tags ?? [],
      status: "new",
      consent_status: "unknown",
      created_by: user.id,
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") return { ok: false, message: "That phone number already exists." };
    return { ok: false, message: error.message };
  }

  if (input.notes?.trim()) {
    await supabase.from("lead_notes").insert({
      org_id: membership.org_id,
      lead_id: data.id,
      author_id: user.id,
      body: input.notes.trim().slice(0, 4000),
    });
  }

  revalidatePath("/leads");
  return { ok: true, message: "Lead added.", id: data.id as string };
}
