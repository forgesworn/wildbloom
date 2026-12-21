// Film the actual Playwright page. Keep the app's wall clock intact for short-lived approvals.
// Each moving frame comes from Chromium. Duplicate only the still pauses for the narrator.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const fps = 30;

export async function camera(page, out, chapter) {
  const fit = JSON.parse(readFileSync(join(out, "fit.json"), "utf8"));
  await page.evaluate((title) => {
    function layer(style) {
      const el = document.createElement("div");
      Object.assign(el.style, { position: "fixed", pointerEvents: "none", zIndex: 2147483647 }, style);
      document.body.append(el);
      return el;
    }
    const header = layer({ top: 0, left: 0, right: 0, height: "55px", padding: "0 36px",
      display: "flex", alignItems: "center", gap: "14px", background: "#123e32", color: "#faf8ef",
      borderBottom: "2px solid #eac177", font: "24px Georgia, serif" });
    const brand = document.querySelector(".wordmark svg").cloneNode(true);
    Object.assign(brand.style, { width: "29px", height: "29px", fill: "none", stroke: "#efc57b", strokeWidth: 1.6 });
    const label = document.createElement("span");
    Object.assign(label.style, { marginLeft: "auto", font: "600 19px system-ui", color: "#fff5de" });
    header.append(brand, "Wildbloom", label);
    const cursor = layer({ width: "32px", height: "32px", borderRadius: "50%", background: "#ffc46166",
      border: "2.5px solid #ffce78", boxShadow: "0 1px 5px #0009, inset 0 0 0 1px #42351650",
      transform: "translate(-50%, -50%)", display: "none" });
    window.film = { cursor, label, title };
    // The chooser only sees the fixed demo name "Receipt.json". Mask the actual record.
    for (const selector of ["#saved-event-json", "#signer-status"]) {
      const style = document.querySelector(selector).style;
      style.setProperty("color", "transparent", "important");
      style.setProperty("-webkit-text-fill-color", "transparent", "important");
      style.setProperty("caret-color", "transparent", "important");
    }
    const mask = layer({ display: "none", background: "#28382e", color: "#c5d4c6",
      font: "15px system-ui", borderRadius: "5px", alignItems: "center", justifyContent: "center" });
    mask.textContent = "Private receipt hidden for this recording";
    window.film.mask = mask;
    window.film.glow = layer({ display: "none", borderRadius: "6px", border: "2px solid #ffd18a",
      background: "#f9c5641c", boxShadow: "0 0 0 1800px #02170b40" });
    document.documentElement.style.scrollBehavior = "auto";
  }, chapter);

  let encoder, frames, target, done;
  async function frame(count = 1) {
    if (count <= 0) return;
    await page.evaluate(() => {
      const json = document.querySelector("#saved-event-json");
      const { x, y, width, height } = json.getBoundingClientRect();
      const visible = json.value && width && y > 55 && y < innerHeight;
      Object.assign(window.film.mask.style, { display: visible ? "flex" : "none", left: x + 6 + "px",
        top: y + 6 + "px", width: width - 12 + "px", height: height - 12 + "px" });
      for (const dd of document.querySelectorAll("#file-facts dd, #resolved-facts dd")) {
        if (/ID|Author|SHA-256|reference|payload/.test(dd.previousElementSibling.textContent)) {
          Object.assign(dd.style, { color: "transparent", background: "#314137", borderRadius: "5px" });
        }
      }
    });
    const bytes = await page.screenshot({ scale: "device", type: "png", caret: "hide" });
    if (bytes.readUInt32BE(16) !== 1920 || bytes.readUInt32BE(20) !== 1080) {
      throw new Error("Expected a native 1920 by 1080 capture.");
    }
    for (let i = 0; i < count; i++) {
      if (!encoder.stdin.write(bytes)) await once(encoder.stdin, "drain");
      frames++;
    }
  }
  const hold = seconds => frame(Math.round(seconds * fps));
  const until = seconds => frame(Math.round(seconds * fps) - frames);
  async function highlight(selector, words) {
    await page.evaluate(({ selector, words }) => {
      const element = document.querySelector(selector);
      const start = element.textContent.indexOf(words);
      if (start < 0) throw new Error("Missing text for the highlight");
      const range = document.createRange();
      range.setStart(element.firstChild, start);
      range.setEnd(element.firstChild, start + words.length);
      const { x, y, width, height } = range.getBoundingClientRect();
      Object.assign(window.film.glow.style, { display: "block", opacity: 0,
        left: x - 7 + "px", top: y - 5 + "px", width: width + 14 + "px", height: height + 10 + "px" });
    }, { selector, words });
    for (let i = 1; i <= 10; i++) {
      await page.evaluate(alpha => window.film.glow.style.opacity = String(alpha), i / 10);
      await frame();
    }
  }
  async function focus(selector, offset = 100, seconds = 0) {
    const [top, delta] = await page.locator(selector).evaluate((el, y) =>
      [scrollY, el.getBoundingClientRect().top - y], offset);
    const n = Math.max(1, Math.round(seconds * fps));
    for (let i = 1; i <= n; i++) {
      const ease = (1 - Math.cos(Math.PI * i / n)) / 2;
      await page.evaluate(y => {
        window.film.cursor.style.display = "none";
        scrollTo(0, y);
      }, top + delta * ease);
      if (seconds) await frame();
    }
  }
  async function point(selector, click = false, fraction = 0.5) {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error("Missing control " + selector);
    const x = box.x + box.width * fraction, y = box.y + box.height / 2;
    if (y < 60 || y > page.viewportSize().height - 15) throw new Error("Control outside the shot " + selector + " at " + y);
    await page.mouse.move(x, y);
    for (let i = 0; i < 14; i++) {
      await page.evaluate(({ x, y, i }) => {
        const cursor = window.film.cursor;
        Object.assign(cursor.style, { display: "block", left: x + "px", top: y + "px",
          opacity: String(i < 9 ? 1 : (13 - i) / 5),
          transform: "translate(-50%, -50%) scale(" + (i < 7 ? 1.45 - i * .11 : .8 + (i - 7) * .15) + ")" });
      }, { x, y, i });
      if (click && i === 7) await page.mouse.click(x, y);
      await frame();
    }
  }

  async function shot(name, title, selector, offset, act) {
    console.log("Recording", name);
    frames = 0;
    target = Math.ceil(fit[name].end * fps);
    await page.evaluate(text => {
      window.film.label.textContent = window.film.title + "    /    " + text;
      window.film.cursor.style.display = "none";
      window.film.glow.style.display = "none";
    }, title);
    if (selector) await focus(selector, offset);
    const base = join(out, name);
    encoder = spawn("ffmpeg", ["-y", "-v", "error", "-f", "image2pipe", "-framerate", String(fps),
      "-i", "-", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-shortest",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p",
      "-c:a", "aac", base + ".mp4"], { stdio: ["pipe", "ignore", "inherit"] });
    done = once(encoder, "exit");
    try {
      await act?.();
      await frame(Math.max(1, target - frames));
    } finally {
      encoder.stdin.end();
      const [code] = await done;
      if (code !== 0) throw new Error("Clip encoding failed for " + name);
    }
    if (frames > target + 1) throw new Error("Action overruns the narration in " + name);
    writeFileSync(base + ".json", JSON.stringify({ fps, seconds: frames / fps, marks: {} }));
  }
  return { shot, focus, hold, until, highlight, point, click: selector => point(selector, true) };
}
