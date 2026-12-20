import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open, mkdtemp, readFile, rename, rm, writeFile, copyFile, readdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it, expect, vi } from "vitest";
import { check, prepare, restore, snapshotFetch, store, validatePaths } from "../src/native/snapshot.js";
import { localSource } from "../src/native/source.js";
import { parsePoolNodes } from "../src/core/pool.js";
import { newInputKey, sha256Hex } from "../src/core/crypto.js";
import type { SignerPort } from "../src/core/types.js";
import { finalizeEvent, getPublicKey } from "nostr-tools/pure";

// Simulate a full disk without consuming the host's remaining space.
const disk = vi.hoisted(() => ({ full: false, failLink: false }));
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return {
    ...fs,
    statfs: async (path: string) => (disk.full ? { bavail: 0, bsize: 4096 } : fs.statfs(path)),
    link: async (from: string, to: string) => {
      if (disk.failLink) throw Object.assign(new Error("no space left"), { code: "ENOSPC" });
      return fs.link(from, to);
    },
  };
});

it("hands fetch the exact bounded part without opening a Node Blob stream", async () => {
  const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
  const body = new Blob(["coded bytes"]);
  const stream = vi.spyOn(body, "stream");
  const url = "https://storage.example/upload";
  const headers = { "Content-Type": "application/octet-stream" };
  const init = { method: "PUT", headers, body };
  try {
    vi.stubGlobal("fetch", send);
    await snapshotFetch(url, init);
    expect(send).toHaveBeenCalledWith(url, { ...init, body: await body.arrayBuffer() });
    expect(stream).not.toHaveBeenCalled();
    await expect(snapshotFetch(url, { ...init, signal: AbortSignal.abort() })).rejects.toThrow();
    vi.spyOn(body, "size", "get").mockReturnValue(17 * 1024 ** 2);
    await expect(snapshotFetch(url, init)).rejects.toThrow("Invalid private snapshot");
    expect(send).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("rejects ambiguous and non-portable inventory paths", () => {
  for (const paths of [
    ["../out"],
    ["a/CON.txt"],
    ["/root"],
    ["a", "A"],
    ["a", "a/b"],
    ["a/b", "a"],
    ["a/b", "A/c"],
    ["a."],
    ["a\\b"],
    ["a//b"],
  ]) {
    expect(() => validatePaths(paths)).toThrow();
  }
  expect(() => validatePaths(["a/b", "a/c"])).not.toThrow();
});

it("restores two independent versions after a lost upload reply, rename and removal", async () => {
  const root = await mkdtemp(join(tmpdir(), "wildbloom-version-"));
  const path = (name: string) => join(root, name);
  const storeBytes = new Map<string, Blob>();
  const writes = new Map<string, number>();
  const synthetic = new Uint8Array(32).fill(42);
  const owner = getPublicKey(synthetic);
  const signer: SignerPort = { getPublicKey: async () => owner, signEvent: async (e) => finalizeEvent(e, synthetic) };
  const key = newInputKey();
  const nodes = parsePoolNodes([1, 2, 3, 4].map((n) => `https://n${n}.example site-${n}`).join("\n"), "direct");
  let loseReply = true;
  let lost = 0;
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (init?.method === "PUT") {
      const data = init.body as File;
      const sha256 = await sha256Hex(data);
      const id = url.origin + "/" + sha256;
      writes.set(id, (writes.get(id) ?? 0) + 1);
      storeBytes.set(id, data);
      if (loseReply) {
        loseReply = false;
        throw new Error("lost reply");
      }
      return Response.json({ url: id, sha256, size: data.size, type: data.type, uploaded: 1 }, { status: 201 });
    }
    if (Number(url.hostname[1]) <= lost) throw new Error("offline");
    const data = storeBytes.get(url.href);
    return data
      ? new Response(data, { headers: { "Content-Length": String(data.size) } })
      : new Response(null, { status: 404 });
  });
  const target = { owner, nodes, fetchImpl };
  try {
    const original = randomUUID();
    const src = path("files");
    await mkdir(path("files/sub"), { recursive: true });
    await writeFile(path("files/sub/keep"), original);
    await writeFile(path("files/edit"), "first");
    await writeFile(path("files/delete"), "old");
    const a = await prepare(src, path("one"), key, target, signer);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await readFile(path("one/receipts.json"), "utf8")).not.toContain(key);
    const limits = nodes.map(() => ({ maxBlobBytes: 1, availableBytes: 1 }));
    await expect(store(path("one"), a.pin, { ...target, limits }, signer)).rejects.toThrow("storage limit");
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(store(path("one"), a.pin, target, signer)).rejects.toThrow("Incomplete");
    expect(await store(path("one"), a.pin, target, signer)).toBe(4);
    expect(writes.size).toBe(16);
    expect([...writes.values()].every((n) => n === 1)).toBe(true);
    await rename(path("files/sub/keep"), path("files/sub/renamed"));
    await writeFile(path("files/edit"), "second");
    await rm(path("files/delete"));
    const b = await prepare(src, path("two"), key, target, signer, { folder: path("one"), pin: a.pin });
    expect(await store(path("two"), b.pin, target, signer)).toBe(3);
    expect(writes.size).toBe(24);
    const before = fetchImpl.mock.calls.length;
    await expect(check(path("two"), a.pin, target)).rejects.toThrow("digest");
    await expect(check(path("two"), b.pin, { ...target, nodes: nodes.slice(1) })).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(before);
    lost = 2;
    for (const [name, version] of [
      ["one", a],
      ["two", b],
    ] as const) {
      const clean = path("clean-" + name);
      await mkdir(clean);
      await copyFile(path(name + "/receipts.json"), join(clean, "receipts.json"));
      const checks = await check(clean, version.pin, target);
      expect(checks.every((r) => r.recoverable && !r.complete)).toBe(true);
      await expect(restore(clean, version.pin, newInputKey(), path("wrong"), target)).rejects.toThrow();
      await restore(clean, version.pin, key, path("restore-" + name), target);
    }
    expect(await readFile(path("restore-one/sub/keep"), "utf8")).toBe(original);
    expect(await readFile(path("restore-two/sub/renamed"), "utf8")).toBe(original);
    expect(await readFile(path("restore-one/edit"), "utf8")).toBe("first");
    expect(await readFile(path("restore-two/edit"), "utf8")).toBe("second");
    expect(await readFile(path("restore-one/delete"), "utf8")).toBe("old");
    expect(await readdir(path("restore-two"))).not.toContain("delete");
    await expect(restore(path("two"), b.pin, key, path("restore-one"), target)).rejects.toThrow();
    const filenames = await readdir(path("two"));
    await writeFile(path("two/" + filenames.find((f) => f !== "receipts.json")), "changed");
    const calls = fetchImpl.mock.calls.length;
    await expect(store(path("two"), b.pin, target, signer)).rejects.toThrow("changed");
    expect(fetchImpl.mock.calls.length).toBe(calls);
    lost = 3;
    await expect(restore(path("two"), b.pin, key, path("failed"), target)).rejects.toThrow();
    expect(await readdir(root)).not.toContain("failed");
    if (process.platform !== "win32") {
      await symlink(path("one"), path("files/link"));
      await expect(prepare(src, path("three"), key, target, signer)).rejects.toThrow();
    }
  } finally {
    disk.failLink = disk.full = false;
    await rm(root, { recursive: true, force: true });
  }
}, 120000);

