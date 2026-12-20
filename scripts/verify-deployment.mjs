import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { GET_SECURITY_HEADERS, SECURITY_HEADERS, SEND_SECURITY_HEADERS } from "./http-security.mjs";
import { privateRecordOutput } from "./private-record.mjs";
import { PRODUCTION_DOCUMENTS } from "./production-build.mjs";
import { readReleaseEvidence, validateReleaseEvidence } from "./release-evidence-format.mjs";

const V3_ONION = /^([a-z2-7]{56})\.onion$/u;
const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const ONION_CHECKSUM_PREFIX = new TextEncoder().encode(".onion checksum");
const REQUEST_TIMEOUT_MS = 30_000;

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function decodeBase32(value) {
  let bits = 0;
  let accumulator = 0;
  const output = [];
  for (const character of value) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) throw new Error("Deployment origin has an invalid v3 onion address.");
    accumulator = (accumulator << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      output.push((accumulator >>> bits) & 0xff);
    }
  }
  if (bits !== 0 || output.length !== 35) throw new Error("Deployment origin has an invalid v3 onion address.");
  return new Uint8Array(output);
}

function assertV3Onion(hostname) {
  const match = V3_ONION.exec(hostname.toLowerCase());
  if (!match?.[1]) throw new Error("HTTP deployment verification accepts exact v3 onion origins only.");
  const decoded = decodeBase32(match[1]);
  const publicKey = decoded.subarray(0, 32);
  const checksum = decoded.subarray(32, 34);
  const version = decoded[34];
  expect(version === 3, "Deployment origin has an invalid v3 onion service version.");
  const checksumInput = new Uint8Array(ONION_CHECKSUM_PREFIX.length + publicKey.length + 1);
  checksumInput.set(ONION_CHECKSUM_PREFIX);
  checksumInput.set(publicKey, ONION_CHECKSUM_PREFIX.length);
  checksumInput[checksumInput.length - 1] = version;
  const expected = sha3_256(checksumInput).subarray(0, 2);
  expect(
    checksum[0] === expected[0] && checksum[1] === expected[1],
    "Deployment origin has an invalid v3 onion service checksum.",
  );
}

