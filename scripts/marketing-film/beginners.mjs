import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { camera } from "./camera.mjs";

// Only film the public page and the built-in sample. Never follow an installer link.
export async function recordBeginners(url, out) {
  const browser = await chromium.launch({ executablePath: process.env.WILDBLOOM_BROWSER_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" });
  const errors = [];
  const origin = new URL(url).origin;
  async function open(chapter) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 675 }, deviceScaleFactor: 1.6,
      acceptDownloads: false, reducedMotion: "reduce", serviceWorkers: "block", locale: "en-GB" });
    page.setDefaultTimeout(10000);
    page.on("pageerror", e => errors.push(e.name));
    page.on("download", () => errors.push("Unexpected download"));
    page.on("websocket", () => errors.push("Unexpected socket"));
    await page.route("**/*", route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      errors.push("External request");
      return route.abort();
    });
    await page.goto(url);
    await page.locator("#recover-sample").waitFor();
    assert.ok(!await page.locator("#overview").innerText().then(text => /http:\/\//u.test(text)));
    return { page, cam: await camera(page, out, chapter) };
  }
  try {
    {
      const { page, cam } = await open("Practice");
      const node = n => `.demo-nodes button:nth-child(${n})`;
      await cam.shot("welcome", "Try a picture", ".landing-hero", 70);
      await cam.shot("sample", "No installation needed", null, 0, async () => {
        await cam.until(1.3);
        await cam.click('.hero-actions a[href="#storage"]');
        await cam.focus(".recovery-demo", 70);
      });
      await cam.shot("twoPlaces", "Switch off one more place", ".recovery-demo", 70, async () => {
        await cam.until(3.55);
        await cam.click(node(1));
        assert.ok(await page.locator("#recover-sample").isDisabled());
      });
      await cam.shot("missing", "Bring another place back", ".recovery-demo", 70, async () => {
        await cam.until(2.65);
        await cam.click(node(4));
        assert.ok(await page.locator("#recover-sample").isEnabled());
      });
      await cam.shot("recoverSample", "Recover the picture", ".recovery-demo", 70, async () => {
        await cam.until(1.65);
        await cam.click("#recover-sample");
        await page.locator("#sample-picture").waitFor();
        await page.locator("#sample-picture").evaluate(img => img.decode());
        assert.match(await page.locator("#demo-result").textContent(), /Parts 3 and 4 rebuilt the picture/);
      });
      await cam.shot("landscape", "The picture matches", ".recovery-demo", 65, async () => {
        await cam.until(3);
        await cam.highlight("#demo-result span", "Parts 3 and 4 rebuilt the picture.");
      });
      await page.close();
    }
    {
      const { page, cam } = await open("Setup");
      await cam.shot("help", "Find setup help", ".landing-hero", 70, async () => {
        await cam.until(3.75);
        await cam.click('.hero-actions a[href="#ai"]');
        await cam.focus("#ai", 60);
      });
      await cam.shot("starting", "Plan two separate places", "#ai", 60);
      await cam.shot("ownComputer", "Use your computer", "#ai", 60, async () => {
        await cam.until(2.6);
        await cam.point("#guide-task", false, .96);
        await page.selectOption("#guide-task", "node");
        await cam.focus("#ai", 60);
      });
      await cam.shot("installers", "Choose the right installer", "#ai", 60, async () => {
        await cam.until(.7);
        await cam.click("#guide-next");
        await cam.focus(".start-grid", 82);
        assert.equal(await page.locator(".download-link").count(), 5);
        await cam.until(2.5);
        await cam.point(".download-link:first-of-type", false, .14);
      });
      await cam.shot("assistant", "Optional help", ".start-grid", 82, async () => {
        await cam.until(1.4);
        await page.goBack();
        await page.waitForURL("**/#ai");
        await cam.focus("#ai", 60);
        await cam.until(3.25);
        await cam.click("#select-prompt");
        assert.equal(await page.evaluate(() => getSelection()?.toString()), await page.locator("#guide-prompt").textContent());
      });
      await cam.shot("selected", "Copy only the highlighted text", "#ai", 60);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
