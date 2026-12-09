import "server-only";

import { AccessToken, RoomServiceClient } from "livekit-server-sdk";

export function livekitConfigured() {
  return Boolean(
    process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET,
  );
}

function livekitEnv() {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !secret) {
    throw new Error("LiveKit is not configured. Add LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET.");
  }
  return { url, apiKey, secret, host: url.replace(/^wss:\/\//, "https://").replace(/^ws:\/\//, "http://") };
}

export interface TestRoom {
  url: string;
  token: string;
  room: string;
}

/**
 * Creates a throwaway room and returns a participant token for the dashboard.
 * The worker auto-dispatches into new rooms and reads `room.metadata` for the
 * lead / agent ids, so no explicit dispatch is needed.
 */
export async function createBrowserTestRoom({
  identity,
  displayName,
  metadata,
  roomName: requestedRoomName,
}: {
  identity: string;
  displayName: string;
  metadata: Record<string, unknown>;
  roomName?: string;
}): Promise<TestRoom> {
  const { url, apiKey, secret, host } = livekitEnv();
  const service = new RoomServiceClient(host, apiKey, secret);

  const roomName = requestedRoomName || `vaani-test-${Date.now().toString(36)}`;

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
