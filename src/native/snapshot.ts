/** Local owner tools. Never import this Node entry in a browser bundle. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { link, lstat, mkdir, open, readdir, realpath, rm, statfs, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import {
  blobSlices,
  createEnvelopeEncoder,
  decryptPrivacyEnvelope,
  envelopeBytes,
  parseInputKey,
  sha256Hex,
} from "../core/crypto.js";
import { checkPool, fetchPool, preparePool, resolvePoolReceipt, signPool, uploadPool } from "../core/pool.js";
import type { PoolNode, PoolReceipt } from "../core/pool.js";
import type { SignerPort, SignedNostrEvent } from "../core/types.js";

import { localSource, PIECE, sourceDigest, type LocalSource } from "./source.js";

const MiB = 1024 ** 2;
const MAX_BYTES = 5 * 1024 * MiB;
const MAX_ITEMS = 1024;
const MAX_INDEX = 8 * MiB;
const INDEX = "wildbloom.snapshot/1";
const PRIVATE = { mode: 0o600, flag: "wx" };
const MEDIA = "application/octet-stream";
const HASH = /^[a-f0-9]{64}$/;
export interface Target {
  owner: string;
  nodes: PoolNode[];
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  /** Optional operator limits in node order, in bytes. No discovery or probing. */
  limits?: { maxBlobBytes: number; availableBytes: number }[];
}
interface Entry {
  path: string;
  size: number;
  sha256: string;
  pieces: SignedNostrEvent[];
}
interface Snapshot {
  format: typeof INDEX;
  files: Entry[];
}
interface Source {
  path: string;
  source: LocalSource;
}

function requireValid(ok: unknown, message = "Invalid private snapshot."): asserts ok {
  if (!ok) throw new Error(message);
}

/** A deliberately portable subset, rejecting aliases even on case-sensitive systems. */
export function validatePaths(paths: string[]): void {
  const seen = new Map<string, string>();
  const files = new Set<string>();
  requireValid(paths.length && paths.length <= MAX_ITEMS);
  for (const path of paths) {
    requireValid(typeof path === "string" && path.length <= 240 && !/[\r\n]/.test(path));
    const parts = path.split("/");
    let prefix = "";
    for (const component of parts) {
      requireValid(
        /^[A-Za-z0-9_-][A-Za-z0-9._ -]{0,99}$/.test(component) &&
          !/[. ]$/.test(component) &&
          !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(component),
        "Unsupported file or folder name."
      );
      prefix = prefix ? prefix + "/" + component : component;
      const lower = prefix.toLowerCase();
      requireValid(
        !files.has(lower) && (!seen.has(lower) || (seen.get(lower) === prefix && prefix !== path)),
        "File or folder name collision."
      );
      seen.set(lower, prefix);
    }
    files.add(path.toLowerCase());
  }
}

async function regular(path: string, limit: number): Promise<Blob> {
  const stat = await lstat(path);
  requireValid(stat.isFile() && stat.size <= limit, "Expected a bounded regular file.");
  const blob = await openAsBlob(path);
  requireValid(blob.size === stat.size, "Incomplete snapshot object.");
  return blob;
}

async function space(parent: string, required: number) {
  const { bavail, bsize } = await statfs(parent);
  requireValid(bavail * bsize >= required + 128 * MiB, "Insufficient working space.");
}

async function scan(root: string): Promise<Source[]> {
  requireValid((await lstat(root)).isDirectory());
  const result: Source[] = [];
  let remaining = MAX_BYTES;
  let pieces = 0;
  async function visit(relative: string) {
    const names = (await readdir(join(root, relative), { withFileTypes: true })).sort((a, b) =>
      a.name < b.name ? -1 : a.name === b.name ? 0 : 1
    );
    requireValid(names.length && names.length <= MAX_ITEMS, "Empty folders and oversized directories are unsupported.");
    for (const item of names) {
      const path = relative ? relative + "/" + item.name : item.name;
      validatePaths([path]);
      if (item.isDirectory()) await visit(path);
      else {
        requireValid(item.isFile(), "Links and special files are unsupported.");
        const source = await localSource(join(root, path), remaining);
        remaining -= source.size;
        pieces += Math.max(1, Math.ceil(source.size / PIECE));
        requireValid(pieces <= MAX_ITEMS, "Too many pieces.");
        result.push({ path, source });
      }
    }
  }
  await visit("");
  validatePaths(result.map((f) => f.path));
  return result;
}

