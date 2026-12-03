import puppeteer from "puppeteer-core";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = "http://localhost:3000";
const groq = process.env.GROQ_TEST_KEY ?? "";
if (!groq) {
  console.error("GROQ_TEST_KEY missing");
  process.exit(1);
}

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

page.on("console", (message) => {
  if (message.type() === "error") console.log("console:", message.text().slice(0, 200));
});
page.on("pageerror", (error) => console.log("pageerror:", String(error).slice(0, 200)));

await page.goto(`${BASE}/settings/providers`, { waitUntil: "networkidle2" });
await page.waitForSelector("#key-groq", { visible: true });
await page.type("#key-groq", groq);

await page.evaluate(() => {
  const button = [...document.querySelectorAll("button")].find(
    (node) => (node.textContent ?? "").trim() === "Save keys",
  );
  button?.click();
});
console.log("clicked save");

await new Promise((resolve) => setTimeout(resolve, 4000));
const text = await page.evaluate(() => document.body.innerText);
console.log("has saved badge:", text.includes("saved ••••"));
console.log("toast text:", (text.match(/keys saved|saved\.|Only owners|error|Error/g) ?? []).join(" | "));
const badges = await page.evaluate(() =>
  [...document.querySelectorAll("span")]
    .map((node) => (node.textContent ?? "").trim())
    .filter((text) => text.startsWith("saved ••••")),
);
console.log("saved badges:", JSON.stringify(badges));
await page.screenshot({ path: process.env.TEMP + "\\provider-keys.png" });
await browser.close();
