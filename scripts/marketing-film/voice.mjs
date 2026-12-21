// Time shots and optional WebVTT captions from the same cached readings used by Showreel's cut.
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import config from "../../showreel.config.mjs";

const showreel = process.env.SHOWREEL_ROOT ?? join(homedir(), "WebstormProjects/showreel");
const { voiceLines } = await import(pathToFileURL(join(showreel, "src/voice.mjs")));
const { lay } = await import(pathToFileURL(join(showreel, "src/lay.mjs")));
const out = process.env.SHOWREEL_OUT ?? join(homedir(), "Builds", config.name, "video");
const stamp = seconds => new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23);
mkdirSync(join(out, "cut"), { recursive: true });
const fit = {};
for (const [name, video] of Object.entries(config.videos)) {
  const readings = () => voiceLines(config.voice, config.narrator, video.lines, join(out, "voice"));
  let spoken = await readings();
  // These reviewed takes contain a repeated sentence or noise after a long silence.
  // Keep the raw WAVs. Only cut a cached trim if its identity and length match.
  const trims = [
    ["e0733e4e23d83ce48eaf", 9.770125, 6.12],
    ["8d94e94d9b8897e261fd", 8.056292, 6.12],
    ["a8168911144a858bd638", 8.458292, 4.72],
    ["5ee63bf305a59717894e", 10.101063, 6.26]
  ];
  for (const [id, length, end] of trims) {
    const tail = spoken.find(line => line.audio.endsWith(`openai-${id}.trim.wav`)
      && Math.abs(line.length - length) < 0.001);
    if (!tail) continue;
    const clean = tail.audio + ".edit.wav";
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", tail.audio, "-t", String(end),
      "-af", `afade=t=out:st=${end - 0.1}:d=0.1`, clean]);
    renameSync(clean, tail.audio);
    spoken = await readings();
  }
  const timeline = lay(video, spoken, () => ({ seconds: 60, marks: {} }));
  Object.assign(fit, timeline.fit);
  let vtt = "WEBVTT\n\n";
  for (const { text, at, length } of timeline.lines) {
    const phrases = text.split(/(?<=[.?]) /u);
    let start = at;
    for (const phrase of phrases) {
      const end = start + length * phrase.length / (text.length - phrases.length + 1);
      vtt += `${stamp(start)} --> ${stamp(end)}\n${phrase}\n\n`;
      start = end;
    }
    console.log(name, at.toFixed(2), length.toFixed(2), text);
  }
  writeFileSync(join(out, "cut", name + ".vtt"), vtt);
}
writeFileSync(join(out, "fit.json"), JSON.stringify(fit, null, 2) + "\n");