function approved(event: SignedNostrEvent, target: Target, limit: number): PoolReceipt {
  const receipt = resolvePoolReceipt(JSON.stringify(event), "direct");
  const m = receipt.manifest;
  requireValid(event.pubkey === target.owner && m.required === 2 && m.total === 4 && m.payload.size <= limit);
  const nodes = m.parts.flatMap((p) => p.targets);
  requireValid(
    target.nodes.length === 4 &&
      nodes.length === 4 &&
      nodes.every((n) =>
        target.nodes.some(
          (a) => a.origin === n.origin && a.failure_group === n.failure_group && a.weight === n.weight && a.id === n.id
        )
      ),
    "Storage differs from the approved locations."
  );
  return receipt;
}

/** Verify a clean checkout and its public list independently of private storage.
 * A manifest never supplies a location or authority to a network operation. */
export async function verifyCheckout(checkout: string, restored: string, report: (stage: string) => void) {
  function git(...args: string[]) {
    return execFileSync("git", ["-C", checkout, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: MAX_INDEX,
      timeout: 30000,
    });
  }
  const revision = git("rev-parse", "--verify", "HEAD^{commit}").trim();
  requireValid(
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision) && !git("status", "--porcelain=v1", "--untracked-files=all"),
    "Expected clean checkout."
  );
  report("Clean checkout " + revision);
  const manifest = JSON.parse(git("show", revision + ":wildbloom-files.json"));
  requireValid(
    manifest.format === "wildbloom.files/1" &&
      Object.keys(manifest).sort().join() === "files,format" &&
      Array.isArray(manifest.files)
  );
  const rows = manifest.files as Array<Pick<Entry, "path" | "size" | "sha256">>;
  validatePaths(rows.map((f) => f.path));
  const expected = new Map<string, { size: number; sha256: string }>();
  for (const f of rows) {
    requireValid(
      Object.keys(f).sort().join() === "path,sha256,size" &&
        typeof f.sha256 === "string" &&
        HASH.test(f.sha256) &&
        Number.isSafeInteger(f.size) &&
        f.size >= 0 &&
        f.size <= MAX_BYTES
    );
    expected.set(f.path, f);
  }
  report("Manifest verified for " + rows.length + " files.");
  for (const file of await scan(restored)) {
    const match = expected.get(file.path);
    requireValid(
      match && match.size === file.source.size && match.sha256 === (await sourceDigest(file.source)),
      "Restored file mismatch."
    );
    expected.delete(file.path);
  }
  requireValid(
    !expected.size &&
      revision === git("rev-parse", "HEAD").trim() &&
      !git("status", "--porcelain=v1", "--untracked-files=all")
  );
  report("All restored lengths and digests verified.");
}

const maxIndexBytes = envelopeBytes("index.bin", MEDIA, MAX_INDEX);
const maxPieceBytes = envelopeBytes("piece.bin", MEDIA, PIECE);

// Node fetch also consumes Blob.stream() internally. Only a single coded
// part can be in flight, with its size fixed by the validated 2-of-4 layout.
export const snapshotFetch: typeof fetch = async (url, init) => {
  if (!(init?.body instanceof Blob)) return fetch(url, init);
  requireValid(init.method === "PUT" && init.body.size <= Math.ceil(maxPieceBytes / 2));
  init.signal?.throwIfAborted();
  const body = await init.body.arrayBuffer();
  requireValid(body.byteLength === init.body.size);
  return fetch(url, { ...init, body });
};

async function openIndex(blob: Blob, key: string, target: Target): Promise<Snapshot> {
  const file = await decryptPrivacyEnvelope(blob, key, target.signal);
  requireValid(file.name === "index.bin" && file.size <= MAX_INDEX);
  const inventory = JSON.parse(await file.text()) as Snapshot;
  requireValid(inventory.format === INDEX && Array.isArray(inventory.files) && inventory.files.length <= MAX_ITEMS);
  validatePaths(inventory.files.map((f) => f.path));
  let remaining = MAX_BYTES;
  let count = 0;
  for (const f of inventory.files) {
    requireValid(Number.isSafeInteger(f.size) && f.size >= 0 && f.size <= remaining && HASH.test(f.sha256));
    remaining -= f.size;
    requireValid(Array.isArray(f.pieces) && f.pieces.length === Math.max(1, Math.ceil(f.size / PIECE)));
    count += f.pieces.length;
    requireValid(count <= MAX_ITEMS);
    for (const event of f.pieces) approved(event, target, maxPieceBytes);
  }
  return inventory;
}

async function localBlob(folder: string, receipt: PoolReceipt) {
  const { size, sha256 } = receipt.manifest.payload;
  const blob = await regular(join(folder, sha256), size);
  requireValid(blob.size === size && (await sha256Hex(blob)) === sha256, "Staged bytes have changed.");
  return blob;
}

