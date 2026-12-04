import puppeteer from "puppeteer-core";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = "http://localhost:3000";
const AGENT = process.env.TEST_AGENT_ID ?? "da39a0c2-1ad3-469a-915c-74d4c026ef01";

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: process.env.HEADFUL === "1" ? false : true,
  args: [
    "--no-sandbox",
    "--disable-gpu",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
page.on("console", (message) => console.log("console:", message.type(), message.text().slice(0, 240)));
page.on("pageerror", (error) => console.log("pageerror:", String(error).slice(0, 200)));

await page.goto(`${BASE}/login`, { waitUntil: "networkidle2", timeout: 120000 });
await page.waitForSelector("#email", { visible: true });
await new Promise((resolve) => setTimeout(resolve, 800));
await page.type("#email", "ravi@srivaastu.in", { delay: 10 });
await page.type("#password", "Vaani@2026", { delay: 10 });
await Promise.all([
  page.waitForNavigation({ waitUntil: "networkidle2", timeout: 120000 }),
  page.click("button[type=submit]"),
]);

await page.goto(`${BASE}/agents/${AGENT}`, { waitUntil: "networkidle2", timeout: 120000 });
const tabs = await page.$$eval('[role="tab"]', (nodes) => nodes.map((node) => node.textContent?.trim()));
console.log("tabs:", JSON.stringify(tabs));

const clicked = await (async () => {
  const handles = await page.$$('[role="tab"]');
  for (const handle of handles) {
    const text = await handle.evaluate((node) => (node.textContent ?? "").trim().toLowerCase());
    if (text === "test") {
      await handle.click();
      return true;
    }
  }
  return false;
})();
if (!clicked) throw new Error("Test tab not found");
await new Promise((resolve) => setTimeout(resolve, 800));

const buttons = await page.$$eval("button", (nodes) =>
  nodes.map((node) => (node.textContent ?? "").trim()).filter(Boolean),
);
console.log("buttons:", JSON.stringify(buttons.slice(0, 30)));

await page.evaluate(() => {
  const button = [...document.querySelectorAll("button")].find(
    (node) => (node.textContent ?? "").trim() === "Start test call",
  );
  if (button) button.setAttribute("data-testid", "start-test");
});
const startHandle = await page.$('[data-testid="start-test"]');
if (!startHandle) throw new Error("Start test call button not found");
await startHandle.click();
console.log("test call: starting…");

await page.waitForFunction(
  () => {
    const dialog = document.querySelector('[role="dialog"]');
    const text = dialog?.textContent ?? "";
    return text.includes("You are in the room") || text.includes("Speak in Telugu");
  },
  { timeout: 60000 },
);
await new Promise((resolve) => setTimeout(resolve, 20000));

const state = await page.evaluate(() => {
  const dialog = document.querySelector('[role="dialog"]');
  const text = dialog?.textContent ?? "";
  return {
    live: text.includes("Live"),
    waiting: text.includes("Waiting for agent"),
    timer: (text.match(/\b\d{2}:\d{2}\b/) ?? [])[0] ?? null,
  };
});
console.log("state:", JSON.stringify(state));
await page.screenshot({ path: process.env.TEMP + "\\test-call-ui.png" });

const ended = await page.evaluate(() => {
  const dialog = document.querySelector('[role="dialog"]');
  const button = dialog
    ? [...dialog.querySelectorAll("button")].find((node) => (node.textContent ?? "").trim() === "End call")
    : null;
  if (button) button.setAttribute("data-testid", "end-call");
});
const endHandle = await page.$('[data-testid="end-call"]');
if (endHandle) await endHandle.click();
console.log("ended:", Boolean(endHandle));
await new Promise((resolve) => setTimeout(resolve, 3000));
await browser.close();
