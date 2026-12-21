// Offline during builds. Explicit review downloads public artefacts without installing them.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const repo = "forgesworn/wildbloom-node";
const recordPath = "docs/node-previews.json";
const base = `https://github.com/${repo}/releases/tag/`;
const read = (path) => readFileSync(path, "utf8");
const [mode = "--check", mac, other, ...extra] = process.argv.slice(2);
const propose = mode === "--propose";
assert(["--check", "--verify", "--latest", "--propose"].includes(mode) && !extra.length);
assert(propose ? mac && other : !mac && !other, "Use --propose <signed Mac tag> <Windows/Linux tag>");
const previous = JSON.parse(read(recordPath));
const digest = (data) => createHash("sha256").update(data).digest("hex");
const gh = (...args) => {
  const result = spawnSync("gh", ["release", ...args, "--repo", repo], {
    timeout: 180000,
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(result.error?.message ?? result.stderr.toString());
  return result.stdout;
};
function version(tag) {
  assert.match(tag, /^v\d+\.\d+\.\d+-preview\.\d+$/);
  return tag.slice(1).split("-")[0];
}
function discover() {
  const releases = JSON.parse(gh("list", "--limit", "40", "--json", "tagName,isDraft,isPrerelease"));
  const candidates = {};
  for (const { tagName, isDraft, isPrerelease } of releases) {
    if (isDraft || !isPrerelease || !/^v\d+\.\d+\.\d+-preview\.\d+$/.test(tagName)) continue;
    const { assets } = JSON.parse(gh("view", tagName, "--json", "assets"));
    if (assets.some((a) => a.name === "macos-signing-evidence.json")) candidates.mac ??= tagName;
    if (assets.some((a) => a.name === "desktop-build-evidence.json")) candidates.other ??= tagName;
    if (candidates.mac && candidates.other) return candidates;
  }
  throw new Error("Could not find both platform previews with evidence. Review the release feed.");
}
const tags = propose ? { mac, other } : mode === "--latest" ? discover() : previous.tags;
const macVersion = version(tags.mac);
const otherVersion = version(tags.other);
const macFiles = ["aarch64", "x64"].map((arch) => `Wildbloom.Node_${macVersion}_${arch}-signed.dmg`);
const otherFiles = [
  `Wildbloom.Node-${otherVersion}-1.x86_64.rpm`,
  `Wildbloom.Node_${otherVersion}_amd64.deb`,
  `Wildbloom.Node_${otherVersion}_x64-setup.exe`,
  `Wildbloom.Node_${otherVersion}_x64_en-US.msi`,
];
function review(tag, names, evidenceFile) {
  const release = JSON.parse(gh("view", tag, "--json", "assets,isDraft,isPrerelease"));
  assert(!release.isDraft && release.isPrerelease);
  function download(name) {
    const asset = release.assets.find((item) => item.name === name);
    assert(asset && asset.size > 0 && asset.size < 128 * 1024 * 1024, name);
    const bytes = gh("download", tag, "-p", name, "-O", "-");
    assert.equal(bytes.length, asset.size);
    assert.equal("sha256:" + digest(bytes), asset.digest);
    return bytes;
  }
  const evidence = download(evidenceFile);
  const info = JSON.parse(evidence);
  assert.match(info.source_commit, /^[0-9a-f]{40}$/);
  const sums = download("SHA256SUMS").toString().trim().split(/\r?\n/);
  const files = {};
  for (const name of names) {
    const hash = digest(download(name));
    assert(
      sums.some(
        (line) => line.slice(0, 64) === hash && line.slice(64).trim().replace(/^\*/, "").replaceAll(" ", ".") === name
      ),
      name
    );
    if (evidenceFile === "macos-signing-evidence.json") {
      const signed = info.signing[name.includes("aarch64") ? "arm64" : "x86_64"];
      assert(signed.passed && signed.app.status === "Accepted" && signed.dmg.status === "Accepted");
      assert.equal(signed.version, version(tag));
      assert.equal(signed.source_commit, info.source_commit);
      assert.equal(signed.output_sha256, hash);
    } else {
      for (const os of ["Windows", "Linux"]) {
        assert.equal(info.checks[os + " x64"], "success");
        assert(info.limits.some((limit) => limit.startsWith(os + " packages unsigned")));
      }
    }
    files[name] = hash;
    console.log("Verified", name);
  }
  return { source: info.source_commit, evidence: digest(evidence), files };
}
let record = previous;
if (mode !== "--check") {
  record = {
    tags,
    mac: review(tags.mac, macFiles, "macos-signing-evidence.json"),
    other: review(tags.other, otherFiles, "desktop-build-evidence.json"),
  };
  if (!propose) {
    console.log(
      `To propose this record for review, run node scripts/node-previews.mjs --propose ${tags.mac} ${tags.other}`
    );
    assert.deepEqual(record, previous);
  }
}
for (const [platform, names] of [
  [record.mac, macFiles],
  [record.other, otherFiles],
]) {
  assert.match(platform.source, /^[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(platform.files).sort(), [...names].sort());
  for (const hash of [platform.evidence, ...Object.values(platform.files)]) assert.match(hash, /^[0-9a-f]{64}$/);
}
const links = [
  ["macOS", tags.mac, macVersion, "signed and notarised"],
  ["Windows and Linux", tags.other, otherVersion, "unsigned"],
];
const markdown = links.map(([os, tag, v, trust]) => `[${os} ${v} preview](${base}${tag}) (${trust})`).join(" and\n");
// Use the same reviewed file names as the release check. Keep all packages
// and their checksums accessible through the two release pages.
const installers = [
  ["Mac · Apple silicon", tags.mac, macFiles[0], "signed and notarised"],
  ["Mac · Intel", tags.mac, macFiles[1], "signed and notarised"],
  ["Windows · 64-bit", tags.other, otherFiles[2], "unsigned"],
  ["Ubuntu or Debian · 64-bit", tags.other, otherFiles[1], "unsigned"],
  ["Fedora · 64-bit", tags.other, otherFiles[0], "unsigned"],
];
const downloads = installers.map(([os, tag, name, trust]) =>
  `<a class="download-link" href="https://github.com/${repo}/releases/download/${tag}/${name}" rel="noreferrer"><span>${os} <small>${trust}</small></span><span aria-hidden="true">↓</span></a>`
);
const releases = links.map(([os, tag, v]) => `<a href="${base}${tag}" rel="noreferrer">${os} ${v} preview</a>`);
const html = [...downloads, `<p class="installer-notes">Release notes and checksums<br />${releases.join(" · ")}</p>`].join("\n");
const changes = [[recordPath, JSON.stringify(record, null, 2) + "\n"]];
for (const [file, content] of [
  ["README.md", markdown],
  ["index.html", html],
]) {
  const source = read(file);
  const marker = /<!-- node-previews -->[\s\S]*?<!-- end-node-previews -->/g;
  assert.equal(source.match(marker)?.length, 1);
  const next = source.replace(marker, `<!-- node-previews -->\n${content}\n<!-- end-node-previews -->`);
  if (propose) changes.push([file, next]);
  else assert(source === next, file + " has drifted from the reviewed Node previews");
}
if (propose) for (const [file, next] of changes) writeFileSync(file, next);
console.log("Node preview links match the release record.");
