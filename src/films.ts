import practice from "./assets/film/practice.vtt?raw";
import setup from "./assets/film/setup.vtt?raw";

// The recorded scripts use one plain-text line per cue. Keep the transcript
// available even when playback is unavailable or a visitor prefers to read.
function script(id: string, vtt: string) {
  const seconds = (time: string) => time.split(":").reduce((total, n) => total * 60 + Number(n), 0);
  const cues = vtt.trim().split(/\r?\n\r?\n/u).slice(1).map(block => {
    const [range, ...lines] = block.split(/\r?\n/u);
    const [start, end] = range!.split(" --> ");
    return { start: seconds(start!), end: seconds(end!), text: lines.join(" ") };
  });
  document.getElementById(id)!.textContent = cues.map(cue => cue.text).join(" ");
  return cues;
}

const choices = [
  { button: "play-practice-film", url: new URL("./assets/film/practice.mp4", import.meta.url),
    cues: script("practice-transcript", practice) },
  { button: "play-setup-film", url: new URL("./assets/film/setup.mp4", import.meta.url),
    cues: script("setup-transcript", setup) },
  { button: "play-recovery-film", url: new URL("./assets/film/wildbloom-a-files-way-home.mp4", import.meta.url),
    cues: [] },
];
const player = document.querySelector<HTMLVideoElement>("#recovery-film")!;
const captions = document.querySelector<HTMLButtonElement>("#film-captions")!;
const status = document.getElementById("film-status")!;
let track: TextTrack | undefined;
let selected: HTMLElement | undefined;

function setCaptions(cues: ReturnType<typeof script>) {
  captions.hidden = !cues.length || typeof VTTCue === "undefined";
  if (!track && captions.hidden) return;
  track ??= player.addTextTrack("captions", "English", "en");
  track.mode = "hidden";
  for (const cue of Array.from(track.cues ?? [])) track.removeCue(cue);
  for (const cue of cues) track.addCue(new VTTCue(cue.start, cue.end, cue.text));
  track.mode = captions.hidden ? "disabled" : captions.getAttribute("aria-pressed") === "true" ? "showing" : "hidden";
}

captions.addEventListener("click", () => {
  if (track) track.mode = track.mode === "showing" ? "hidden" : "showing";
});
player.textTracks.addEventListener("change", () => {
  if (!captions.hidden) captions.setAttribute("aria-pressed", String(track?.mode === "showing"));
});

// One player for all three films. Attach only the chosen source, after activation.
for (const choice of choices) {
  const button = document.getElementById(choice.button)!;
  button.addEventListener("click", async () => {
    if (selected !== button || player.error) {
      selected?.removeAttribute("aria-current");
      selected = button;
      button.setAttribute("aria-current", "true");
      player.setAttribute("aria-labelledby", button.id);
      player.src = choice.url.href;
      player.controls = true;
      setCaptions(choice.cues);
    } else {
      player.currentTime = 0;
    }
    status.textContent = "";
    try {
      await player.play();
      if (selected === button && !player.paused) {
        player.focus({ preventScroll: true });
        player.scrollIntoView({ block: "nearest" });
      }
    } catch (error) {
      if (selected === button && !(error instanceof DOMException && error.name === "AbortError")) {
        status.textContent = "Playback couldn’t start. Try again or read the transcripts.";
      }
    }
  });
}
player.addEventListener("error", () => {
  status.textContent = "The film couldn’t load. Try again or read the transcripts.";
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) player.pause();
});
