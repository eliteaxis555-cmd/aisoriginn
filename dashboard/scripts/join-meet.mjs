import fs from "node:fs";
import puppeteer from "puppeteer-core";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const file = new URL("../../test-call.txt", import.meta.url);
const text = fs.readFileSync(file, "utf8");
const meet = text.match(/^meet=(.+)$/m)?.[1];
if (!meet) {
  console.error("No meet URL. Run scripts/create-test-call.mjs first.");
  process.exit(1);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-gpu",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});

const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 800 });
page.on("console", (message) => {
  if (message.type() === "error") console.log("console:", message.text().slice(0, 160));
});

await page.goto(meet, { waitUntil: "networkidle2", timeout: 120000 });
console.log("joined room, waiting 35s for the agent...");
await new Promise((resolve) => setTimeout(resolve, 35000));

const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 400));
console.log("page text:", bodyText.replace(/\s+/g, " ").slice(0, 300));

await page.screenshot({ path: process.env.TEMP + "\\meet.png" });
await browser.close();
console.log("left room");
