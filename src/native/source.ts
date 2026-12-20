import { createHash } from "node:crypto";
import { lstat, open } from "node:fs/promises";
import type { Stats } from "node:fs";

export const PIECE = 32 * 1024 ** 2;

export interface LocalSource {
  size: number;
  read: (position: number) => Promise<Uint8Array<ArrayBuffer>>;
}

// Do not represent an entire large file as a Node Blob. The pinned runtime
// reports only 1 GiB for a 5 GiB openAsBlob source. The filesystem size and
// explicit byte offsets remain exact across the 4 GiB boundary.
export async function localSource(path: string, limit: number): Promise<LocalSource> {
  const original = await lstat(path);
  const { size } = original;
  if (!original.isFile() || !Number.isSafeInteger(size) || size > limit) {
    throw new Error("Expected a bounded regular file.");
  }
  function unchanged(current: Stats) {
    if (
      !current.isFile() ||
      current.size !== size ||
      current.ino !== original.ino ||
      current.dev !== original.dev ||
      current.mtimeMs !== original.mtimeMs ||
      current.ctimeMs !== original.ctimeMs
    ) {
      throw new Error("Source changed during preparation.");
    }
  }
  return {
    size,
    async read(position) {
      if (!Number.isSafeInteger(position) || position < 0 || position > size) {
        throw new Error("Invalid snapshot offset.");
      }
      unchanged(await lstat(path));
      const handle = await open(path, "r");
      try {
        unchanged(await handle.stat());
        const data = new Uint8Array(Math.min(PIECE, size - position));
        for (let offset = 0; offset < data.length; ) {
          const { bytesRead } = await handle.read(data, offset, data.length - offset, position + offset);
          if (!bytesRead) throw new Error("Short snapshot read.");
          offset += bytesRead;
        }
        unchanged(await handle.stat());
        return data;
      } finally {
        await handle.close();
      }
    },
  };
}

export async function sourceDigest(source: LocalSource, signal?: AbortSignal): Promise<string> {
  const hash = createHash("sha256");
  for (let offset = 0; offset < Math.max(1, source.size); offset += PIECE) {
    signal?.throwIfAborted();
    hash.update(await source.read(offset));
  }
  return hash.digest("hex");
}
