// The beginner films use only the public homepage. The separate technical pair shares a real pool.
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";

const practice = [
  ["welcome", "Can you get a picture back if two of the places holding it go offline?"],
  ["sample", "Choose Try the sample. There's nothing to install, and you won't need a file of your own."],
  ["twoPlaces", "Two places are already offline. Let's switch off one more."],
  ["missing", "One piece isn't enough. Bring a different place back online."],
  ["recoverSample", "Now choose Recover the picture."],
  ["landscape", "There it is. Your browser put the picture back together from just two pieces."]
];
const setup = [
  ["help", "Where do you start with your own files? Choose Help me set up."],
  ["starting", "Start with what you've got. For a backup, you'll need two places that can fail separately."],
  ["ownComputer", "Want to use your own computer as one of them? Choose that option here."],
  ["installers", "Follow the desktop installer link for your computer. One installation gives you one place."],
  ["assistant", "If you'd like a hand, go back and choose Select prompt."],
  ["selected", "Copy just the highlighted instructions and paste them into your usual AI assistant."]
];

const keep = [
  ["picture", "Let's keep a picture in Wildbloom. I'm using a copy of this little landscape."],
  ["choose", "On the Wildbloom website, choose Keep."],
  ["places", "I'm using four test nodes on one Mac. For your own files, choose independent locations."],
  ["layout", "We'll store four different parts. Any two can rebuild the encrypted file."],
  ["signer", "Connect a signer that your storage providers already recognise."],
  ["inspect", "Choose the picture and click Inspect locally. Your browser encrypts it before anything leaves."],
  ["saveKey", "Download the recovery key. Keep it somewhere safe, away from the receipt."],
  ["sign", "Once the key is safe, sign the private receipt."],
  ["receipt", "The receipt tells Wildbloom where to look. Save two copies in separate places."],
  ["upload", "Now check what you're sending, approve the upload, and let Wildbloom read the parts back."],
  ["verified", "See those four ones? That's one verified copy of each part."]
];
const recover = [
  ["survivors", "Two of our four storage nodes are offline. Can we still get our picture back?"],
  ["return", "Let's start in a fresh browser. Choose Recover. You won't need a signer."],
  ["load", "Choose the private receipt you saved when you stored the file."],
  ["verify", "Click Verify saved event locally. So far, we haven't contacted any storage nodes."],
  ["review", "Check that you recognise the author and the storage locations before going any further."],
  ["check", "Choose Check storage to see which parts are still available."],
  ["enough", "Two different parts have been verified. That's just enough, so let's save a copy now."],
  ["unlock", "Enter the recovery key you kept separately. The receipt alone can't unlock the picture."],
  ["rebuild", "Select Recover now, and your browser puts the parts together and unlocks the file."],
  ["download", "Save the verified picture. Open the saved copy and compare it with the original."],
  ["restored", "There's our picture. We checked both files, and every byte matches."]
];

const film = (beats, card, text) => ({
  shots: [...beats.map(([clip]) => ({ clip })), { card, seconds: 8.5 }],
  lines: [...beats.map(([clip, text]) => ({ at: clip + ":0", delay: 0.18, text })), { at: "card:" + card, text, delay: 0.45 }]
});

function endCard(title, next) {
  const artwork = readFileSync(new URL("./src/assets/valley.svg", import.meta.url), "utf8");
  return `<!doctype html><meta charset="utf-8"><style>
    body {margin:0;background:#faf8ef;color:#123e32;font:20px Georgia;overflow:hidden}
    main {height:540px;display:grid;grid-template-columns:1fr 420px;align-items:center;padding:0 40px 0 54px}
    .brand{display:flex;align-items:center;gap:10px;font-size:29px;letter-spacing:-1px}
    .brand svg{width:34px;fill:none;stroke:currentColor;stroke-width:1.5}
    h1{font:normal 58px/1.04 Georgia;letter-spacing:-2.5px;margin:39px 0 24px}
    p{font:20px/1.45 system-ui;max-width:370px;margin:0 0 34px}aside svg{width:100%;height:auto}
    small {font:600 16px system-ui;color:#486953}
  </style><main><div><div class="brand"><svg viewBox="0 0 28 28"><path d="M14 24V12M14 17C3 18 3 7 3 7s11-1 11 10ZM14 12C14 2 25 3 25 3s1 10-11 9Z"/></svg>Wildbloom</div>
  <h1>${title}</h1><p>${next}</p><small>wildbloom.forgesworn.dev</small></div><aside>${artwork}</aside></main>`;
}

export default {
  name: "wildbloom",
  viewport: { width: 960, height: 540, scale: 2 },
  fps: 30,
  voice: "openai",
  narrator: {
    openai: {
      model: "gpt-4o-mini-tts-2025-12-15",
      voice: "ballad",
      instructions: [
        "Voice: A friendly, experienced colleague showing one person how to get a file back.",
        "Accent: Natural, understated British English. Pronounce Wildbloom as Wild Bloom.",
        "Tone: Conversational and matter of fact, with warmth and a little relief on success. No sales pitch.",
        "Pacing: Steady, about 145 words per minute. Allow a small breath between instructions."
      ].join("\n")
    }
  },
  videos: {
    practice: film(practice, "practiceEnd", "That was a practice run. Your own files are untouched."),
    setup: film(setup, "setupEnd", "Keep your files, receipts and keys out of the chat."),
    keep: film(keep, "next", "Next, try getting the file back in a fresh browser."),
    recover: film(recover, "backup", "Keep another backup of anything you can't replace.")
  },
  cards: {
    practiceEnd: () => endCard("Try it for<br><i>yourself.</i>", "Choose Try the sample. Nothing is uploaded or backed up."),
    setupEnd: () => endCard("Ask for help<br><i>privately.</i>", "Share only the public instructions. Keep your files, receipts and keys to yourself."),
    next: () => endCard("Try a fresh<br><i>browser.</i>", "You’ll need the private receipt and your separate recovery key."),
    backup: () => endCard("Keep another<br><i>backup.</i>", "Practise with a spare file before you need to recover one.")
  },
  app: {
    build: { cmd: "npm", args: ["run", "build"] },
    serve: port => ({ cmd: process.execPath, args: ["scripts/serve-production.mjs", "--port", String(port)], url: `http://127.0.0.1:${port}/` })
  },
  clips: {
    beginners: {
      async run(rec, { url }) {
        const { recordBeginners } = await import("./scripts/marketing-film/beginners.mjs");
        await recordBeginners(url, rec.dir);
      }
    },
    journey: {
      run(rec, { url }) {
        // Use live time and separate browser contexts for expiring node approvals and disk downloads.
        execFileSync(process.execPath, ["scripts/pool-acceptance.mjs", "--film", url, rec.dir], {
          stdio: "inherit",
          env: { ...process.env, WILDBLOOM_NODE_BIN: process.env.WILDBLOOM_NODE_BIN ??
            join(homedir(), "WebstormProjects/wildbloom-node/target/debug/wildbloomd") }
        });
      }
    }
  }
};
