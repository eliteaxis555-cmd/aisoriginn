import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.SMOKE_EMAIL ?? "ravi@srivaastu.in";
const PASSWORD = process.env.SMOKE_PASSWORD ?? "Vaani@2026";
const AGENT_NAME = `__UI test agent ${Date.now()}`;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } },
);

const clickByText = async (page, text, selector = "button") => {
  const handles = await page.$$(selector);
  for (const handle of handles) {
    const label = await handle.evaluate((node) => (node.textContent ?? "").trim());
    if (label.includes(text)) {
      await handle.click();
      await new Promise((resolve) => setTimeout(resolve, 500));
      return;
    }
  }
  throw new Error(`Could not find ${selector} containing "${text}"`);
};

const bodyText = (page) => page.evaluate(() => document.body.innerText);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });

page.on("pageerror", (error) => console.log("pageerror:", String(error).slice(0, 220)));
page.on("console", (message) => {
  if (message.type() === "error") console.log("console:", message.text().slice(0, 220));
});

const previewStatuses = [];
page.on("response", (response) => {
  if (response.url().includes("/api/voice/preview")) previewStatuses.push(response.status());
});

let agentId = null;

try {
  // 1. Login
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle2", timeout: 120000 });
  await page.waitForSelector("#email", { visible: true });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await page.type("#email", EMAIL, { delay: 15 });
  await page.type("#password", PASSWORD, { delay: 15 });
  await Promise.all([
    page.waitForNavigation({ waitUntil: "networkidle2", timeout: 120000 }),
    page.click("button[type=submit]"),
  ]);
  await new Promise((resolve) => setTimeout(resolve, 1200));
  if (page.url().includes("/login")) {
    console.log("login: FAILED", (await bodyText(page)).slice(0, 200));
    throw new Error("login failed");
  }
  console.log("login: ok");

  // 2. Save provider keys
  await page.goto(`${BASE}/settings/providers`, { waitUntil: "networkidle2", timeout: 120000 });
  await page.waitForSelector("#key-soniox", { visible: true });
  const keys = {
    soniox: process.env.SONIOX_API_KEY ?? "",
    cartesia: process.env.CARTESIA_API_KEY ?? "",
  };
  if (keys.soniox) await page.type("#key-soniox", keys.soniox);
  if (keys.cartesia) await page.type("#key-cartesia", keys.cartesia);
  await clickByText(page, "Save keys");
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const providerText = await bodyText(page);
  console.log(
    "provider keys:",
    ["soniox", "cartesia"].map((key) => {
      const badge = providerText.match(new RegExp(`saved ••••[A-Za-z0-9]{4}`, "g")) ?? [];
      return `${key}=${badge.length ? "saved" : "not-confirmed"}`;
    }).join(" "),
  );

  // 3. Create an agent
  await page.goto(`${BASE}/agents/new`, { waitUntil: "networkidle2", timeout: 120000 });
  await page.waitForSelector("#new-agent-name", { visible: true });
  await page.type("#new-agent-name", AGENT_NAME);
  await page.type("#new-agent-description", "Created by the automated UI test");
  await page.type("#new-agent-first", "నమస్కారం {{lead_name}} గారు, నేను ప్రియా మాట్లాడుతున్నాను.");
  await page.type(
    "#new-agent-disclosure",
    "This call is handled by an automated assistant and is recorded for quality purposes.",
  );
  const textareas = await page.$$("textarea");
  await textareas[2].type(
    "You are a Telugu real-estate qualification agent. Ask about {{city}} and {{budget}} in one short sentence. Never invent prices.",
  );
  await clickByText(page, "Create agent");
  await page.waitForFunction(() => !window.location.pathname.endsWith("/agents/new"), {
    timeout: 30000,
  });
  const agentIdFromUrl = new URL(page.url()).pathname.split("/").pop();
  agentId = agentIdFromUrl ?? null;
  console.log("create agent:", agentId ? `ok (${agentId.slice(0, 8)}…)` : "FAILED");

  // 4. Add a variable and save the draft
  await clickByText(page, "Add variable");
  const nameInputs = await page.$$('[aria-label="Variable name"]');
  const sampleInputs = await page.$$('[aria-label="Sample value"]');
  if (nameInputs.length) {
    await nameInputs[nameInputs.length - 1].click({ clickCount: 3 });
    await nameInputs[nameInputs.length - 1].type("project");
  }
  if (sampleInputs.length) {
    await sampleInputs[sampleInputs.length - 1].type("Sri Vaastu Heights");
  }
  await clickByText(page, "Save draft");
  await new Promise((resolve) => setTimeout(resolve, 4000));
  console.log("save draft:", (await bodyText(page)).includes("Draft saved") ? "ok" : "check toast");

  // 5. Voice preview uses the saved Cartesia key
  await clickByText(page, "Voice pipeline");
  await page.waitForSelector("#voice-id", { visible: true });
  await clickByText(page, "Preview voice");
  await new Promise((resolve) => setTimeout(resolve, 6000));
  console.log("voice preview:", previewStatuses.join(",") || "no response");

  // 6. Publish
  await clickByText(page, "Publish");
  await page.waitForFunction(
    () => document.body.innerText.includes("Pre-flight checks run first"),
    { timeout: 10000 },
  );
  const dialogPublish = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const button = [...(dialog?.querySelectorAll("button") ?? [])].find((node) =>
      (node.textContent ?? "").trim().includes("Publish"),
    );
    if (!button) return false;
    button.click();
    return true;
  });
  await new Promise((resolve) => setTimeout(resolve, 6000));
  const afterPublish = await bodyText(page);
  console.log("publish:", afterPublish.includes("Published v1") ? "ok" : "check toast");

  // 7. Verify the database
  const { data: agent } = await supabase
    .from("agents")
    .select("id, name, status, system_prompt, variables, llm, tts, active_version_id")
    .eq("id", agentId)
    .maybeSingle();
  const { data: version } = await supabase
    .from("agent_versions")
    .select("version, snapshot")
    .eq("agent_id", agentId)
    .maybeSingle();
  console.log("db agent:", JSON.stringify({
    status: agent?.status,
    variable: agent?.variables?.[0]?.name,
    variableSample: agent?.variables?.[0]?.sample,
    temperature: agent?.llm?.temperature,
    voice: agent?.tts?.voice?.slice(0, 8),
    version: version?.version ?? null,
    snapshotPrompt: Boolean(version?.snapshot?.system_prompt),
  }));

  if (agentId) {
    await supabase
      .from("agents")
      .update({ deleted_at: new Date().toISOString(), status: "archived" })
      .eq("id", agentId);
    console.log("cleanup: test agent archived");
  }
} finally {
  if (agentId) {
    await supabase
      .from("agents")
      .update({ deleted_at: new Date().toISOString(), status: "archived" })
      .eq("id", agentId);
  }
  await browser.close();
}
