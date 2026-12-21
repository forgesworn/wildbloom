import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_SIGNED_EVENT_JSON_BYTES } from "../src/core/nostr.js";
import { MAX_PROTOTYPE_FILE_BYTES } from "../src/core/security.js";
import { DEFAULT_PAIRING_SERVICE } from "../src/get/config.js";
import { DEFAULT_DIRECT_ICE_URLS, LIMITS } from "../src/direct/config.js";

const read = (path) => readFileSync(path, "utf8");
const html = read("index.html");
const scripts = JSON.parse(read("package.json")).scripts;
const guide = read("docs/AI-GUIDE.md");
const readme = read("README.md");
const overview = read("public/llms.txt");

// Resolve the public project links against this checkout, including a branch
// being reviewed before its raw GitHub URLs are available.
function checkLink(from, href) {
  const [path, fragment] = href.split("#");
  if (path === "https://wildbloom.forgesworn.dev/") {
    if (fragment) expect(html, href).toContain(`id="${fragment}"`);
    return;
  }
  const projectPath = path.match(/^https:\/\/(?:raw\.githubusercontent\.com\/forgesworn\/wildbloom\/main|github\.com\/forgesworn\/wildbloom\/blob\/main)\/(.+)$/u)?.[1];
  if (!projectPath && path.startsWith("https:")) return;
  const file = projectPath ?? (path ? resolve(dirname(from), path) : from);
  const content = read(file);
  if (fragment) {
    const headings = [...content.matchAll(/^#{1,6} (.+)$/gmu)].map(([, heading]) =>
      heading.toLowerCase().replace(/[^a-z0-9 -]/gu, "").replaceAll(" ", "-"));
    expect(headings, href).toContain(fragment);
  }
}

describe("public project guidance", () => {
  it.each(["README.md", "docs/AI-GUIDE.md", "public/llms.txt"])("resolves project links and npm commands in %s", (path) => {
    const source = read(path);
    for (const [, href] of source.matchAll(/\]\(([^)]+)\)/gu)) checkLink(path, href);
    for (const [, name] of source.matchAll(/npm run ([\w:-]+)/gu)) expect(Object.hasOwn(scripts, name), name).toBe(true);
  });

  it("links both readers to the same guide and real task destinations", () => {
    expect(overview).toContain("https://raw.githubusercontent.com/forgesworn/wildbloom/main/docs/AI-GUIDE.md");
    expect(readme).toContain("](docs/AI-GUIDE.md)");
    expect(html).toContain('rel="alternate" type="text/plain" title="Wildbloom guide for AI assistants" href="/llms.txt"');
    for (const route of ["keep", "retrieve", "share", "public"]) {
      const url = `https://wildbloom.forgesworn.dev/#client-${route}`;
      for (const document of [readme, guide, overview]) expect(document).toContain(url);
    }
  });

  it("offers a local practice run and one public setup instruction", () => {
    const start = html.match(/<p id="guide-prompt"[^>]*>([^<]+)<\/p>/u)?.[1];
    expect(start).toContain("Ask about my device and storage first.");
    expect(readme).toContain(start);
    for (const source of [html, guide, readme, overview]) {
      for (const label of ["Try the sample", "Recover the picture", "Help me set up"]) expect(source).toContain(label);
    }
  });

  it("keeps preparation and recovery instructions aligned with the browser", () => {
    for (const label of ["Inspect locally", "Sign private receipt", "Upload prepared payload",
      "Verify saved event locally", "Check storage", "Recover now", "Fetch and verify from Blossom",
      "Review and sign events", "Publish signed events"]) {
      expect(html).toContain(`>${label}</button>`);
      expect(guide.replace(/\s+/gu, " ")).toContain(`**${label}**`);
    }
    for (const document of [readme, guide]) {
      expect(document).toContain(`${MAX_PROTOTYPE_FILE_BYTES / 2 ** 20} MiB`);
      expect(document).toContain(`${LIMITS.maxPlaintextBytes.toLocaleString("en-GB")} bytes`);
    }
    expect(guide).toContain(`${MAX_SIGNED_EVENT_JSON_BYTES / 1024} KiB`);
    expect(readme).toContain(DEFAULT_PAIRING_SERVICE);
    for (const url of DEFAULT_DIRECT_ICE_URLS) expect(readme).toContain(url);
  });
});
