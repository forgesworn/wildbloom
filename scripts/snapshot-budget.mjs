import { readFileSync } from "node:fs";

const cgroup = (file) => readFileSync(`/sys/fs/cgroup/${file}`, "utf8").trim();
const GiB = 1024 ** 3;

// The VM heap limit omits Blob storage, other native allocations and the
// daemons. Require a real limit on the whole job, including direct invocations.
export function snapshotSize() {
  const size = process.env.WILDBLOOM_SNAPSHOT_MIB ?? "33";
  if (!["1", "33", "256", "1024", "5120"].includes(size)) {
    throw new Error("Choose 1, 33, 256, 1024 or 5120 MiB.");
  }
  let bounded = false;
  try {
    const limit = Number(cgroup("memory.max"));
    bounded = process.platform === "linux" &&
      readFileSync("/proc/self/cgroup", "utf8").trim() === "0::/" &&
      cgroup("cgroup.procs").split("\n").includes(String(process.pid)) &&
      Number.isSafeInteger(limit) && limit > 0 && limit <= GiB &&
      cgroup("memory.swap.max") === "0";
  } catch {
    // An unreadable limit provides no assurance.
  }
  if (!bounded) {
    throw new Error("Snapshot acceptance requires an isolated Linux cgroup v2 with at most 1 GiB and no swap. See docs/SNAPSHOTS.md.");
  }
  return Number(size);
}

// Only the kernel enforces the limit. Sampling distinguishes live anonymous
// memory from the file cache charged to the same cgroup during the exercise.
export function observeSnapshotMemory() {
  const peaks = { rss: 0, heapUsed: 0, external: 0, arrayBuffers: 0, groupAnon: 0 };
  function sample() {
    const usage = process.memoryUsage();
    const anon = Number(/^anon (\d+)$/m.exec(cgroup("memory.stat"))[1]);
    for (const [field, bytes] of Object.entries({ ...usage, groupAnon: anon })) {
      if (Object.hasOwn(peaks, field)) peaks[field] = Math.max(peaks[field], bytes);
    }
  }
  sample();
  const timer = setInterval(sample, 100).unref();
  return () => {
    clearInterval(timer);
    sample();
    const events = cgroup("memory.events");
    if (!/^oom 0$/m.test(events) || !/^oom_kill 0$/m.test(events)) {
      throw new Error("Out-of-memory event in the snapshot test group.");
    }
    return {
      limitBytes: Number(cgroup("memory.max")),
      peakIncludingCacheBytes: Number(cgroup("memory.peak")),
      sampledPeakBytes: peaks,
    };
  };
}

if (import.meta.main) snapshotSize();
