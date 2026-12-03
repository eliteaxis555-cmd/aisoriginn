import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const CAMPAIGN_ID = process.env.CAMPAIGN_ID;
const CAMPAIGN_NAME = process.env.CAMPAIGN_NAME ?? "";
const ACTION = (process.env.ACTION ?? "start").toLowerCase();
if (!CAMPAIGN_ID) throw new Error("CAMPAIGN_ID missing");

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } },
);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });

await page.goto(`${BASE}/login`, { waitUntil: "networkidle2", timeout: 120000 });
await page.type("#email", "ravi@srivaastu.in");
await page.type("#password", "Vaani@2026");
await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2" }), page.click("button[type=submit]")]);

await page.goto(`${BASE}/campaigns/${CAMPAIGN_ID}`, { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForFunction(
  () => document.body.innerText.includes("Start campaign") || document.body.innerText.includes("Stop"),
  { timeout: 30000 },
);
// Give React time to hydrate the client component before clicking.
await new Promise((resolve) => setTimeout(resolve, 3000));

const buttonInfo = await page.evaluate(() => {
  const button = [...document.querySelectorAll("button")].find((node) =>
    (node.textContent ?? "").includes("Start campaign"),
  );
  return button ? { text: button.textContent?.trim(), disabled: button.disabled } : null;
});
console.log("start button:", buttonInfo);

if (ACTION === "start") {
  const clicked = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) =>
      (node.textContent ?? "").includes("Start campaign"),
    );
    if (!button) return false;
    button.click();
    return true;
  });
  if (!clicked) throw new Error("Start campaign button not found");
  await new Promise((resolve) => setTimeout(resolve, 6000));
} else if (ACTION === "stop") {
  const opened = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) =>
      (node.textContent ?? "").trim() === "Stop",
    );
    if (!button) return false;
    button.click();
    return true;
  });
  if (!opened) throw new Error("Stop button not found");
  await page.waitForSelector("#confirm-stop", { visible: true, timeout: 10000 });
  await page.type("#confirm-stop", CAMPAIGN_NAME);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const confirmed = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((node) =>
      (node.textContent ?? "").trim() === "Stop campaign",
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  });
  if (!confirmed) throw new Error("Stop campaign confirm button not found or disabled");
  await new Promise((resolve) => setTimeout(resolve, 6000));
} else {
  throw new Error(`unknown ACTION ${ACTION}`);
}

const bodyText = await page.evaluate(() => document.body.innerText);
const { data: campaign } = await admin
  .from("campaigns")
  .select("status,started_at,dialed")
  .eq("id", CAMPAIGN_ID)
  .single();
const { data: events } = await admin
  .from("campaign_events")
  .select("type,detail")
  .eq("campaign_id", CAMPAIGN_ID)
  .order("created_at", { ascending: false })
  .limit(3);

console.log("toast/status text:", bodyText.match(/Campaign started[^\n]*/)?.[0] ?? "(none)");
console.log("campaign:", campaign);
console.log("events:", events);

await browser.close();

if (campaign?.status !== (ACTION === "start" ? "running" : "stopped")) {
  throw new Error(`campaign status is ${campaign?.status}, expected ${ACTION === "start" ? "running" : "stopped"}`);
}
console.log(`UI ${ACTION.toUpperCase()} OK`);