async function plan(folder: string, pin: string, target: Target) {
  const file = await regular(join(folder, "receipts.json"), MAX_INDEX);
  requireValid((await sha256Hex(file)) === pin, "Receipt list differs from the saved digest.");
  const { format, root, pieces } = JSON.parse(await file.text());
  requireValid(format === INDEX && Array.isArray(pieces) && pieces.length && pieces.length <= MAX_ITEMS);
  return {
    root: approved(root, target, maxIndexBytes),
    pieces: pieces.map((e) => approved(e, target, maxPieceBytes)),
  };
}

async function stage(folder: string, source: Blob, index: boolean, key: string, target: Target, signer: SignerPort) {
  const encoder = await createEnvelopeEncoder(
    source,
    { name: index ? "index.bin" : "piece.bin", type: MEDIA },
    { key, ...(target.signal ? { signal: target.signal } : {}) }
  );
  try {
    const chunks: BlobPart[] = [encoder.header];
    for (let part = await encoder.next(); part; part = await encoder.next()) chunks.push(part);
    const encrypted = new File(chunks, "private.wbenc");
    const pool = await preparePool(encrypted, "erasure", target.nodes, 2, 4, 1, "direct", target.signal);
    const receipt = await signPool(pool.manifest, signer, target.owner);
    await writeFile(join(folder, receipt.manifest.payload.sha256), blobSlices(encrypted, target.signal), PRIVATE);
    return receipt.event;
  } finally {
    encoder.dispose();
  }
}