function isLoopback(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

export function normaliseDeploymentOrigin(value, { allowLoopback = false } = {}) {
  const origin = new URL(String(value).trim());
  expect(!origin.username && !origin.password, "Deployment origin must not contain credentials.");
  expect(origin.pathname === "/" && !origin.search && !origin.hash, "Deployment origin must not contain a path, query or fragment.");
  if (origin.protocol === "https:") {
    expect(!origin.hostname.endsWith(".onion"), "Verify onion services over their HTTP onion origin.");
  } else if (origin.protocol === "http:" && origin.hostname.endsWith(".onion")) {
    assertV3Onion(origin.hostname);
  } else if (!(allowLoopback && origin.protocol === "http:" && isLoopback(origin.hostname))) {
    throw new Error("Deployment verification requires HTTPS, an HTTP v3 onion origin, or explicit loopback testing.");
  }
  return origin.origin;
}

export { validateReleaseEvidence };

export function assertSecurityHeaders(headers, label, required = SECURITY_HEADERS) {
  for (const [name, expected] of Object.entries(required)) {
    expect(headers.get(name) === expected, `${label} changed required ${name}.`);
  }
}

export function assertHsts(headers) {
  const value = headers.get("Strict-Transport-Security") ?? "";
  const maximumAge = /(?:^|;)\s*max-age=([0-9]+)(?:;|$)/iu.exec(value)?.[1];
  expect(maximumAge !== undefined && Number(maximumAge) >= 31_536_000, "HTTPS deployment did not provide at least one year of HSTS.");
}

async function requestExact(url, {
  expectedBytes,
  expectedHash,
  expectedBody,
  expectedCacheControl,
  expectedContentType,
  requireContentLength = true,
  method = "GET",
  securityHeaders = SECURITY_HEADERS,
  label,
}) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException(`${label} timed out.`, "TimeoutError"));
  }, REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method,
      headers: { "Accept-Encoding": "identity", "Cache-Control": "no-cache" },
      redirect: "error",
      signal: controller.signal,
    });
    expect(response.ok, `${label} returned HTTP ${response.status}.`);
    expect(response.url === url, `${label} changed URL unexpectedly.`);
    expect(response.headers.get("Cache-Control") === expectedCacheControl, `${label} has an unexpected cache policy.`);
    const expectedContentTypes = Array.isArray(expectedContentType) ? expectedContentType : [expectedContentType];
    expect(expectedContentTypes.includes(response.headers.get("Content-Type")), `${label} has an unexpected MIME type.`);
    expect(response.headers.get("Content-Encoding") === null, `${label} ignored the identity encoding probe.`);
    const contentLength = response.headers.get("Content-Length");
    if (requireContentLength || contentLength !== null) {
      expect(contentLength === String(expectedBytes), `${label} has an unexpected Content-Length.`);
    }
    assertSecurityHeaders(response.headers, label, securityHeaders);
    if (url.startsWith("https://")) assertHsts(response.headers);
    if (method === "HEAD") {
      expect(response.body === null, `${label} returned a body for HEAD.`);
      return { headers: response.headers };
    }
    expect(response.body !== null, `${label} has no readable body.`);
    const reader = response.body.getReader();
    const hasher = createHash("sha256");
    const chunks = expectedBody === undefined ? null : [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      received += value.byteLength;
      if (received > expectedBytes) {
        await reader.cancel("deployment response exceeded release evidence");
        throw new Error(`${label} returned more bytes than release evidence permits.`);
      }
      hasher.update(value);
      chunks?.push(value);
    }
    expect(received === expectedBytes, `${label} returned ${received} bytes instead of ${expectedBytes}.`);
    const hash = hasher.digest("hex");
    if (expectedHash !== undefined) expect(hash === expectedHash, `${label} does not match the release SHA-256.`);
    if (expectedBody !== undefined) {
      const body = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
      expect(body.equals(expectedBody), `${label} returned unexpected body bytes.`);
    }
    return { headers: response.headers, hash };
  } catch (error) {
    if (timedOut) throw new Error(`${label} timed out.`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyDeployment(originInput, evidence, options = {}) {
  const origin = normaliseDeploymentOrigin(originInput, options);
  const validatedEvidence = validateReleaseEvidence(evidence);
  const index = validatedEvidence.files.find((file) => file.path === "index.html");
  expect(index, "Release evidence does not contain index.html.");
  await requestExact(`${origin}/healthz`, {
    expectedBytes: 16,
    expectedBody: Buffer.from('{"status":"ok"}\n'),
    expectedCacheControl: "no-store",
    expectedContentType: "application/json; charset=utf-8",
    requireContentLength: false,
    label: "Deployment health response",
  });

  await requestExact(`${origin}/`, {
    expectedBytes: index.bytes,
    expectedHash: index.sha256,
    expectedCacheControl: "no-store",
    expectedContentType: "text/html; charset=utf-8",
    requireContentLength: false,
    label: "Deployment index",
  });
  await requestExact(`${origin}/`, {
    expectedBytes: index.bytes,
    expectedCacheControl: "no-store",
    expectedContentType: "text/html; charset=utf-8",
    requireContentLength: false,
    method: "HEAD",
    label: "Deployment index HEAD",
  });

  const guide = validatedEvidence.files.find((file) => file.path === "llms.txt");
  expect(guide, "Release evidence does not contain llms.txt.");
  const guideRequest = {
    expectedBytes: guide.bytes,
    expectedCacheControl: "no-store",
    expectedContentType: "text/plain; charset=utf-8",
    requireContentLength: false,
  };
  await requestExact(`${origin}/llms.txt`, { ...guideRequest, expectedHash: guide.sha256, label: "Deployment AI guide" });
  await requestExact(`${origin}/llms.txt`, { ...guideRequest, method: "HEAD", label: "Deployment AI guide HEAD" });

  // The pairing pages are the only documents with their own policy ('wasm-unsafe-eval'), and /send alone may keep the screen on.
  const recipient = validatedEvidence.files.find((file) => file.path === "get.html");
  expect(recipient, "Release evidence does not contain get.html.");
  const recipientRequest = {
    expectedBytes: recipient.bytes,
    expectedCacheControl: "no-store",
    expectedContentType: "text/html; charset=utf-8",
    requireContentLength: false,
    securityHeaders: GET_SECURITY_HEADERS,
  };
  await requestExact(`${origin}/get`, { ...recipientRequest, expectedHash: recipient.sha256, label: "Deployment recipient page" });
  await requestExact(`${origin}/get`, { ...recipientRequest, method: "HEAD", label: "Deployment recipient page HEAD" });

  const sender = validatedEvidence.files.find((file) => file.path === "send.html");
  expect(sender, "Release evidence does not contain send.html.");
  const senderRequest = {
    expectedBytes: sender.bytes,
    expectedCacheControl: "no-store",
    expectedContentType: "text/html; charset=utf-8",
    requireContentLength: false,
    securityHeaders: SEND_SECURITY_HEADERS,
  };
  await requestExact(`${origin}/send`, { ...senderRequest, expectedHash: sender.sha256, label: "Deployment sender page" });
  await requestExact(`${origin}/send`, { ...senderRequest, method: "HEAD", label: "Deployment sender page HEAD" });

  for (const file of validatedEvidence.files.filter((item) => !PRODUCTION_DOCUMENTS.includes(item.path))) {
    const contentType = file.path.endsWith(".mp4") ? "video/mp4"
      : file.path.endsWith(".png") ? "image/png"
        : file.path.endsWith(".css") ? "text/css; charset=utf-8"
          : file.path.endsWith(".wasm") ? "application/wasm"
          : ["text/javascript; charset=utf-8", "application/javascript"];
    await requestExact(`${origin}/${file.path}`, {
      expectedBytes: file.bytes,
      expectedHash: file.sha256,
      expectedCacheControl: "public, max-age=31536000, immutable",
      expectedContentType: contentType,
      label: `Deployment asset ${file.path}`,
    });
    await requestExact(`${origin}/${file.path}`, {
      expectedBytes: file.bytes,
      expectedCacheControl: "public, max-age=31536000, immutable",
      expectedContentType: contentType,
      requireContentLength: false,
      method: "HEAD",
      label: `Deployment asset HEAD ${file.path}`,
    });
  }

  // A path under /assets/ that this release does not contain gets the
  // index.html fallback. It must not be cacheable, or an edge that asked for a
  // new chunk before it arrived keeps serving HTML in its place for a year.
  const missingAsset = `${origin}/assets/release-probe-${randomBytes(8).toString("hex")}.js`;
  const missing = await fetch(missingAsset, {
    method: "HEAD",
    headers: { "Cache-Control": "no-cache" },
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  expect(missing.headers.get("Cache-Control") === "no-store", "A path outside the release under /assets/ is cacheable.");

  return {
    format: "wildbloom-deployment-verification-v2",
    verifiedAt: new Date().toISOString(),
    origin,
    sourceCommit: validatedEvidence.sourceCommit,
    packageLockSha256: validatedEvidence.packageLockSha256,
    buildToolchain: validatedEvidence.buildToolchain,
    buildSha256: validatedEvidence.buildSha256,
    files: validatedEvidence.files,
  };
}

function argumentsFrom(argv) {
  let origin;
  let evidence;
  let output;
  let allowLoopback = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--allow-loopback") {
      expect(!allowLoopback, "--allow-loopback may be supplied only once.");
      allowLoopback = true;
      continue;
    }
    if (["--origin", "--evidence", "--output"].includes(argument)) {
      const value = argv[index + 1];
      expect(value && !value.startsWith("--"), `${argument} requires a value.`);
      if (argument === "--origin") {
        expect(origin === undefined, "--origin may be supplied only once.");
        origin = value;
      } else if (argument === "--evidence") {
        expect(evidence === undefined, "--evidence may be supplied only once.");
        evidence = value;
      } else {
        expect(output === undefined, "--output may be supplied only once.");
        output = value;
      }
      index += 1;
      continue;
    }
    throw new Error(`Unknown deployment-verification argument: ${argument}`);
  }
  expect(origin !== undefined, "--origin is required.");
  expect(evidence !== undefined, "--evidence is required.");
  return { origin, evidence, output, allowLoopback };
}

async function run() {
  const options = argumentsFrom(process.argv.slice(2));
  const evidence = readReleaseEvidence(options.evidence);
  const output = options.output === undefined
    ? undefined
    : privateRecordOutput(options.output, "Deployment verification");
  const verified = await verifyDeployment(options.origin, evidence, { allowLoopback: options.allowLoopback });
  const payload = `${JSON.stringify(verified, null, 2)}\n`;
  if (options.output === undefined) {
    process.stdout.write(payload);
    return;
  }
  writeFileSync(output, payload, { encoding: "utf8", flag: "wx", mode: 0o600 });
  process.stdout.write(`Wrote deployment verification to ${output}\n`);
}

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
if (entry === resolve(fileURLToPath(import.meta.url))) {
  run().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
