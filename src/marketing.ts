import { recoverSample } from "./sample.js";

const demoNodes = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-demo-node]"));
const demoResult = document.getElementById("demo-result");
const picture = document.querySelector<HTMLImageElement>("#sample-picture");
const recover = document.querySelector<HTMLButtonElement>("#recover-sample");
if (demoResult && picture && recover) {
  const available = () => demoNodes.flatMap((node, i) => node.getAttribute("aria-pressed") === "true" ? [i] : []);
  const heading = demoResult.querySelector("strong")!;
  const description = demoResult.querySelector("span")!;
  let revision = 0;
  let busy = false;
  recover.hidden = false;
  for (const node of demoNodes) {
    node.addEventListener("click", () => {
      const online = node.getAttribute("aria-pressed") !== "true";
      node.setAttribute("aria-pressed", String(online));
      node.querySelector(".node-state")!.textContent = online ? "Online" : "Offline";
      revision++;
      picture.hidden = true;
      const count = available().length;
      demoResult.dataset.recoverable = String(count >= 2);
      recover.disabled = count < 2;
      heading.textContent = count >= 2 ? "You can recover the picture." : "Not enough parts to recover.";
      description.textContent = `${count} ${count === 1 ? "part" : "parts"} available. ${count >= 2 ? "Enough to recover." : count ? "Switch one more place on." : "Switch two places on."}`;
    });
  }
  recover.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    const current = revision;
    const pair = available().slice(0, 2);
    heading.textContent = "Rebuilding the picture…";
    description.textContent = "";
    try {
      const source = await recoverSample(pair);
      if (current !== revision) return;
      picture.src = source;
      picture.hidden = false;
      // On a phone the action can be below the fold, with the result above it.
      if (picture.getBoundingClientRect().top < 80 && recover.getBoundingClientRect().bottom > 0) {
        picture.scrollIntoView({ block: "start" });
      }
      heading.textContent = "Your picture is back.";
      description.textContent = `Parts ${pair[0]! + 1} and ${pair[1]! + 1} rebuilt the picture. It matches the original.`;
    } catch {
      if (current !== revision) return;
      picture.hidden = true;
      heading.textContent = "The sample couldn’t run.";
      description.textContent = "Try a current browser or watch the short story instead.";
    } finally {
      busy = false;
    }
  });
}

// Pick only from public, authored instructions. Never interpolate the address,
// client inputs or session state. Clipboard permissions stay disabled.
const task = document.querySelector<HTMLSelectElement>("#guide-task");
const promptText = document.getElementById("guide-prompt");
const selectPrompt = document.querySelector<HTMLButtonElement>("#select-prompt");
const promptStatus = document.getElementById("prompt-status");
const advice = document.getElementById("guide-advice");
const next = document.querySelector<HTMLAnchorElement>("#guide-next");
if (task && promptText && selectPrompt && promptStatus && advice && next) {
  const start = { advice: advice.textContent, href: next.hash, label: next.textContent, prompt: promptText.textContent };
  const instructions = new Map([
    ["node", {
      advice: "Install Wildbloom Node to offer storage on this computer. Choose the desktop installer for your system. This gives you one place, so plan a second one separately.",
      href: "#desktop-installers", label: "See desktop installers →",
      prompt: "Help me install Wildbloom Node. Ask which computer I use, check the installer and explain how to test it."
    }],
    ["keep", {
      advice: "Check you can save to each place. If you have two, choose Replicated pool for two copies. With four, try splitting a spare picture.",
      href: "#protocol", label: "Follow the four steps →",
      prompt: "Help me keep a test file privately and get it back. Ask how many independent storage places I can use."
    }],
    ["recover", {
      advice: "Have your saved receipt and separate key ready. You can recover a file in the browser without installing anything.",
      href: "#client-retrieve", label: "Recover a file →",
      prompt: "Ask which type of recovery record I have, without seeing it. Start with local checks."
    }],
    ["share", {
      advice: "Use Drop on a computer. If someone sent you an invitation, open it privately on the receiving device.",
      href: "#client-share", label: "See how to share →",
      prompt: "Help me send one file privately. Ask which device has it and whether we can both be online. Explain the word checks."
    }],
    ["publish", {
      advice: "Anyone may copy a public record. To share with just one person, use Drop instead.",
      href: "#client-public", label: "Review publishing options →",
      prompt: "Explain what publishing reveals. Compare it with a private transfer before suggesting any steps."
    }],
    ["build", {
      advice: "Building from source is for developers. The browser client works without installing development tools.",
      href: "#install", label: "See the alternatives →",
      prompt: "Help me build the browser client. Ask about my system first and check the pinned tools."
    }],
  ]);
  const showPrompt = () => {
    const route = instructions.get(task.value);
    advice.textContent = route?.advice ?? start.advice;
    next.href = route?.href ?? start.href;
    next.textContent = route?.label ?? start.label;
    promptText.textContent = route
      ? `Read https://wildbloom.forgesworn.dev/llms.txt for https://github.com/forgesworn/wildbloom. ${route.prompt} Guide me one step at a time. Never ask for private data or take actions for me.`
      : start.prompt;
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
