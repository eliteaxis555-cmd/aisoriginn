import puppeteer from "puppeteer-core";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = "http://localhost:3000";
const CAMPAIGN_ID = process.env.CAMPAIGN_ID;
if (!CAMPAIGN_ID) throw new Error("CAMPAIGN_ID missing");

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
const text = await page.evaluate(() => document.body.innerText);
console.log("has Dograh:", text.includes("Dograh"));
console.log("has dry-run banner:", text.includes("Dry-run dialing"));
console.log("has start button:", text.includes("Start campaign"));
await browser.close();

if (text.includes("Dograh")) throw new Error("Dograh still visible on the campaign page");
if (!text.includes("Dry-run dialing")) throw new Error("dry-run banner missing");
console.log("PAGE CHECK OK");
