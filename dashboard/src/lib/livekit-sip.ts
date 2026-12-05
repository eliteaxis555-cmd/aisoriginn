import "server-only";

import {
  RoomConfiguration,
  SIPDispatchRuleInfo,
  SipClient,
} from "livekit-server-sdk";

/**
 * Inbound routing helpers.
 *
 * LiveKit needs three objects before a phone number can be answered by an agent:
 *
 *   1. an inbound trunk   (which phone numbers may call in)
 *   2. a dispatch rule    (which room each call is placed in)
 *   3. room metadata      ({"agent_id": ...} so the worker loads the right agent)
 *
 * The agent worker auto-dispatches into every new room and reads `agent_id`
 * from the room metadata, so nothing in the agent pipeline needs to change.
 */

function sipEnv() {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !secret) {
    throw new Error("LiveKit is not configured. Add LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET.");
  }
  const host = url.replace(/^wss:\/\//, "https://").replace(/^ws:\/\//, "http://");
  // SIP subdomain is the LiveKit project subdomain, e.g.
  // wss://live-abc.livekit.cloud -> live-abc.sip.livekit.cloud
  const subdomain = new URL(host).hostname.split(".")[0];
  return {
    host,
    apiKey,
    secret,
    sipUri: `sip:${subdomain}.sip.livekit.cloud`,
    sipEndpoint: `${subdomain}.sip.livekit.cloud`,
  };
}

export function livekitSipConfigured() {
  return Boolean(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
}

/** The host your SIP provider should point its trunk at. */
export function livekitSipEndpoint(): string | null {
  try {
    return sipEnv().sipEndpoint;
  } catch {
    return null;
  }
}

export function livekitSipUri(): string | null {
  try {
    return sipEnv().sipUri;
  } catch {
    return null;
  }
}

function roomConfig(agentId: string) {
  return new RoomConfiguration({
    metadata: JSON.stringify({ agent_id: agentId, is_test: false }),
    emptyTimeout: 300,
    departureTimeout: 20,
    maxParticipants: 4,
  });
}

export interface InboundRouting {
  trunkId: string;
  ruleId: string;
}

/**
 * Create or update the trunk + dispatch rule for an inbound number.
 * Reuses `trunkId` / `ruleId` when they already exist so a live number is
 * never left without routing.
 */
export async function ensureInboundRouting({
  e164,
  agentId,
  trunkId,
  ruleId,
}: {
  e164: string;
  agentId: string;
  trunkId?: string | null;
  ruleId?: string | null;
}): Promise<InboundRouting> {
  const { host, apiKey, secret } = sipEnv();
  const sip = new SipClient(host, apiKey, secret);

  let trunk = trunkId || null;
  if (!trunk) {
    const created = await sip.createSipInboundTrunk(`Vaani ${e164}`, [e164], {
      krispEnabled: true,
    });
    trunk = created.sipTrunkId;
  }

  let rule = ruleId || null;
  if (rule) {
    const existing = await sip.listSipDispatchRule({ dispatchRuleIds: [rule] });
    if (existing[0]) {
      const current = existing[0];
      const info = new SIPDispatchRuleInfo({
        sipDispatchRuleId: current.sipDispatchRuleId,
        name: current.name,
        trunkIds: current.trunkIds,
        hidePhoneNumber: current.hidePhoneNumber,
        rule: current.rule,
        inboundNumbers: current.inboundNumbers,
        numbers: current.numbers,
        attributes: current.attributes,
        metadata: current.metadata,
        roomPreset: current.roomPreset,
        krispEnabled: current.krispEnabled,
        media: current.media,
        roomConfig: roomConfig(agentId),
      });
      await sip.updateSipDispatchRule(rule, info);
    } else {
      rule = null;
    }
  }

  if (!rule) {
    const created = await sip.createSipDispatchRule(
      { type: "individual", roomPrefix: "inbound-" },
      {
        name: `Vaani ${e164}`,
        trunkIds: [trunk],
        roomConfig: roomConfig(agentId),
      },
    );
    rule = created.sipDispatchRuleId;
  }

  return { trunkId: trunk, ruleId: rule };
}

/** Remove the dispatch rule (and trunk) when a number is disconnected. */
export async function removeInboundRouting({
  trunkId,
  ruleId,
}: {
  trunkId?: string | null;
  ruleId?: string | null;
}): Promise<void> {
  if (!trunkId && !ruleId) return;
  const { host, apiKey, secret } = sipEnv();
  const sip = new SipClient(host, apiKey, secret);
  if (ruleId) {
    await sip.deleteSipDispatchRule(ruleId).catch(() => undefined);
  }
  if (trunkId) {
    await sip.deleteSipTrunk(trunkId).catch(() => undefined);
  }
}
