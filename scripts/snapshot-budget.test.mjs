import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { observeSnapshotMemory, snapshotSize } from "./snapshot-budget.mjs";

const files = vi.hoisted(() => new Map());
vi.mock("node:fs", () => ({
  readFileSync(path) {
    if (!files.has(path)) throw new Error("Missing cgroup file");
    return files.get(path);
  },
}));

const root = "/sys/fs/cgroup/";
beforeEach(() => {
  vi.stubGlobal("process", Object.create(process, { platform: { value: "linux" } }));
  vi.stubEnv("WILDBLOOM_SNAPSHOT_MIB", undefined);
  files.set("/proc/self/cgroup", "0::/\n");
  files.set(root + "cgroup.procs", `1\n${process.pid}\n`);
  files.set(root + "memory.max", "1073741824\n");
  files.set(root + "memory.swap.max", "0\n");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  files.clear();
});

it("requires the same external budget from the smallest case to 5 GiB", () => {
  expect(snapshotSize()).toBe(33);
  for (const size of [1, 33, 256, 1024, 5120]) {
    vi.stubEnv("WILDBLOOM_SNAPSHOT_MIB", String(size));
    expect(snapshotSize()).toBe(size);
  }
  vi.stubEnv("WILDBLOOM_SNAPSHOT_MIB", "5121");
  expect(snapshotSize).toThrow("Choose");
});

it.each([
  [root + "memory.max", "max"],
  [root + "memory.max", "1073741825"],
  [root + "memory.max", ""],
  [root + "memory.swap.max", "max"],
  [root + "memory.swap.max", "1"],
  [root + "cgroup.procs", String(process.pid) + "0"],
  ["/proc/self/cgroup", "0::/outside"],
])("refuses unsafe %s with value %s", (file, value) => {
  files.set(file, value);
  expect(snapshotSize).toThrow("isolated Linux cgroup");
});

it("refuses an unreadable swap limit", () => {
  files.delete(root + "memory.swap.max");
  expect(snapshotSize).toThrow("isolated Linux cgroup");
});

it("fails the run if the kernel killed a process in the group", () => {
  files.set(root + "memory.stat", "anon 1234\nfile 4567\n");
  files.set(root + "memory.events", "oom 1\noom_kill 1\n");
  const finish = observeSnapshotMemory();
  expect(finish).toThrow("Out-of-memory");
});
