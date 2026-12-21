// Run only via the pool harness. No personal files, browser profile or live services.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { camera } from "./camera.mjs";

async function download(page, click, selector) {
  const [file] = await Promise.all([page.waitForEvent("download"), click(selector)]);
  return readFileSync(await file.path());
}

// Render our own homepage artwork into a disposable PNG, then open the actual recovered bytes.
async function picture(page, bytes) {
  const png = bytes ?? await (async () => {
    const art = await page.context().newPage();
    const svg = readFileSync("src/assets/valley.svg").toString("base64");
    await art.setContent(`<!doctype html><style>body{margin:0;background:#faf8ef;display:grid;place-items:center;height:100vh}
      img{height:96vh}</style><img src="data:image/svg+xml;base64,${svg}">`);
    await art.locator("img").evaluate(img => img.decode());
    const data = await art.screenshot();
    await art.close();
    return data;
  })();
  await page.evaluate(async src => {
    const image = document.createElement("img");
    image.src = src;
    await image.decode();
    Object.assign(image.style, { position: "fixed", inset: "55px 0 0", width: "100%", height: "calc(100% - 55px)",
      objectFit: "contain", background: "#faf8ef", zIndex: 2147483646 });
    document.body.append(image);
    window.film.image = image;
  }, "data:image/png;base64," + png.toString("base64"));
  return png;
}

