// Explicit owner actions only. The signer is always an offline JSON hand-off.
import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { newInputKey, parseInputKey } from "../core/crypto.js";
import { assertSignedEventExactly } from "../core/nostr.js";
import { parsePoolNodes } from "../core/pool.js";
import type { SignerPort } from "../core/types.js";
import { prepare, store, check, restore, verifyCheckout } from "./snapshot.js";

async function text(path: string, limit: number, secret = false) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > limit || (secret && process.platform !== "win32" && stat.mode & 0o077)) {
    throw new Error("permissions");
  }
  return (await readFile(path, "utf8")).trim();
}

function handoff(owner: string, stop?: AbortController): SignerPort {
  return {
    getPublicKey: async () => owner,
    async signEvent(template) {
      if (!process.stdin.isTTY) throw new Error("interactive hand-off required");
      const folder = await mkdtemp(join(tmpdir(), "wildbloom-handoff-"));
      const prompt = createInterface({ input: process.stdin, output: process.stderr });
      try {
        await writeFile(join(folder, "unsigned.json"), JSON.stringify(template, null, 2) + "\n", {
          mode: 0o600,
          flag: "wx",
        });
        await prompt.question(
          "Review unsigned.json in " +
            folder +
            ". Use your external signer. Save only the signed event as signed.json there and press Return. " +
            (stop ? "This upload request closes after 60 seconds. " : ""),
          // Stay inside both the upload deadline and the signed lifetime.
          stop ? { signal: AbortSignal.timeout(60_000) } : {}
        );
        const result = JSON.parse(await text(join(folder, "signed.json"), 128 * 1024));
        return assertSignedEventExactly(template, result, owner);
      } catch (error) {
        // A refused, stale or incomplete hand-off ends this store attempt.
        stop?.abort();
        throw error;
      } finally {
        prompt.close();
        await rm(folder, { recursive: true, force: true });
      }
    },
  };
}

async function main() {
  const str = { type: "string" } as const;
  const { positionals, values: v } = parseArgs({
    allowPositionals: true,
    options: {
      checkout: str,
      limits: str,
      nodes: str,
      owner: str,
      source: str,
      stage: str,
      pin: str,
      key: str,
      output: str,
      previous: str,
      "previous-pin": str,
      "saved-separately": { type: "boolean" },
      "allow-loopback": { type: "boolean" },
    },
  });
  const [action] = positionals;
  if (!action || action === "help") {
    console.log(`Local snapshot trial. Use a private workspace outside Git.
  key      --key NEW_SECRET_FILE
  prepare  --source FOLDER --stage NEW_FOLDER --key FILE [--previous FOLDER --previous-pin DIGEST]
  store    --stage FOLDER --pin DIGEST --saved-separately [--limits FILE]
  check    --stage FOLDER --pin DIGEST
  restore  --stage FOLDER --pin DIGEST --key FILE --output NEW_FOLDER
  verify-checkout --checkout CLEAN_REPOSITORY --output RESTORED_FOLDER
All except key and verify-checkout require --nodes FILE and --owner PUBLIC_HEX.
Read docs/SNAPSHOTS.md before use. Local HTTP requires --allow-loopback.`);
    return;
  }
  if (positionals.length !== 1) throw new Error("arguments");
  if (action === "key" && v.key) {
    await writeFile(v.key, newInputKey() + "\n", { flag: "wx", mode: 0o600 });
    console.log("Recovery key exported. Keep it away from your receipts and staging area.");
    return;
  }
  if (action === "verify-checkout" && v.checkout && v.output) {
    await verifyCheckout(v.checkout, v.output, console.log);
    return;
  }
  if (!v.nodes || !v.stage || !v.owner || !/^[a-f0-9]{64}$/.test(v.owner)) throw new Error("configuration");
  const nodes = parsePoolNodes(await text(v.nodes, 8192), "direct");
  if (nodes.some((n) => new URL(n.origin).protocol !== "https:") && !v["allow-loopback"])
    throw new Error("development");
  const target = { nodes, owner: v.owner };
  if (action === "prepare" && v.source && v.key) {
    const source = await realpath(v.source);
    if ((await realpath(v.key)).startsWith(source + sep) || (await lstat(v.key)).nlink !== 1) {
      throw new Error("Keep the key outside the source tree.");
    }
    const key = await text(v.key, 128, true);
    parseInputKey(key).fill(0);
    if (!!v.previous !== !!v["previous-pin"]) throw new Error("previous version");
    const previous = v.previous ? { folder: v.previous, pin: v["previous-pin"]! } : undefined;
    const result = await prepare(v.source, v.stage, key, target, handoff(v.owner), previous);
    console.log("Save receipts.json and the following digest in two independent places. Keep your key separately.");
    console.log(result.pin);
    return;
  }
  if (!v.pin || !/^[a-f0-9]{64}$/.test(v.pin)) throw new Error("missing pin");
  if (action === "store" && v["saved-separately"]) {
    const limits = v.limits ? { limits: JSON.parse(await text(v.limits, 8192)) } : {};
    const stop = new AbortController();
    const count = await store(v.stage, v.pin, { ...target, ...limits, signal: stop.signal }, handoff(v.owner, stop));
    console.log("Verified %d encrypted objects including the inventory.", count);
  } else if (action === "check") {
    const results = await check(v.stage, v.pin, target);
    console.log(JSON.stringify(results));
    if (!results.every((r) => r.complete)) process.exitCode = 2;
  } else if (action === "restore" && v.key && v.output) {
    const count = await restore(v.stage, v.pin, await text(v.key, 128, true), v.output, target);
    console.log("Restored and verified %d files.", count);
  } else throw new Error("arguments");
}

main().catch(() => {
  console.error(
    "Snapshot operation stopped. Check the arguments, private file permissions, saved digest, key, destinations and available space. Keep the preceding version and any completed staging folder."
  );
  process.exitCode = 1;
});
