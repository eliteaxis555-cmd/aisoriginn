import puppeteer from "puppeteer-core";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.SMOKE_EMAIL ?? "ravi@srivaastu.in";
const PASSWORD = process.env.SMOKE_PASSWORD ?? "Vaani@2026";

const clickText = async (page, text, tag = "button", root = null) => {
  const ok = await page.evaluate(
    ({ text, tag, root }) => {
      const scope = root ? document.querySelector(root) : document;
      if (!scope) return false;
      const nodes = [...scope.querySelectorAll(tag)];
      const node = nodes.find((element) => element.textContent?.trim() === text);
      if (node) {
        node.click();
        return true;
      }
      return false;
    },
    { text, tag, root },
  );
  if (!ok) throw new Error(`No ${tag} with text "${text}"${root ? ` inside ${root}` : ""}`);
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });

page.on("console", (message) => {
  if (message.type() === "error") console.log("console:", message.text().slice(0, 180));
});
page.on("pageerror", (error) => console.log("pageerror:", String(error).slice(0, 180)));

await page.goto(`${BASE}/login`, { waitUntil: "networkidle2", timeout: 120000 });
await page.type("#email", EMAIL);
await page.type("#password", PASSWORD);
await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2" }), page.click("button[type=submit]")]);
console.log("login:", page.url());

// ---------- phone number ----------
await page.goto(`${BASE}/settings/numbers`, { waitUntil: "networkidle2" });
await clickText(page, "Add number");
await page.waitForSelector("#number-e164", { visible: true });
await page.type("#number-e164", "+919000012345");
await page.type("#number-label", "UI test line");
await new Promise((resolve) => setTimeout(resolve, 300));
await clickText(page, "Add number", "button", '[role="dialog"]');
await page.waitForFunction(() => document.body.innerText.includes("+91 90000 12345"), { timeout: 20000 });
console.log("phone number: added");

// ---------- campaign ----------
await page.goto(`${BASE}/campaigns/new`, { waitUntil: "networkidle2" });
await page.type("#name", `UI Test Campaign ${Date.now().toString().slice(-5)}`);
await page.click("#number");
await new Promise((resolve) => setTimeout(resolve, 400));
await page.keyboard.press("ArrowDown");
await page.keyboard.press("Enter");
await new Promise((resolve) => setTimeout(resolve, 300));
await clickText(page, "Continue");
await new Promise((resolve) => setTimeout(resolve, 500));
await clickText(page, "Continue");
await new Promise((resolve) => setTimeout(resolve, 500));
await clickText(page, "Continue");
await new Promise((resolve) => setTimeout(resolve, 500));
await clickText(page, "Save draft");
await page.waitForFunction(() => /\/campaigns\/[0-9a-f-]{20,}/.test(location.pathname), { timeout: 30000 });
console.log("campaign:", page.url());

// ---------- browser test call ----------
await page.goto(`${BASE}/agents/da39a0c2-1ad3-469a-915c-74d4c026ef01`, { waitUntil: "networkidle2" });
await clickText(page, "Test", "button");
await new Promise((resolve) => setTimeout(resolve, 400));
await clickText(page, "Start test call");
console.log("test call: starting…");
await page.waitForFunction(
  () => /Live|Waiting for agent/.test(document.body.innerText),
  { timeout: 45000 },
);
await new Promise((resolve) => setTimeout(resolve, 8000));
const statusText = await page.evaluate(() => {
  const badge = [...document.querySelectorAll("span")].find((node) =>
    /Live|Waiting for agent|Connecting/.test(node.textContent ?? ""),
  );
  return badge?.textContent?.trim();
});
console.log("test call status:", statusText);
await page.screenshot({ path: process.env.TEMP + "\\test-call-ui.png" });
await clickText(page, "End call", "button", '[role="dialog"]');
await new Promise((resolve) => setTimeout(resolve, 2500));
console.log("test call: ended");

await browser.close();
