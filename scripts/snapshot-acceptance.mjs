// The only Git checkout used here is an isolated synthetic build with no remote.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, open, readdir, stat, statfs, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { prepare, store, check, restore, verifyCheckout, snapshotFetch } from "../.native-dist/native/snapshot.js";
import { newInputKey } from "../.native-dist/core/crypto.js";
import { parsePoolNodes } from "../.native-dist/core/pool.js";
import { observeSnapshotMemory, snapshotSize } from "./snapshot-budget.mjs";

export async function acceptSnapshot(fixture) {
  const count = snapshotSize();
  const finish = observeSnapshotMemory();
  try {
    await run(fixture, count);
  } finally {
    console.log(JSON.stringify({ snapshotMemory: finish() }));
  }
}

async function run({ root, owner, signer, nodes, stop }, count) {
  const selected = parsePoolNodes(nodes.map((n, i) => n.origin + " site-" + i).join("\n"), "direct");
  const { bavail, bsize } = await statfs(root);
  assert.ok(bavail * bsize >= (count * 6 + 4096) * 1024 ** 2, "Insufficient space for disposable storage test");
  let uploadedBytes = 0;
  let retriedBytes = 0;
  const written = new Set();
  const target = {
    nodes: selected,
    owner,
    fetchImpl: async (url, options) => {
      if (options.method === "PUT") {
        const id = String(url) + ":" + options.headers["X-SHA-256"];
        if (written.has(id)) retriedBytes += options.body.size;
        written.add(id);
        uploadedBytes += options.body.size;
      }
      return snapshotFetch(url, options);
    },
  };
  const work = (name) => join(root, name);
  const key = newInputKey();
  for (const dir of ["source", "build", "saved"]) await mkdir(work(dir), { mode: 0o700 });
  const hash = createHash("sha256");
  const source = await open(work("source/input.bin"), "wx", 0o600);
  try {
    const data = Buffer.alloc(1024 ** 2);
    for (let i = 0; i < count; i++) {
      data.writeUInt32BE(i);
      hash.update(data);
      await source.writeFile(data);
    }
  } finally {
    await source.close();
  }
  const expected = hash.digest("hex");
  const manifest = {
    format: "wildbloom.files/1",
    files: [{ path: "input.bin", size: count * 1024 ** 2, sha256: expected }],
  };
  await writeFile(work("build/wildbloom-files.json"), JSON.stringify(manifest));
  await writeFile(
    work("build/build.mjs"),
    `import {statSync, writeFileSync} from "node:fs";
const n = statSync(process.argv[2]).size;
if (n !== ${count * 1024 ** 2}) throw new Error("size");
writeFileSync(process.argv[3], "export const bytes = " + n + ";\\n",{flag:"wx"});`
  );
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "commit.gpgSign=false",
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.invalid",
        ...args,
      ],
      { cwd: work("build"), stdio: "pipe" }
    );
  git("init", "--quiet");
  git("add", "wildbloom-files.json", "build.mjs");
  git("commit", "-qm", "Synthetic asset contract");
  git("clone", "--quiet", "--no-local", work("build"), work("checkout"));
  const start = Date.now();
  const plan = await prepare(work("source"), work("private"), key, target, signer);
  assert.equal(plan.pieces, Math.ceil(count / 32), "Every source piece must be staged before any request");
  let stageBytes = 0;
  for (const name of await readdir(work("private"))) stageBytes += (await stat(work("private/" + name))).size;
  await copyFile(work("private/receipts.json"), work("saved/receipts.json"));
  assert.equal(await store(work("private"), plan.pin, target, signer), plan.pieces + 1);
  assert.ok((await check(work("saved"), plan.pin, target)).every((r) => r.complete));
  await stop(nodes[0].child);
  await stop(nodes[1].child);
  assert.ok((await check(work("saved"), plan.pin, target)).every((r) => r.recoverable && !r.complete));
  assert.equal(await restore(work("saved"), plan.pin, key, work("restored"), target), 1);
  await verifyCheckout(work("checkout"), work("restored"), console.log);
  execFileSync(process.execPath, [work("checkout/build.mjs"), work("restored/input.bin"), work("built.mjs")]);
  const result = await import(pathToFileURL(work("built.mjs")).href);
  assert.equal(result.bytes, count * 1024 ** 2);
  await writeFile(work("restored/input.bin"), "mismatch");
  await assert.rejects(
    verifyCheckout(work("checkout"), work("restored"), () => {}),
    /mismatch/
  );
  assert.equal(retriedBytes, 0);
  assert.ok(uploadedBytes > count * 1024 ** 2);
  console.log(
    JSON.stringify({
      restoredSha256: expected,
      sourceMiB: count,
      pieces: plan.pieces,
      syntheticBuild: true,
      stageBytes,
      uploadedBytes,
      retriedBytes,
      clientPeakKiB: process.resourceUsage().maxRSS,
      elapsedMs: Date.now() - start,
    })
  );
}
