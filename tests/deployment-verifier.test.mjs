import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTENT_SECURITY_POLICY,
  DENIED_PERMISSION_FEATURES,
  GET_CONTENT_SECURITY_POLICY,
  GET_META_CONTENT_SECURITY_POLICY,
  GET_SECURITY_HEADERS,
  SEND_CONTENT_SECURITY_POLICY,
  SEND_META_CONTENT_SECURITY_POLICY,
  SEND_PERMISSIONS_POLICY,
  SEND_SECURITY_HEADERS,
  META_CONTENT_SECURITY_POLICY,
  PERMISSIONS_POLICY,
  SECURITY_HEADERS,
} from "../scripts/http-security.mjs";
import {
  assertHsts,
  assertSecurityHeaders,
  normaliseDeploymentOrigin,
  validateReleaseEvidence,
  verifyDeployment,
} from "../scripts/verify-deployment.mjs";

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function base32(bytes) {
  let result = "";
  let bits = 0;
  let accumulator = 0;
  for (const byte of bytes) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += BASE32[(accumulator >>> bits) & 31];
    }
  }
  return result;
}

function onionHostname() {
  const publicKey = new Uint8Array(32).fill(29);
  const version = new Uint8Array([3]);
  const prefix = new TextEncoder().encode(".onion checksum");
  const checksumInput = new Uint8Array(prefix.length + publicKey.length + 1);
  checksumInput.set(prefix);
  checksumInput.set(publicKey, prefix.length);
  checksumInput.set(version, prefix.length + publicKey.length);
  const address = new Uint8Array(35);
  address.set(publicKey);
  address.set(sha3_256(checksumInput).subarray(0, 2), 32);
  address.set(version, 34);
  return `${base32(address)}.onion`;
}

function releaseEvidence() {
  const files = [
    { path: "assets/app-abcdefgh.js", bytes: 3, sha256: sha256("app") },
    { path: "get.html", bytes: 3, sha256: sha256("get") },
    { path: "index.html", bytes: 5, sha256: sha256("index") },
    { path: "llms.txt", bytes: 5, sha256: sha256("guide") },
    { path: "send.html", bytes: 4, sha256: sha256("send") },
  ];
  return {
    format: "wildbloom-release-evidence-v2",
    sourceCommit: "ab".repeat(20),
    sourceTreeClean: true,
    packageLockSha256: "cd".repeat(32),
    buildToolchain: { node: "v24.19.0", npm: "11.17.0" },
    buildSha256: sha256(files.map((file) => `${file.sha256}  ${file.bytes}  ${file.path}\n`).join("")),
    files,
  };
}