export async function recordJourney({ url, out, signer, nodes, stop }) {
  const browser = await chromium.launch({ executablePath: process.env.WILDBLOOM_BROWSER_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  const allowed = new Set(nodes.map(n => n.origin));
  const origin = new URL(url).origin;
  const errors = [];
  async function session(keep) {
    const context = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2,
      acceptDownloads: true, reducedMotion: "reduce", serviceWorkers: "block", locale: "en-GB" });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const contacted = new Set();
    await context.route("**/*", async route => {
      const request = route.request(), dest = new URL(request.url()).origin;
      if (dest !== origin) {
        if (!allowed.has(dest) || (!keep && request.method() !== "GET")) {
          errors.push("Unexpected request");
          return route.abort();
        }
        contacted.add(dest);
      }
      return route.continue();
    });
    await context.routeWebSocket("**/*", socket => { errors.push("Unexpected socket"); socket.close(); });
    page.on("pageerror", () => errors.push("Page error"));
    if (keep) {
      await page.exposeFunction("filmIdentity", signer.getPublicKey);
      await page.exposeFunction("filmSign", signer.signEvent);
      await page.addInitScript(() => {
        window.nostr = { getPublicKey: window.filmIdentity, signEvent: window.filmSign };
      });
    }
    await page.goto(url);
    await page.locator("#what").waitFor();
    const cameraTools = await camera(page, out, keep ? "Keep" : "Recover");
    return { page, context, contacted, ...cameraTools };
  }

  try {
    const p = await session(true);
    const source = await picture(p.page);
    await p.shot("picture", "A practice run with Valley.png");
    await p.page.evaluate(() => window.film.image.remove());
    await p.shot("choose", "Store a private file", "#what", 218, async () => {
      await p.until(2.35);
      await p.click('#what a[href="#client-keep"]');
      await p.page.waitForURL("**/#client-keep");
      await p.focus("#connection-heading", 100);
    });
    await p.shot("places", "Four local test nodes", "#pool-nodes", 220, async () => {
      const sites = [];
      for (const [i, node] of nodes.entries()) {
        await p.hold(.54);
        sites.push(node.origin + " site-" + (i + 1));
        await p.page.fill("#pool-nodes", sites.join("\n"));
      }
      await p.hold(1.4);
      await p.focus("#pool-nodes", 115, .75);
    });
    await p.shot("layout", "Any two of four", "#pool-required", 215, async () => {
      await p.hold(.9);
      await p.point("#pool-total", false, .12);
      await p.until(2.7);
      await p.point("#pool-required", false, .12);
    });
    await p.shot("signer", "Connect a test signer", ".signer-picker", 99, async () => {
      await p.hold(1.4);
      await p.click("#connect-signer");
      await p.page.waitForFunction(() => document.querySelector("#signer-status").textContent.length === 64);
    });
    await p.shot("inspect", "Encrypt in the browser", "#publish-file", 291, async () => {
      await p.hold(.6);
      await p.point("#publish-file", false, .07);
      await p.page.setInputFiles("#publish-file", { name: "Valley.png", mimeType: "image/png", buffer: source });
      await p.until(2.9);
      await p.click("#inspect-file");
      await p.page.locator("#recovery-links a").waitFor();
      await p.until(4.6);
      await p.focus("#recovery-key-panel", 110, .85);
    });
    let key;
    await p.shot("saveKey", "Save the key separately", "#recovery-key-panel", 98, async () => {
      await p.hold(1);
      const document = await download(p.page, p.click, "#recovery-links a");
      key = document.toString().split("\n")[1];
      assert.ok(key && key === await p.page.inputValue("#recovery-key-output"), "Key download mismatch");
      await p.until(4);
      await p.click("#key-saved-consent");
    });
    await p.shot("sign", "Sign the private receipt", "#receipt-step", 176, async () => {
      await p.until(2.7);
      await p.click("#sign-receipt");
      await p.page.locator("#receipt-links a").waitFor();
    });
    let receipt;
    await p.shot("receipt", "Keep two copies of the receipt", "#receipt-step", 92, async () => {
      await p.until(2.7);
      receipt = await download(p.page, p.click, "#receipt-links a");
      assert.ok(!receipt.includes(key));
      await p.until(5.1);
      await p.click("#receipt-saved");
    });
    assert.equal(p.contacted.size, 0, "No node contact before upload");
    await p.shot("upload", "Approve the upload", "#upload-consent", 229, async () => {
      await p.until(2.25);
      await p.click("#upload-consent");
      await p.until(3.65);
      await p.click("#upload-file");
      await p.page.locator("#publish-status").filter({ hasText: "Requested layout verified" }).waitFor();
    });
    assert.equal(p.contacted.size, 4);
    assert.match(await p.page.textContent("#publish-status"), /Verified copies per part: 1, 1, 1, 1/);
    await p.shot("verified", "Four verified parts", "#publish-status", 275, async () => {
      await p.hold(.48);
      await p.highlight("#publish-status", "1, 1, 1, 1");
    });
    await p.context.close();
    await Promise.all([stop(nodes[1].child), stop(nodes[3].child)]);
    console.log("Four parts verified. First browser context closed. Two node processes stopped.");

    const r = await session(false);
    assert.equal(await r.page.evaluate(() => typeof window.nostr), "undefined");
    await r.shot("return", "A fresh browser", "#what", 218, async () => {
      await r.until(3.65);
      await r.click('#what a[href="#client-retrieve"]');
      await r.page.waitForURL("**/#client-retrieve");
      await r.focus("#retrieve-heading", 92);
    });
    await r.shot("load", "Choose the private receipt", "#saved-recovery", 72, async () => {
      await r.until(1.45);
      await r.point("#saved-event-file", false, .07);
      await r.page.setInputFiles("#saved-event-file", { name: "Receipt.json", mimeType: "application/json", buffer: receipt });
      await r.page.waitForFunction(() => document.querySelector("#saved-event-json").value.length > 0);
    });
    await r.shot("verify", "Verify locally", "#verify-saved-event", 310, async () => {
      await r.until(1.35);
      await r.click("#verify-saved-event");
      await r.page.locator("#check-result").filter({ hasText: "Unchecked" }).waitFor();
      await r.until(3.4);
      await r.focus("#retrieve-status", 210);
    });
    await r.shot("review", "Review the author and destinations", "#resolved-facts", 115, async () => {
      await r.until(2.55);
      await r.focus("#resolved-facts dd:last-child", 167, .83);
    });
    assert.equal(r.contacted.size, 0, "Receipt verification must be local");
    await r.shot("check", "Check storage", "#pool-check", 88, async () => {
      await r.until(1.25);
      await r.click("#check-pool");
      await r.page.locator("#check-result").filter({ hasText: "2 of 4 parts verified" }).waitFor();
      await r.focus("#check-result", 177, .65);
    });
    assert.equal(r.contacted.size, 4);
    await r.shot("survivors", "Two local nodes offline", "#check-result", 185, async () => {
      await r.hold(.85);
      await r.highlight("#check-result", "2 of 4 parts verified");
    });
    await r.shot("enough", "Two parts are enough", "#check-result", 116, async () => {
      await r.until(2.8);
      await r.focus("#recover-now", 365, .85);
    });
    await r.shot("unlock", "Use the separate key", "#recovery-key-field", 163, async () => {
      await r.until(1.15);
      await r.point("#recovery-key-input", false, .12);
      assert.equal(await r.page.getAttribute("#recovery-key-input", "type"), "password");
      await r.page.fill("#recovery-key-input", key);
    });
    await r.shot("rebuild", "Recover the picture", "#recover-now", 325, async () => {
      await r.hold(.88);
      await r.click("#recover-now");
      await r.page.locator("#retrieve-links a").waitFor();
      await r.until(2.65);
      await r.focus("#retrieve-status", 196);
    });
    let saved;
    await r.shot("download", "Save the verified file", "#retrieve-links", 315, async () => {
      await r.until(1.25);
      saved = await download(r.page, r.click, "#retrieve-links a");
      assert.ok(saved.equals(source), "The two files differ");
      await r.until(3.9);
      await picture(r.page, saved);
    });
    await r.shot("restored", "Valley.png matches the original");
    await r.context.close();
    assert.deepEqual(errors, []);
    console.log("PASS. Fresh context, no signer, two verified parts, actual download identical byte for byte.");
  } finally { await browser.close(); }
}
