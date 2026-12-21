// Package the homepage controls for local review without a server or file client.
import { readFileSync } from "node:fs";
import { build } from "vite";

export async function samplePreview() {
  const source = readFileSync("index.html", "utf8");
  const start = source.indexOf('<section id="storage"');
  const end = source.indexOf('<section id="film"');
  if (start < 0 || end < start) throw new Error("Missing homepage sections.");
  const html = source.slice(start, end)
    .replace('href="#film">Watch the films', 'href="#screening">Back to the films')
    .replace('href="./llms.txt"', 'href="https://wildbloom.forgesworn.dev/llms.txt"')
    .replaceAll('href="#client', 'href="https://wildbloom.forgesworn.dev/#client');
  const css = ["src/style.css", "src/marketing.css"].map(file => readFileSync(file, "utf8")).join("\n");
  const [{ output }] = await build({ configFile: false, logLevel: "error", publicDir: false,
    build: { write: false, lib: { entry: "src/marketing.ts", formats: ["iife"], name: "WildbloomSample" } } });
  const js = output.find(chunk => chunk.type === "chunk" && chunk.isEntry).code;
  return `<style id="sample-style" media="not all">${css}
  .review-nav{display:flex;gap:1rem;flex-wrap:wrap;align-items:center;position:sticky;top:0;padding:.8rem 0;background:#faf8ef;z-index:3;border-bottom:1px solid var(--line)}
  .review-nav a:first-child{margin-right:auto}#overview section{scroll-margin-top:5rem}
  @media(max-width:590px){.review-nav{gap:.5rem;font-size:.88rem}.review-nav a:last-child{display:none}}
  </style>
  <main class="shell" id="trial" hidden>
    <nav class="review-nav" aria-label="Offline preview"><a href="#screening">← Both films</a><a href="#storage">Try the sample</a><a href="#ai">Setup help</a><a href="#install">Downloads</a></nav>
    <div id="overview">${html}</div>
  </main>
  <script>${js.replaceAll("</script", "<\\/script")}</script>
  <script>
  // Routes to the file client and installers only leave the preview on an explicit click.
  const route = document.getElementById("guide-next");
  document.getElementById("guide-task").addEventListener("change", () => {
    if (route.hash.startsWith("#client")) route.href = "https://wildbloom.forgesworn.dev/" + route.hash;
  });
  function switchView() {
    const destination = document.getElementById(location.hash.slice(1));
    const sample = document.getElementById("trial").contains(destination);
    document.querySelectorAll("video").forEach(v => v.pause());
    document.getElementById("screening").hidden = sample;
    document.getElementById("trial").hidden = !sample;
    document.getElementById("player-style").media = sample ? "not all" : "all";
    document.getElementById("sample-style").media = sample ? "all" : "not all";
    if (sample) destination.scrollIntoView();
    else scrollTo(0, 0);
  }
  addEventListener("hashchange", switchView);
  switchView();
  </script>`;
}