/** No network. Keep the last completed staging folder until the successor is verified. */
export async function prepare(
  source: string,
  folder: string,
  key: string,
  target: Target,
  signer: SignerPort,
  previous?: { folder: string; pin: string }
) {
  parseInputKey(key).fill(0);
  requireValid(
    HASH.test(target.owner) && target.nodes.length === 4 && new Set(target.nodes.map((n) => n.failure_group)).size === 4
  );
  const sources = await scan(source);
  const parent = await realpath(dirname(folder));
  const root = await realpath(source);
  requireValid(parent !== root && !parent.startsWith(root + sep), "Keep staging outside the source folder.");
  const required = sources.reduce(
    (sum, f) => sum + f.source.size + Math.max(1, Math.ceil(f.source.size / PIECE)) * 2 * MiB,
    2 * MAX_INDEX + 2 * MiB
  );
  await space(parent, required);
  const reusable = new Map<string, Entry>();
  if (previous) {
    const old = await plan(previous.folder, previous.pin, target);
    const inventory = await openIndex(await localBlob(previous.folder, old.root), key, target);
    for (const f of inventory.files) reusable.set(f.sha256, f);
  }
  await mkdir(folder, { mode: 0o700 });
  try {
    const files: Entry[] = [];
    const unique = new Map<string, SignedNostrEvent>();
    for (const { path, source: input } of sources) {
      target.signal?.throwIfAborted();
      const priorDigest = previous ? await sourceDigest(input, target.signal) : undefined;
      const old = priorDigest && reusable.get(priorDigest);
      const sealedHash = createHash("sha256");
      const pieces: SignedNostrEvent[] = [];
      if (old && previous) {
        requireValid(old.size === input.size);
        for (const event of old.pieces) {
          const receipt = approved(event, target, maxPieceBytes);
          if (!unique.has(event.id)) {
            const data = await localBlob(previous.folder, receipt);
            await writeFile(join(folder, receipt.manifest.payload.sha256), blobSlices(data, target.signal), PRIVATE);
          }
          unique.set(event.id, event);
          pieces.push(event);
        }
      } else {
        for (let i = 0; i < Math.max(1, input.size); i += PIECE) {
          target.signal?.throwIfAborted();
          const bytes = await input.read(i);
          sealedHash.update(bytes);
          const event = await stage(folder, new Blob([bytes]), false, key, target, signer);
          unique.set(event.id, event);
          pieces.push(event);
        }
      }
      const sha256 = old ? old.sha256 : sealedHash.digest("hex");
      requireValid(!priorDigest || priorDigest === sha256, "Source changed during preparation.");
      requireValid(pieces.length === Math.max(1, Math.ceil(input.size / PIECE)));
      files.push({ path, size: input.size, sha256, pieces });
    }
    // Catch additions and removals as well as changed open files. Staging
    // belongs to this snapshot even if the source later changes.
    const reopened = await scan(source);
    requireValid(reopened.length === files.length, "Source directory changed.");
    for (const [i, f] of files.entries()) {
      const current = reopened[i]!;
      requireValid(
        f.path === current.path &&
          f.size === current.source.size &&
          f.sha256 === (await sourceDigest(current.source, target.signal)),
        "Source changed during preparation."
      );
    }
    const index = new Blob([JSON.stringify({ format: INDEX, files })]);
    requireValid(index.size <= MAX_INDEX);
    const root = await stage(folder, index, true, key, target, signer);
    const list = JSON.stringify({ format: INDEX, root, pieces: [...unique.values()] });
    requireValid(Buffer.byteLength(list) <= MAX_INDEX);
    await writeFile(join(folder, "receipts.json"), list, PRIVATE);
    return { pin: createHash("sha256").update(list).digest("hex"), rootId: root.id, pieces: unique.size };
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}

/** Re-read each target on retries. The inventory is written last. */
export async function store(folder: string, pin: string, target: Target, signer: SignerPort) {
  const { root, pieces } = await plan(folder, pin, target);
  const receipts = [...pieces, root];
  if (target.limits !== undefined) {
    const limits = target.limits;
    requireValid(Array.isArray(limits) && limits.length === target.nodes.length);
    // Exactly one part per approved location, with equal-sized parts. Allow
    // for every write on a cold store. No assumption about existing bytes.
    const sizes = receipts.map((r) => r.manifest.parts[0]!.size);
    const largest = Math.max(...sizes);
    const total = sizes.reduce((sum, size) => sum + size, 0);
    for (const limit of limits) {
      requireValid(
        Number.isSafeInteger(limit.maxBlobBytes) &&
          limit.maxBlobBytes >= largest &&
          Number.isSafeInteger(limit.availableBytes) &&
          limit.availableBytes >= total,
        "Declared storage limit is too small for the complete layout."
      );
    }
  }
  for (const receipt of receipts) {
    target.signal?.throwIfAborted();
    await localBlob(folder, receipt);
  }
  for (const receipt of receipts) {
    const file = new File([await localBlob(folder, receipt)], "private.wbenc");
    const prepared = await preparePool(file, "erasure", target.nodes, 2, 4, 1, "direct", target.signal);
    const report = await uploadPool(prepared, receipt, signer, target.owner, {
      ...(target.signal ? { signal: target.signal } : {}),
      fetchImpl: target.fetchImpl ?? snapshotFetch,
      timeoutMs: 300_000,
      authorisationLifetimeSeconds: 300,
    });
    requireValid(report.protected, "Incomplete storage. Keep the staged version and retry.");
  }
  return receipts.length;
}

export async function check(folder: string, pin: string, target: Target) {
  const { root, pieces } = await plan(folder, pin, target);
  const reports = [];
  for (const receipt of [root, ...pieces]) {
    const { verified, recoverable, protected: complete, observedAt } = await checkPool(receipt, target);
    reports.push({ verified, recoverable, complete, observedAt });
  }
  return reports;
}

/** A receipt list alone suffices locally. Recover the encrypted index from storage. */
export async function restore(folder: string, pin: string, key: string, destination: string, target: Target) {
  parseInputKey(key).fill(0);
  const { root, pieces } = await plan(folder, pin, target);
  const inventory = await openIndex(await fetchPool(root, target), key, target);
  const ids = new Set(inventory.files.flatMap((f) => f.pieces.map((e) => e.id)));
  requireValid(ids.size === pieces.length && pieces.every((p) => ids.delete(p.event.id)));
  await space(
    dirname(destination),
    inventory.files.reduce((n, f) => n + f.size, 0)
  );
  await mkdir(destination, { mode: 0o700 });
  try {
    for (const file of inventory.files) {
      const output = join(resolve(destination), file.path);
      await mkdir(dirname(output), { recursive: true, mode: 0o700 });
      // Reserve no final name until all the pieces and the whole-file
      // digest agree. A hard stop can leave only an identifiable work file
      // for the file in flight. Never replace an existing destination.
      const pending = join(destination, ".partial");
      const handle = await open(pending, "wx", 0o600);
      try {
        const hash = createHash("sha256");
        let bytes = 0;
        for (const event of file.pieces) {
          const receipt = approved(event, target, maxPieceBytes);
          const data = await decryptPrivacyEnvelope(await fetchPool(receipt, target), key, target.signal);
          requireValid(data.name === "piece.bin" && data.size === Math.min(PIECE, file.size - bytes));
          for await (const chunk of blobSlices(data, target.signal)) {
            await handle.writeFile(chunk);
            hash.update(chunk);
            bytes += chunk.length;
          }
        }
        requireValid(bytes === file.size && hash.digest("hex") === file.sha256);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await link(pending, output);
      await unlink(pending);
    }
    return inventory.files.length;
  } catch (error) {
    await rm(destination, { recursive: true, force: true });
    throw error;
  }
}
