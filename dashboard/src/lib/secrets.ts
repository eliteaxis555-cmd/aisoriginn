import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Provider keys are encrypted at rest in organizations.settings.provider_keys.
 * The key is derived from SECRETS_ENCRYPTION_KEY (fallback: the service role key),
 * so even an owner reading the row through PostgREST only sees ciphertext.
 */
function encryptionKey() {
  const material =
    process.env.SECRETS_ENCRYPTION_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "vaani-local-development-key";
  return createHash("sha256").update(material).digest();
}

export interface SealedSecret {
  ciphertext: string;
  last4: string;
  updated_at: string;
}

export function sealSecret(value: string): SealedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return {
    ciphertext: `v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${encrypted.toString("base64url")}`,
    last4: value.slice(-4),
    updated_at: new Date().toISOString(),
  };
}

export function openSecret(sealed: unknown): string | null {
  if (!sealed || typeof sealed !== "object") return null;
  const ciphertext = (sealed as { ciphertext?: unknown }).ciphertext;
  if (typeof ciphertext !== "string") return null;
  const [version, ivPart, tagPart, dataPart] = ciphertext.split(":");
  if (version !== "v1" || !ivPart || !tagPart || !dataPart) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivPart, "base64url"));
    decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataPart, "base64url")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

export function secretLast4(sealed: unknown): string | null {
  if (!sealed || typeof sealed !== "object") return null;
  const last4 = (sealed as { last4?: unknown }).last4;
  return typeof last4 === "string" ? last4 : null;
}
