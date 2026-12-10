import { createClient } from "@supabase/supabase-js";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";

/**
 * Server-only helpers for the demo. Nothing here is imported by the browser.
 */

function required(name: string): string {
  const value = (process.env[name] ?? "").trim();
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

export function livekitConfigured(): boolean {
  return Boolean(
    process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET,
  );
}

export function supabaseAdmin() {
  return createClient(
    required("NEXT_PUBLIC_SUPABASE_URL"),
    required("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** Priya — Site Visit Qualifier. Override with DEMO_AGENT_ID. */
export const DEFAULT_AGENT_ID = "da39a0c2-1ad3-469a-915c-74d4c026ef01";

export interface DemoRoom {
  url: string;
  token: string;
  room: string;
}

/**
 * Creates a throwaway room and returns a participant token for the browser.
 * The LiveKit worker auto-dispatches into new rooms and reads `room.metadata`
 * for the agent id and call id, so no explicit dispatch is needed.
 */
export async function createDemoRoom({
  identity,
  displayName,
  metadata,
  roomName,
}: {
  identity: string;
  displayName: string;
  metadata: Record<string, unknown>;
  roomName: string;
}): Promise<DemoRoom> {
  const url = required("LIVEKIT_URL");
  const apiKey = required("LIVEKIT_API_KEY");
  const secret = required("LIVEKIT_API_SECRET");
  const host = url
    .replace(/^wss:\/\//, "https://")
    .replace(/^ws:\/\//, "http://");

  const service = new RoomServiceClient(host, apiKey, secret);
  await service.createRoom({
    name: roomName,
    metadata: JSON.stringify(metadata),
    emptyTimeout: 300,
    departureTimeout: 20,
    maxParticipants: 4,
  });

  const token = new AccessToken(apiKey, secret, {
    identity,
    name: displayName,
    ttl: 3600,
  });
  token.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  return { url, token: await token.toJwt(), room: roomName };
}