it("rechecks after early and halfway interruptions, a full node and a mid-restore loss", async () => {
  const root = await mkdtemp(join(tmpdir(), "wildbloom-retry-"));
  const source = join(root, "files");
  const stage = join(root, "stage");
  const restored = join(root, "out");
  const recovery = newInputKey();
  const synthetic = new Uint8Array(32).fill(42);
  const owner = getPublicKey(synthetic);
  const signer: SignerPort = {
    getPublicKey: async () => owner,
    signEvent: async (template) => finalizeEvent(template, synthetic),
  };
  const nodes = parsePoolNodes([1, 2, 3, 4].map((n) => `https://n${n}.example site-${n}`).join("\n"), "direct");
  const saved = new Map<string, Blob>();
  const writes: string[] = [];
  const controller = new AbortController();
  let full = false;
  const fetchImpl: typeof fetch = async (url, options) => {
    if (options?.method === "PUT") {
      const blob = options.body as Blob;
      const sha256 = await sha256Hex(blob);
      const destination = new URL("/" + sha256, String(url)).href;
      if (full) return new Response(null, { status: 507 });
      saved.set(destination, blob);
      writes.push(destination);
      if (writes.length === 6) controller.abort();
      return Response.json(
        { url: destination, sha256, size: blob.size, type: blob.type, uploaded: 1 },
        { status: 201 }
      );
    }
    const data = saved.get(String(url));
    return data ? new Response(data) : new Response(null, { status: 404 });
  };
  const target = { nodes, owner, fetchImpl };
  try {
    await mkdir(source);
    await writeFile(join(source, "first"), "first");
    await writeFile(join(source, "second"), "second");
    disk.full = true;
    await expect(prepare(source, stage, recovery, target, signer)).rejects.toThrow("Insufficient working space");
    await expect(readdir(stage)).rejects.toMatchObject({ code: "ENOENT" });
    disk.full = false;
    const mutatingSigner: SignerPort = {
      ...signer,
      async signEvent(template) {
        await writeFile(join(source, "first"), "edited during preparation");
        return signer.signEvent(template);
      },
    };
    await expect(prepare(source, stage, recovery, target, mutatingSigner)).rejects.toThrow();
    await expect(readdir(stage)).rejects.toMatchObject({ code: "ENOENT" });
    const { pin } = await prepare(source, stage, recovery, target, signer);
    await expect(store(stage, pin, { ...target, signal: AbortSignal.abort() }, signer)).rejects.toThrow();
    expect(writes).toHaveLength(0);
    await expect(store(stage, pin, { ...target, signal: controller.signal }, signer)).rejects.toThrow();
    expect(writes).toHaveLength(6);
    full = true;
    await expect(store(stage, pin, target, signer)).rejects.toThrow("Incomplete");
    expect(writes).toHaveLength(6);
    full = false;
    expect(await store(stage, pin, target, signer)).toBe(3);
    expect(writes).toHaveLength(12);
    expect(new Set(writes).size).toBe(12);
    // Losing a needed piece after the inventory has been opened must
    // remove both the partial file and any earlier completed files.
    const previous = new Map(saved);
    for (const destination of writes.slice(4, 7)) saved.delete(destination);
    await expect(restore(stage, pin, recovery, restored, target)).rejects.toThrow();
    await expect(readdir(restored)).rejects.toMatchObject({ code: "ENOENT" });
    for (const [url, blob] of previous) saved.set(url, blob);
    disk.failLink = true;
    await expect(restore(stage, pin, recovery, restored, target)).rejects.toMatchObject({ code: "ENOSPC" });
    await expect(readdir(restored)).rejects.toMatchObject({ code: "ENOENT" });
    disk.failLink = false;
    // A crash might leave a partial directory. Neither reuse nor delete it.
    await mkdir(restored);
    await writeFile(join(restored, ".partial"), "interrupted");
    await expect(restore(stage, pin, recovery, restored, target)).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(join(restored, ".partial"), "utf8")).toBe("interrupted");
    const retry = join(root, "retry");
    await restore(stage, pin, recovery, retry, target);
    expect(await readFile(join(retry, "second"), "utf8")).toBe("second");
  } finally {
    disk.failLink = disk.full = false;
    await rm(root, { recursive: true, force: true });
  }
}, 120000);

it("preserves filesystem lengths and offsets past 4 GiB on a sparse 5 GiB file", async () => {
  const root = await mkdtemp(join(tmpdir(), "wildbloom-large-"));
  try {
    const path = join(root, "sparse");
    const size = 5 * 1024 ** 3;
    await writeFile(path, "", { flag: "wx", mode: 0o600 });
    // NTFS needs the sparse flag before extending the file. Otherwise the
    // first tail write can cause the full 5 GiB gap to be zero-filled.
    if (process.platform === "win32") execFileSync("fsutil.exe", ["sparse", "setflag", path], { timeout: 10_000 });
    const handle = await open(path, "r+");
    try {
      const { bytesWritten } = await handle.write(Uint8Array.of(21, 22, 23), 0, 3, size - 3);
      expect(bytesWritten).toBe(3);
    } finally {
      await handle.close();
    }
    const file = await localSource(path, size);
    expect(file.size).toBe(size);
    expect(await file.read(size - 3)).toEqual(Uint8Array.of(21, 22, 23));
    await expect(localSource(path, size - 1)).rejects.toThrow();
    await writeFile(path, "replaced");
    await expect(file.read(0)).rejects.toThrow("Source changed");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);
