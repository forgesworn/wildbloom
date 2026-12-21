// A single offline file for review. No runtime dependencies, servers or remote assets.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import config from "../../showreel.config.mjs";
import { samplePreview } from "./sample-preview.mjs";

const technical = process.argv.includes("--technical");

const out = process.env.SHOWREEL_OUT ?? join(homedir(), "Builds", config.name, "video");
const titles = { practice: "Get the picture back", setup: "Set up your computer", keep: "Keep a private file", recover: "Recover with two nodes offline" };
const introductions = {
  practice: "Try recovering a sample picture. You don’t need an account, an installer or a file of your own.",
  setup: "Find the desktop installer for your computer or copy a question for your AI assistant.",
  keep: "Choose four places, save the key and receipt separately, then check the upload.",
  recover: "Start in a fresh browser, check the two surviving parts and get the picture back."
};
const escape = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const clock = t => new Date(t * 1000).toISOString().slice(15, 19);
const toSeconds = time => Date.parse("1970-01-01T" + time + "Z") / 1000;
const panels = [], buttons = [];
for (const [index, name] of (technical ? ["keep", "recover"] : ["practice", "setup"]).entries()) {
  const path = join(out, "cut", name);
  const duration = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration",
    "-of", "csv=p=0", path + ".mp4"]));
  const poster = execFileSync("ffmpeg", ["-v", "error", "-ss", "2", "-i", path + ".mp4",
    "-frames:v", "1", "-vf", "scale=1280:720", "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "2", "-"]);
  const vtt = readFileSync(path + ".vtt", "utf8");
  const cues = vtt.trim().split("\n\n").slice(1).map(block => {
    const [timing, ...lines] = block.split("\n");
    const [start, end] = timing.split(" --> ").map(toSeconds);
    return `<button class="cue" data-start="${start}" data-end="${end}"><time>${clock(start)}</time><span>${escape(lines.join(" "))}</span></button>`;
  });
  buttons.push(`<button class="episode" aria-controls="${name}" aria-pressed="${index === 0}">
    <small>FILM 0${index + 1} <span>·</span> ${clock(Math.round(duration))}</small>
    <strong>${titles[name]}</strong>${introductions[name]}</button>`);
  panels.push(`<section id="${name}" ${index ? "hidden" : ""}>
    <video controls playsinline preload="metadata" aria-label="${titles[name]}"
      poster="data:image/jpeg;base64,${poster.toString("base64")}"
      src="data:video/mp4;base64,${readFileSync(path + ".mp4").toString("base64")}"></video>
    <div class="links"><button class="cc" aria-pressed="false">Captions</button>
      <a class="download" download="wildbloom-${name}.mp4">Save video</a>
      <a href="data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}" download="wildbloom-${name}.vtt">Save captions</a></div>
    <details><summary>Read the transcript or jump to a step</summary>${cues.join("")}</details>
  </section>`);
}
const trial = technical ? "" : await samplePreview();
writeFileSync(join(out, technical ? "Original-technical-cuts.html" : "Wildbloom-Start.html"), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src data:; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>Wildbloom · ${technical ? "Keep a picture and get it back" : "Your first steps"}</title>
<style id="player-style">
[hidden]{display:none!important}*{box-sizing:border-box}body{margin:auto;padding:0 4vw 50px;max-width:1550px;background:#faf8ef;color:#123e32;font:16px/1.5 system-ui}
header,.links,.brand{display:flex;align-items:center;gap:12px}header{justify-content:space-between;padding:22px 0;border-bottom:1px solid #c7d3c7}
.brand{font:27px Georgia;letter-spacing:-1px}svg{width:31px;fill:none;stroke:#166048;stroke-width:1.6}
h1{margin:0 0 25px;font:normal clamp(42px,4.45vw,76px)/1.02 Georgia;letter-spacing:-.048em}
em{color:#477053}main{display:grid;grid-template-columns:minmax(280px,30%) minmax(0,1fr);gap:4vw;margin:3vw 0 1.5vw}
video{display:block;width:100%;aspect-ratio:16/9;background:#123e32;border-radius:14px;box-shadow:0 10px 35px #19352914}
button,a,summary{cursor:pointer;color:inherit}button{background:transparent;font:inherit;text-align:left;width:100%;border:none}
.episode{display:block;margin-top:10px;padding:18px 21px;border:1px solid #b6c6b4;border-radius:12px;font-size:15px}
small{font:600 13px system-ui;letter-spacing:.07em}small span{margin:0 .5em}strong{display:block;font:normal 25px/1.14 Georgia;letter-spacing:-.025em;margin:5px 0 8px}
.episode:hover,.cue:hover{background:#e4edda}.episode[aria-pressed=true]{background:#123e32;color:#fff9ea;border-color:#123e32}
.episode[aria-pressed=true] small{color:#f8cb7b}button:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid #aa6513;outline-offset:3px}
.links{gap:1.2em;flex-wrap:wrap;padding:20px 0;font-size:14px}.cc{width:auto;padding:7px 13px;border-radius:8px;border:1px solid #123e32}
.cc[aria-pressed=true]{background:#123e32;color:#fff9ea}.cc[aria-pressed=true]::before{content:"✓ "}
summary{padding:16px 0;font-weight:600;border-top:1px solid #c7d3c7}
.cue{display:flex;gap:1.2em;padding:10px 5px;border-radius:5px}.cue time{font:15px/1.6 ui-monospace,monospace;color:#476b52}
.try{display:flex;gap:.65rem;flex-wrap:wrap;margin:1.3rem 0 0;font-size:15px}
.try a{display:inline-flex;align-items:center;min-height:46px;background:#e3ebd8;border-radius:2rem;padding:0 .95rem;text-decoration:none;font-weight:600}
.try a:hover{background:#d7e6c7}.try a:first-child{background:#f4c980}
footer{font-size:14px;max-width:95ch;color:#426152}a{text-underline-offset:4px}
@media(max-width:850px){main{grid-template-columns:1fr}nav{display:grid;grid-template-columns:1fr 1fr;gap:10px}.try{grid-column:1/-1;margin:0;font-size:14px}.try a{min-height:44px}h1{grid-column:1/-1;margin:0}
.episode{padding:12px;font-size:14px}strong{font-size:21px}.brand{font-size:23px}small{font-size:11px}header{padding:14px 0}}
@media(max-width:530px){body{padding:0 14px 32px}.episode{font-size:0}strong{font-size:18px}h1{font-size:38px}header small{max-width:120px;text-align:right}.links{padding:12px 0}}
</style>
<div id="screening"><header><div class="brand"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M14 24V12M14 17C3 18 3 7 3 7s11-1 11 10ZM14 12C14 2 25 3 25 3s1 10-11 9Z"/></svg>Wildbloom</div><small>OFFLINE PREVIEW</small></header>
<main><nav aria-label="Choose a film"><h1>${technical ? "Keep a picture.<br><em>Get it back.</em>" : "Start with<br><em>a picture.</em>"}</h1>${buttons.join("")}
${technical ? "" : '<div class="try"><a href="#storage">Try the sample →</a><a href="#ai">Help me set up →</a></div>'}</nav>
<div>${panels.join("")}</div></main>
<footer>${technical ? "Recorded in the Wildbloom browser client with a test signer and four local storage nodes on one Mac." :
  'Recorded in a local build of Wildbloom. The sample runs here with simulated storage. The desktop installer links open real downloads.'}
For your own files, choose independent locations and keep another backup. AI narration by OpenAI’s Ballad voice.</footer>
</div>
<script>
for (const section of document.querySelectorAll("#screening section")) {
  const video = section.querySelector("video");
  section.querySelector(".download").href = video.src;
  const track = video.addTextTrack("captions", "English", "en");
  track.mode = "hidden";
  const cc = section.querySelector(".cc");
  cc.onclick = () => { track.mode = track.mode === "showing" ? "hidden" : "showing"; };
  video.textTracks.onchange = () => cc.setAttribute("aria-pressed", String(track.mode === "showing"));
  for (const cue of section.querySelectorAll(".cue")) {
    const start = Number(cue.dataset.start);
    track.addCue(new VTTCue(start, Number(cue.dataset.end), cue.querySelector("span").textContent));
    cue.onclick = () => { video.currentTime = start; video.play(); video.scrollIntoView({block:"nearest"}); };
  }
}
const episodes = document.querySelectorAll(".episode");
for (const choice of episodes) choice.onclick = () => {
  for (const button of episodes) {
    const section = document.getElementById(button.getAttribute("aria-controls"));
    button.setAttribute("aria-pressed", String(button === choice));
    if (button !== choice) section.querySelector("video").pause();
    section.hidden = button !== choice;
  }
};
</script>${trial}</html>`);
