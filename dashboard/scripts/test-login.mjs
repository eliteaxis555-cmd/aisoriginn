import puppeteer from "puppeteer-core";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";
const EMAIL = process.env.SMOKE_EMAIL ?? "ravi@srivaastu.in";
const PASSWORD = process.env.SMOKE_PASSWORD ?? "Vaani@2026";

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu"],
});

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });

page.on("console", (message) => {
  if (message.type() === "error") console.log("console error:", message.text().slice(0, 200));
});

await page.goto(`${BASE}/login`, { waitUntil: "networkidle2", timeout: 120000 });

const styled = await page.evaluate(() => {
  const body = getComputedStyle(document.body);
  const button = document.querySelector("button[type=submit]");
  return {
    background: body.backgroundColor,
    font: body.fontFamily,
    buttonBg: button ? getComputedStyle(button).backgroundColor : null,
    stylesheets: document.styleSheets.length,
  };
});
console.log("styling:", JSON.stringify(styled));

await page.type("#email", EMAIL, { delay: 15 });
await page.type("#password", PASSWORD, { delay: 15 });
await Promise.all([
  page.waitForNavigation({ waitUntil: "networkidle2", timeout: 120000 }),
  page.click("button[type=submit]"),
]);

await new Promise((resolve) => setTimeout(resolve, 1500));
console.log("url after login:", page.url());
const heading = await page.$eval("h1", (element) => element.textContent?.trim()).catch(() => null);
console.log("heading:", heading);
const stillOnLogin = page.url().includes("/login");
console.log(stillOnLogin ? "LOGIN FAILED (bounced back)" : "LOGIN OK");

await page.screenshot({ path: process.env.TEMP + "\\login-result.png" });
await browser.close();