function stubExactEdge({
  headContentLength,
  indexGetContentLength,
  guideBody = "guide",
  guideType = "text/plain; charset=utf-8",
  javascriptContentType = "application/javascript",
  missingAssetCacheControl = "no-store",
  omitIndexGetContentLength = false,
} = {}) {
  vi.stubGlobal("fetch", async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    let body;
    let cacheControl;
    let contentType;
    if (url.endsWith("/healthz")) {
      body = '{"status":"ok"}\n';
      cacheControl = "no-store";
      contentType = "application/json; charset=utf-8";
    } else if (url.endsWith("/assets/app-abcdefgh.js")) {
      body = "app";
      cacheControl = "public, max-age=31536000, immutable";
      contentType = javascriptContentType;
    } else if (url.includes("/assets/release-probe-")) {
      body = "index";
      cacheControl = missingAssetCacheControl;
      contentType = "text/html; charset=utf-8";
    } else if (url.endsWith("/llms.txt")) {
      body = guideBody;
      cacheControl = "no-store";
      contentType = guideType;
    } else if (url.endsWith("/get")) {
      body = "get";
      cacheControl = "no-store";
      contentType = "text/html; charset=utf-8";
    } else if (url.endsWith("/send")) {
      body = "send";
      cacheControl = "no-store";
      contentType = "text/html; charset=utf-8";
    } else {
      body = "index";
      cacheControl = "no-store";
      contentType = "text/html; charset=utf-8";
    }
    const headers = new Headers(url.endsWith("/send") ? SEND_SECURITY_HEADERS : url.endsWith("/get") ? GET_SECURITY_HEADERS : SECURITY_HEADERS);
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    headers.set("Cache-Control", cacheControl);
    headers.set("Content-Type", contentType);
    if (method !== "HEAD" && !(omitIndexGetContentLength && url.endsWith("/"))) {
      const contentLength = url.endsWith("/") && indexGetContentLength !== undefined
        ? indexGetContentLength
        : Buffer.byteLength(body);
      headers.set("Content-Length", String(contentLength));
    }
    if (method === "HEAD" && headContentLength !== undefined) {
      headers.set("Content-Length", String(headContentLength));
    }
    const response = new Response(method === "HEAD" ? null : body, { status: 200, headers });
    Object.defineProperty(response, "url", { value: url });
    return response;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("deployment origin validation", () => {
  it("accepts HTTPS and checksum-valid HTTP v3 onion origins", () => {
    const onion = onionHostname();
    expect(normaliseDeploymentOrigin("https://wildbloom.example/")).toBe("https://wildbloom.example");
    expect(normaliseDeploymentOrigin(`http://${onion}`)).toBe(`http://${onion}`);
  });

  it("rejects insecure, ambiguous and corrupted origins", () => {
    const onion = onionHostname();
    const corrupted = `${onion[0] === "a" ? "b" : "a"}${onion.slice(1)}`;
    expect(() => normaliseDeploymentOrigin("http://wildbloom.example")).toThrow(/requires HTTPS/u);
    expect(() => normaliseDeploymentOrigin("https://user:pass@wildbloom.example")).toThrow(/credentials/u);
    expect(() => normaliseDeploymentOrigin("https://wildbloom.example/app")).toThrow(/path/u);
    expect(() => normaliseDeploymentOrigin(`http://${corrupted}`)).toThrow(/checksum/u);
    expect(() => normaliseDeploymentOrigin(`https://${onion}`)).toThrow(/HTTP onion/u);
  });
});

describe("release evidence validation", () => {
  it("returns an immutable copy of exact, bounded evidence", () => {
    const evidence = releaseEvidence();
    const validated = validateReleaseEvidence(evidence);
    evidence.files[0].sha256 = "00".repeat(32);
    expect(validated.files[0].sha256).toBe(sha256("app"));
    expect(Object.isFrozen(validated)).toBe(true);
    expect(Object.isFrozen(validated.files)).toBe(true);
    expect(Object.isFrozen(validated.files[0])).toBe(true);
    expect(Object.isFrozen(validated.buildToolchain)).toBe(true);
  });

  it("rejects dirty, non-canonical, unsafe and inconsistent evidence", () => {
    expect(() => validateReleaseEvidence({ ...releaseEvidence(), sourceTreeClean: false })).toThrow(/clean source tree/u);
    expect(() => validateReleaseEvidence({ ...releaseEvidence(), files: [...releaseEvidence().files].reverse() })).toThrow(/canonical/u);
    expect(() => validateReleaseEvidence({
      ...releaseEvidence(),
      files: releaseEvidence().files.map((file) => ({ ...file, bytes: 33 * 1024 * 1024 })),
    })).toThrow(/excessive byte count/u);
    const inconsistent = releaseEvidence();
    inconsistent.files[0].sha256 = "00".repeat(32);
    expect(() => validateReleaseEvidence(inconsistent)).toThrow(/aggregate build hash/u);
    expect(() => validateReleaseEvidence({
      ...releaseEvidence(),
      buildToolchain: { node: "v25.0.0", npm: "11.17.0" },
    })).toThrow(/Node build version/u);
  });

  it("rejects invalid evidence before an imported caller can trigger a request", async () => {
    await expect(verifyDeployment(
      "http://127.0.0.1:1",
      { ...releaseEvidence(), sourceTreeClean: false },
      { allowLoopback: true },
    )).rejects.toThrow(/clean source tree/u);
  });
});

describe("deployed security-header validation", () => {
  it("fails closed for unused resource types, DOM injection sinks and browser capabilities", () => {
    for (const directive of [
      "default-src 'none'",
      "font-src 'none'",
      "frame-src 'none'",
      "manifest-src 'none'",
      "media-src 'self'",
      "trusted-types 'none'",
      "require-trusted-types-for 'script'",
    ]) {
      expect(CONTENT_SECURITY_POLICY).toContain(directive);
    }
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/'unsafe-(?:eval|inline)'/u);
    expect(DENIED_PERMISSION_FEATURES).toEqual([...DENIED_PERMISSION_FEATURES].sort());
    expect(new Set(DENIED_PERMISSION_FEATURES).size).toBe(DENIED_PERMISSION_FEATURES.length);
    for (const feature of [
      "attribution-reporting",
      "camera",
      "clipboard-read",
      "digital-credentials-get",
      "display-capture",
      "geolocation",
      "identity-credentials-get",
      "local-fonts",
      "microphone",
      "payment",
      "storage-access",
      "tools",
      "usb",
    ]) {
      expect(DENIED_PERMISSION_FEATURES).toContain(feature);
      expect(PERMISSIONS_POLICY).toContain(`${feature}=()`);
    }
  });

  it("keeps the static-document CSP aligned with the response policy", () => {
    const source = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const metaPolicy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/u.exec(source)?.[1];
    expect(metaPolicy).toBe(META_CONTENT_SECURITY_POLICY);
  });

  it("keeps the recipient page CSP aligned and limits wasm-unsafe-eval to it", () => {
    const source = readFileSync(new URL("../get.html", import.meta.url), "utf8");
    const metaPolicy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/u.exec(source)?.[1];
    expect(metaPolicy).toBe(GET_META_CONTENT_SECURITY_POLICY);
    expect(GET_CONTENT_SECURITY_POLICY).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(GET_CONTENT_SECURITY_POLICY.replace(" 'wasm-unsafe-eval'", "")).toBe(CONTENT_SECURITY_POLICY);
    expect(CONTENT_SECURITY_POLICY).not.toContain("wasm-unsafe-eval");
    expect(META_CONTENT_SECURITY_POLICY).not.toContain("wasm-unsafe-eval");
  });

  it("keeps the sender page CSP aligned and lets only it keep the screen on", () => {
    const source = readFileSync(new URL("../send.html", import.meta.url), "utf8");
    const metaPolicy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/u.exec(source)?.[1];
    expect(metaPolicy).toBe(SEND_META_CONTENT_SECURITY_POLICY);
    expect(SEND_CONTENT_SECURITY_POLICY).toBe(GET_CONTENT_SECURITY_POLICY);
    expect(SEND_PERMISSIONS_POLICY).toContain("screen-wake-lock=(self)");
    expect(SEND_PERMISSIONS_POLICY).not.toContain("screen-wake-lock=()");
    // Nothing else changes: swapping that one feature back gives the global policy exactly.
    expect(SEND_PERMISSIONS_POLICY.replace("screen-wake-lock=(self)", "screen-wake-lock=()")).toBe(PERMISSIONS_POLICY);
    expect(PERMISSIONS_POLICY).toContain("screen-wake-lock=()");
    expect(GET_SECURITY_HEADERS["Permissions-Policy"]).toBe(PERMISSIONS_POLICY);
  });

  it("publishes one exact canonical production origin", () => {
    const source = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    expect(source.match(/<link rel="canonical" href="https:\/\/wildbloom\.forgesworn\.dev\/" \/>/gu)).toHaveLength(1);
    expect(source.match(/<meta property="og:url" content="https:\/\/wildbloom\.forgesworn\.dev\/" \/>/gu)).toHaveLength(1);
  });

  it("requires the exact production policy and at least one year of HSTS", () => {
    const headers = new Headers(SECURITY_HEADERS);
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    expect(() => assertSecurityHeaders(headers, "test response")).not.toThrow();
    expect(() => assertHsts(headers)).not.toThrow();

    headers.set("Content-Security-Policy", `${SECURITY_HEADERS["Content-Security-Policy"]}; script-src https:`);
    expect(() => assertSecurityHeaders(headers, "test response")).toThrow(/Content-Security-Policy/u);
    headers.set("Content-Security-Policy", SECURITY_HEADERS["Content-Security-Policy"]);
    headers.set("Strict-Transport-Security", "max-age=300");
    expect(() => assertHsts(headers)).toThrow(/one year/u);
  });

  it("accepts standards-valid HEAD responses without Content-Length", async () => {
    stubExactEdge();
    await expect(verifyDeployment("https://wildbloom.example", releaseEvidence())).resolves.toMatchObject({
      origin: "https://wildbloom.example",
      sourceCommit: "ab".repeat(20),
    });
  });

  it("accepts an exact GET body when the edge omits Content-Length", async () => {
    stubExactEdge({ omitIndexGetContentLength: true });
    await expect(verifyDeployment("https://wildbloom.example", releaseEvidence())).resolves.toMatchObject({
      origin: "https://wildbloom.example",
    });
  });

  it("rejects an edge that lets a path outside the release under /assets/ be cached", async () => {
    stubExactEdge({ missingAssetCacheControl: "public, max-age=31536000, immutable" });
    await expect(verifyDeployment("https://wildbloom.example", releaseEvidence())).rejects.toThrow(
      "A path outside the release under /assets/ is cacheable.",
    );
  });

  it("still rejects a false GET Content-Length when one is supplied", async () => {
    stubExactEdge({ indexGetContentLength: 999 });
    await expect(verifyDeployment("https://wildbloom.example", releaseEvidence())).rejects.toThrow(/Content-Length/u);
  });

  it("still rejects a false HEAD Content-Length when one is supplied", async () => {
    stubExactEdge({ headContentLength: 999 });
    await expect(verifyDeployment("https://wildbloom.example", releaseEvidence())).rejects.toThrow(/Content-Length/u);
  });

  it("rejects an HTML fallback or different text at the public assistant URL", async () => {
    stubExactEdge({ guideType: "text/html; charset=utf-8" });
    await expect(verifyDeployment("https://wildbloom.example", releaseEvidence())).rejects.toThrow(/MIME type/u);
    stubExactEdge({ guideBody: "stale" });
    await expect(verifyDeployment("https://wildbloom.example", releaseEvidence())).rejects.toThrow(/Deployment AI guide/u);
  });

  it("rejects an unsafe JavaScript MIME type", async () => {
    stubExactEdge({ javascriptContentType: "text/plain; charset=utf-8" });
    await expect(verifyDeployment("https://wildbloom.example", releaseEvidence())).rejects.toThrow(/MIME type/u);
  });
});
