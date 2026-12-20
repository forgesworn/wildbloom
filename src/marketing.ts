// This illustration is entirely local. It never uses storage, a signer or a network.
const demoNodes = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-demo-node]"));
const demoResult = document.getElementById("demo-result");
for (const node of demoNodes) {
  node.addEventListener("click", () => {
    const online = node.getAttribute("aria-pressed") !== "true";
    node.setAttribute("aria-pressed", String(online));
    const state = node.querySelector(".node-state");
    if (state) state.textContent = online ? "Online" : "Offline";
    const available = demoNodes.filter((part) => part.getAttribute("aria-pressed") === "true").length;
    if (!demoResult) return;
    demoResult.dataset.recoverable = String(available >= 2);
    const heading = demoResult.querySelector("strong");
    const description = demoResult.querySelector("span");
    if (heading) heading.textContent = available >= 2 ? "You can recover the photo." : "Not enough parts to recover.";
    if (description) description.textContent = `${available} ${available === 1 ? "part" : "parts"} available. ${available >= 2 ? "Enough to recover." : `Bring ${2 - available} ${available === 1 ? "node" : "nodes"} back online.`}`;
  });
}

// No video URL is attached until a visitor explicitly asks to play it.
// The same-origin film uses no embedded player, analytics or external requests.
const film = document.querySelector<HTMLVideoElement>("#recovery-film");
const playFilm = document.querySelector<HTMLButtonElement>("#play-recovery-film");
const filmStatus = document.getElementById("film-status");
if (film && playFilm && filmStatus) {
  playFilm.addEventListener("click", async () => {
    if (!film.src) film.src = new URL("./assets/film/wildbloom-a-files-way-home.mp4", import.meta.url).href;
    film.controls = true;
    filmStatus.textContent = "";
    try {
      await film.play();
      playFilm.hidden = true;
      film.focus();
    } catch {
      filmStatus.textContent = "The film could not start. Try again, or read the story below.";
    }
  });
  film.addEventListener("error", () => {
    filmStatus.textContent = "The film could not load. Try again, or read the story below.";
    playFilm.hidden = false;
    film.removeAttribute("src");
    film.load();
  });
  const pauseWhenLeaving = () => {
    if (document.hidden) film.pause();
  };
  document.addEventListener("visibilitychange", pauseWhenLeaving);
}

// Pick only from public, authored instructions. Never interpolate the address,
// client inputs or session state. Clipboard permissions stay disabled.
const task = document.querySelector<HTMLSelectElement>("#guide-task");
const promptText = document.getElementById("guide-prompt");
const selectPrompt = document.querySelector<HTMLButtonElement>("#select-prompt");
const promptStatus = document.getElementById("prompt-status");
if (task && promptText && selectPrompt && promptStatus) {
  const first = promptText.textContent;
  const instructions = new Map([
    ["recover", "Walk me through recovering a file. Ask which type of record I have, without seeing it. Start with local checks."],
    ["node", "Help me decide whether to run Wildbloom Node. Ask about my operating system and storage first. Explain installer checks and how to test a restore."],
    ["share", "Help me send one file privately. Ask which device has the file and whether we can both be online. Explain Drop and the word checks."],
    ["publish", "Explain what publishing a file reveals. Compare it with a private transfer before suggesting any steps."],
    ["build", "Help me build the browser client locally. Ask about my system first. Check the pinned tools and suggest the smallest useful test."],
  ]);
  const showPrompt = () => {
    const request = instructions.get(task.value);
    promptText.textContent = request
      ? `Read https://wildbloom.forgesworn.dev/llms.txt for https://github.com/forgesworn/wildbloom. ${request} Guide me one step at a time. Never ask for private data or take actions for me.`
      : first;
    promptStatus.textContent = "Copy this text into your AI assistant.";
  };
  task.addEventListener("change", showPrompt);
  showPrompt();
  selectPrompt.hidden = false;
  selectPrompt.addEventListener("click", () => {
    promptText.focus({ preventScroll: true });
    const selection = window.getSelection();
    selection?.selectAllChildren(promptText);
    promptStatus.textContent = selection?.toString() === promptText.textContent
      ? "Text selected. Choose Copy or press Ctrl+C (⌘C on Mac), then paste into your assistant."
      : "Highlight the prompt above, then choose Copy.";
  });
}
