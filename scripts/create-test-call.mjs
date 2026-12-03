import crypto from "node:crypto";
import fs from "node:fs";

function readEnv(path) {
  const text = fs.readFileSync(path, "utf8");
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) out[match[1]] = match[2].trim();
  }
  return out;
}

const env = { ...readEnv(new URL("../.env", import.meta.url)), ...process.env };
const url = env.LIVEKIT_URL;
const apiKey = env.LIVEKIT_API_KEY;
const apiSecret = env.LIVEKIT_API_SECRET;
const leadId = env.PLATFORM_TEST_LEAD_ID || "37e74eed-d78a-4ffc-9bd3-b19dc4371a7a";

if (!url || !apiKey || !apiSecret) {
  console.error("LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET missing in ../.env");
  process.exit(1);
}

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const sign = (payload) => {
  const header = b64({ alg: "HS256", typ: "JWT" });
  const body = b64(payload);
  const data = `${header}.${body}`;
  const signature = crypto.createHmac("sha256", apiSecret).update(data).digest("base64url");
  return `${data}.${signature}`;
};

const now = Math.floor(Date.now() / 1000);
const room = `vaani-test-${now}`;

const adminToken = sign({
  iss: apiKey,
  sub: "vaani-console",
  nbf: now - 10,
  exp: now + 600,
  video: { roomCreate: true, roomList: true, roomAdmin: true, room },
});

const httpsUrl = url.replace(/^wss:\/\//, "https://").replace(/^ws:\/\//, "http://");

const createResponse = await fetch(`${httpsUrl}/twirp/livekit.RoomService/CreateRoom`, {
  method: "POST",
  headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    name: room,
    empty_timeout: 900,
    metadata: JSON.stringify({ lead_id: leadId }),
  }),
});

if (!createResponse.ok) {
  console.error("CreateRoom failed:", createResponse.status, await createResponse.text());
  process.exit(1);
}

const participantToken = sign({
  iss: apiKey,
  sub: "ravi",
  name: "Ravi",
  nbf: now - 10,
  exp: now + 3600,
  metadata: JSON.stringify({ lead_id: leadId }),
  video: { room, roomJoin: true, canPublish: true, canSubscribe: true },
});

const meetUrl = `https://meet.livekit.io/custom?liveKitUrl=${encodeURIComponent(url)}&token=${encodeURIComponent(participantToken)}`;

console.log(`room: ${room}`);
console.log(`lead: ${leadId}`);
console.log("");
console.log("Open this in Chrome (allow microphone):");
console.log(meetUrl);
console.log("");
console.log("Or open https://agents-playground.livekit.io/ and paste:");
console.log(`  URL:   ${url}`);
console.log(`  Token: ${participantToken.slice(0, 40)}…  (full token in test-call.txt)`);

fs.writeFileSync(new URL("../test-call.txt", import.meta.url), `room=${room}\nurl=${url}\ntoken=${participantToken}\nmeet=${meetUrl}\n`, "utf8");
