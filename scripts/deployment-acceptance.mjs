import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { inspectProductionBuild, PRODUCTION_DOCUMENTS } from "./production-build.mjs";
import { collectReleaseEvidence } from "./release-evidence.mjs";
import {
  CONTENT_SECURITY_POLICY,
  GET_CONTENT_SECURITY_POLICY,
  DENIED_PERMISSION_FEATURES,
  PERMISSIONS_POLICY,
  SEND_CONTENT_SECURITY_POLICY,
  SEND_PERMISSIONS_POLICY,
} from "./http-security.mjs";

const HOST = "127.0.0.1";

function availablePort() {
  return new Promise((resolvePort, reject) => {
    const reservation = createServer();
    reservation.once("error", reject);
    reservation.listen(0, HOST, () => {
      const address = reservation.address();
      if (!address || typeof address === "string") {
        reservation.close();
        reject(new Error("Could not reserve a production port."));
        return;
      }
      reservation.close((error) => error ? reject(error) : resolvePort(address.port));
    });
  });
}

function exchange(port, { method = "GET", path = "/", host = "wildbloom.test", headers = {}, body } = {}) {
  return new Promise((resolveResponse, reject) => {
    const call = request({ hostname: HOST, port, method, path, headers: { Host: host, ...headers } }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolveResponse({
        status: response.statusCode,
        headers: response.headers,
        body: Buffer.concat(chunks),
      }));
    });
    call.once("error", reject);
    if (body) call.write(body);
    call.end();
  });
}

function rawExchange(port, payload) {
  return new Promise((resolveResponse, reject) => {
    const chunks = [];
    const socket = connect({ host: HOST, port });
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      socket.destroy();
      reject(new Error("Raw production-server exchange timed out."));
    }, 5_000);
    function finish() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const raw = Buffer.concat(chunks);
      const boundary = raw.indexOf("\r\n\r\n");
      expect(boundary >= 0, "Raw production-server response omitted its header boundary.");
      const lines = raw.subarray(0, boundary).toString("latin1").split("\r\n");
      const statusMatch = /^HTTP\/1\.1 ([0-9]{3}) /u.exec(lines.shift() ?? "");
      expect(statusMatch, "Raw production-server response omitted a valid status line.");
      const headers = {};
      for (const line of lines) {
        const separator = line.indexOf(":");
        expect(separator > 0, "Raw production-server response contained a malformed header.");
        const name = line.slice(0, separator).toLowerCase();
        expect(headers[name] === undefined, `Raw production-server response duplicated ${name}.`);
        headers[name] = line.slice(separator + 1).trim();
      }
      resolveResponse({
        status: Number(statusMatch[1]),
        headers,
        body: raw.subarray(boundary + 4),
      });
    }
    socket.once("connect", () => socket.write(payload, "latin1"));
    socket.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    socket.once("end", finish);
    socket.once("close", () => {
      if (chunks.length > 0) finish();
    });
    socket.once("error", (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
  });
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

function expectRejectedBuild(mutate, expected) {
  const temporary = mkdtempSync(join(tmpdir(), "wildbloom-build-boundary-"));
  const build = join(temporary, "dist");
  try {
    cpSync(resolve("dist"), build, { recursive: true });
    mutate(build);
    let message = "";
    try {
      inspectProductionBuild(build);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message.includes(expected), `Release evidence accepted a malformed build; expected ${JSON.stringify(expected)}, received ${JSON.stringify(message)}.`);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function expectReleaseEvidenceCli(evidence) {
  const temporary = mkdtempSync(join(tmpdir(), "wildbloom-release-evidence-"));
  const output = join(temporary, "evidence.json");
  try {
    const written = spawnSync(process.execPath, ["scripts/release-evidence.mjs", "--output", output], { encoding: "utf8" });
    expect(written.status === 0, `Release-evidence output failed: ${written.stderr}`);
    const parsed = JSON.parse(readFileSync(output, "utf8"));
    expect(parsed.buildSha256 === evidence.buildSha256, "Written release evidence did not describe the inspected build.");
    expect(parsed.sourceCommit === evidence.sourceCommit, "Written release evidence did not describe the current source commit.");
    expect(parsed.buildToolchain.node === process.version, "Written release evidence lost the exact Node build version.");
    expect(parsed.buildToolchain.npm === evidence.buildToolchain.npm, "Written release evidence lost the exact npm build version.");

    const overwrite = spawnSync(process.execPath, ["scripts/release-evidence.mjs", "--output", output], { encoding: "utf8" });
    expect(overwrite.status !== 0 && overwrite.stderr.includes("EEXIST"), "Release evidence silently overwrote an existing record.");
    const misspelt = spawnSync(process.execPath, ["scripts/release-evidence.mjs", "--require-cleen"], { encoding: "utf8" });
    expect(misspelt.status !== 0 && misspelt.stderr.includes("Unknown release-evidence argument"), "Release evidence ignored an unknown safety argument.");
    const publicOutput = spawnSync(process.execPath, ["scripts/release-evidence.mjs", "--output", "dist/evidence.json"], { encoding: "utf8" });
    expect(publicOutput.status !== 0 && publicOutput.stderr.includes("public build directory"), "Release evidence could be written into the public build.");
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function expectProductionServerCli() {
  const cases = [
    {
      args: ["--porrt", "8080"],
      expected: "Unknown production-server argument",
      label: "unknown argument",
    },
    {
      args: ["--port", "8080", "--port", "8081"],
      expected: "--port may be supplied only once",
      label: "duplicate argument",
    },
    {
      args: ["--host", "--port", "8080"],
      expected: "--host requires a value",
      label: "missing argument value",
    },
    {
      args: [],
      env: { WILDBLOOM_ALLOWED_HOSTS: "wildbloom.test/path" },
      expected: "Host allowlist contains an invalid hostname",
      label: "URL-shaped Host allowlist",
    },
  ];
  for (const testCase of cases) {
    const result = spawnSync(process.execPath, ["scripts/serve-production.mjs", ...testCase.args], {
      encoding: "utf8",
      env: { ...process.env, ...testCase.env },
      timeout: 10_000,
    });
    expect(
      result.status !== 0 && result.stderr.includes(testCase.expected),
      `Production server accepted ${testCase.label}: ${result.stderr}`,
    );
  }
}

function expectDeploymentVerificationCli(evidence, port) {
  const temporary = mkdtempSync(join(tmpdir(), "wildbloom-deployment-verification-"));
  const evidencePath = join(temporary, "release.json");
  const invalidEvidencePath = join(temporary, "invalid-release.json");
  const output = join(temporary, "verification.json");
  const command = [
    "scripts/verify-deployment.mjs",
    "--origin", `http://${HOST}:${port}`,
    "--evidence", evidencePath,
    "--allow-loopback",
  ];
  try {
    const cleanEvidence = { ...evidence, sourceTreeClean: true };
    writeFileSync(evidencePath, JSON.stringify(cleanEvidence));
    const verified = spawnSync(process.execPath, [...command, "--output", output], {
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(verified.status === 0, `Deployment verifier failed against exact production bytes: ${verified.stderr}`);
    const record = JSON.parse(readFileSync(output, "utf8"));
    expect(record.format === "wildbloom-deployment-verification-v2", "Deployment verifier emitted an unknown record format.");
    expect(record.origin === `http://${HOST}:${port}`, "Deployment verifier recorded a different origin.");
    expect(record.sourceCommit === evidence.sourceCommit, "Deployment verifier lost the source commit.");
    expect(record.buildSha256 === evidence.buildSha256, "Deployment verifier lost the aggregate build hash.");
    expect(record.buildToolchain.node === evidence.buildToolchain.node, "Deployment verifier lost the Node build version.");
    expect(record.buildToolchain.npm === evidence.buildToolchain.npm, "Deployment verifier lost the npm build version.");
    expect(!Number.isNaN(Date.parse(record.verifiedAt)), "Deployment verifier omitted its observation time.");

    const overwrite = spawnSync(process.execPath, [...command, "--output", output], {
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(overwrite.status !== 0 && overwrite.stderr.includes("EEXIST"), "Deployment verifier silently overwrote an existing record.");

    const publicOutput = join(process.cwd(), "dist", "deployment-verification.json");
    const publish = spawnSync(process.execPath, [...command, "--output", publicOutput], {
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(
      publish.status !== 0 && publish.stderr.includes("public build directory") && !existsSync(publicOutput),
      "Deployment verifier permitted its record to be published from the web root.",
    );

    const changedFile = { ...cleanEvidence.files[0], sha256: "00".repeat(32) };
    writeFileSync(invalidEvidencePath, JSON.stringify({
      ...cleanEvidence,
      files: [changedFile, ...cleanEvidence.files.slice(1)],
    }));
    const inconsistent = spawnSync(process.execPath, [
      "scripts/verify-deployment.mjs",
      "--origin", `http://${HOST}:${port}`,
      "--evidence", invalidEvidencePath,
      "--allow-loopback",
    ], { encoding: "utf8", timeout: 60_000 });
    expect(
      inconsistent.status !== 0 && inconsistent.stderr.includes("aggregate build hash is inconsistent"),
      "Deployment verifier accepted internally inconsistent release evidence.",
    );

    const insecure = spawnSync(process.execPath, [
      "scripts/verify-deployment.mjs",
      "--origin", "http://clearnet.example",
      "--evidence", evidencePath,
    ], { encoding: "utf8", timeout: 60_000 });
    expect(insecure.status !== 0 && insecure.stderr.includes("requires HTTPS"), "Deployment verifier accepted plaintext clearnet.");

    const unknown = spawnSync(process.execPath, ["scripts/verify-deployment.mjs", "--originn"], {
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(unknown.status !== 0 && unknown.stderr.includes("Unknown deployment-verification argument"), "Deployment verifier ignored an unknown safety argument.");
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

/**
 * `allowedPermissions` lists the Permissions-Policy features a path may use for
 * its own origin. Only /send has one, screen-wake-lock; every other feature,
 * and that one everywhere else, stays denied.
 */
function expectSecurityHeaders(response, label, expectedPolicy = CONTENT_SECURITY_POLICY, allowedPermissions = []) {
  const csp = response.headers["content-security-policy"] ?? "";
  expect(csp === expectedPolicy, `${label} changed the exact production CSP.`);
  for (const directive of [
    "default-src 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "font-src 'none'",
    "frame-src 'none'",
    "manifest-src 'none'",
    "media-src 'self'",
    expectedPolicy === CONTENT_SECURITY_POLICY ? "script-src 'self'" : "script-src 'self' 'wasm-unsafe-eval'",
    "connect-src 'self' https: wss:",
    "trusted-types 'none'",
    "require-trusted-types-for 'script'",
  ]) {
    expect(csp.includes(directive), `${label} omitted CSP directive: ${directive}`);
  }
  expect(!csp.includes("'unsafe-inline'") && !csp.includes("'unsafe-eval'"), `${label} weakened script/style execution policy.`);
  expect(
    csp.includes("'wasm-unsafe-eval'") === (expectedPolicy !== CONTENT_SECURITY_POLICY),
    `${label} has the wrong WebAssembly policy.`,
  );
  expect(response.headers["cross-origin-opener-policy"] === "same-origin", `${label} omitted the opener boundary.`);
  expect(response.headers["cross-origin-resource-policy"] === "same-origin", `${label} omitted the resource boundary.`);
  expect(response.headers["referrer-policy"] === "no-referrer", `${label} could leak referrers.`);
  expect(response.headers["x-content-type-options"] === "nosniff", `${label} permitted MIME sniffing.`);
  expect(response.headers["x-frame-options"] === "DENY", `${label} permitted framing.`);
  const permissions = response.headers["permissions-policy"] ?? "";
  const expectedPermissions = allowedPermissions.length === 0 ? PERMISSIONS_POLICY : SEND_PERMISSIONS_POLICY;
  expect(permissions === expectedPermissions, `${label} changed the exact production Permissions-Policy.`);
  for (const feature of DENIED_PERMISSION_FEATURES) {
    const expected = allowedPermissions.includes(feature) ? `${feature}=(self)` : `${feature}=()`;
    expect(permissions.includes(expected), `${label} did not set ${expected}.`);
  }
}

async function waitForServer(server, port) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Production server exited early with ${server.exitCode}.`);
    try {
      const response = await exchange(port, { path: "/healthz" });
      if (response.status === 200) return;
    } catch {
      // The server is still starting.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  throw new Error("Timed out waiting for the production server.");
}

function stopChild(child) {
  if (child.exitCode !== null) return Promise.resolve();
  return new Promise((resolveStop) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolveStop();
    }, 5_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolveStop();
    });
    child.kill("SIGTERM");
  });
}

const evidence = collectReleaseEvidence();
expectReleaseEvidenceCli(evidence);
expectProductionServerCli();
expectRejectedBuild(
  (build) => writeFileSync(join(build, "assets", "source.js.map"), "private source"),
  "not a supported hashed asset",
);
expectRejectedBuild(
  (build) => writeFileSync(join(build, "operator-notes.txt"), "must not be published"),
  "unexpected root entries",
);
const port = await availablePort();
const deploymentRoot = mkdtempSync(join(tmpdir(), "wildbloom-production-server-"));
cpSync(resolve("dist"), join(deploymentRoot, "dist"), { recursive: true });
const expectedFiles = new Map(evidence.files.map((file) => [file.path, readFileSync(resolve("dist", file.path))]));
const production = spawn(process.execPath, [resolve("scripts/serve-production.mjs"), "--host", HOST, "--port", String(port)], {
  cwd: deploymentRoot,
  env: { ...process.env, WILDBLOOM_ALLOWED_HOSTS: `wildbloom.test,${HOST}` },
  stdio: ["ignore", "pipe", "pipe"],
});
const productionOutput = [];
production.stdout.on("data", (chunk) => productionOutput.push(Buffer.from(chunk)));
production.stderr.on("data", (chunk) => productionOutput.push(Buffer.from(chunk)));

try {
  await waitForServer(production, port);

  const health = await exchange(port, { path: "/healthz" });
  expect(health.status === 200, "Health endpoint was not ready.");
  expect(health.body.equals(Buffer.from('{"status":"ok"}\n')), "Health endpoint returned unexpected bytes.");
  expect(health.headers["content-length"] === "16", "Health endpoint did not bound its response bytes.");
  expect(health.headers["cache-control"] === "no-store", "Health response was cacheable.");
  expectSecurityHeaders(health, "Health response");
  const healthHead = await exchange(port, { method: "HEAD", path: "/healthz" });
  expect(healthHead.status === 200 && healthHead.body.length === 0, "HEAD returned health response bytes.");
  expect(healthHead.headers["content-length"] === "16", "HEAD did not report the exact health length.");
  expectSecurityHeaders(healthHead, "HEAD health response");

  const index = await exchange(port);
  const expectedIndex = expectedFiles.get("index.html");
  expect(index.status === 200 && index.body.equals(expectedIndex), "Production root did not return exact built index bytes.");
  expect(index.headers["cache-control"] === "no-store", "Production HTML was cacheable.");
  expect(index.headers["content-length"] === String(expectedIndex.length), "Production HTML length was not exact.");
  expect(index.headers["content-type"] === "text/html; charset=utf-8", "Production HTML MIME type was not exact.");
  expectSecurityHeaders(index, "Production HTML");

  const indexHead = await exchange(port, { method: "HEAD" });
  expect(indexHead.status === 200 && indexHead.body.length === 0, "HEAD returned HTML response bytes.");
  expect(indexHead.headers["content-length"] === String(expectedIndex.length), "HEAD did not report the exact HTML length.");

  const recipientPage = await exchange(port, { path: "/get" });
  const expectedRecipient = expectedFiles.get("get.html");
  expect(recipientPage.status === 200 && recipientPage.body.equals(expectedRecipient), "Production /get did not return exact built recipient bytes.");
  expect(recipientPage.headers["cache-control"] === "no-store", "Recipient page was cacheable.");
  expect(recipientPage.headers["content-type"] === "text/html; charset=utf-8", "Recipient page MIME type was not exact.");
  expectSecurityHeaders(recipientPage, "Recipient page", GET_CONTENT_SECURITY_POLICY);
  const recipientSlash = await exchange(port, { path: "/get/" });
  expect(recipientSlash.status === 301 && recipientSlash.headers.location === "/get", "Production /get/ did not redirect to /get.");
  const recipientFile = await exchange(port, { path: "/get.html" });
  expect(recipientFile.status === 404, "Production exposed get.html by file name.");
  expect(!recipientPage.headers["permissions-policy"].includes("screen-wake-lock=(self)"), "The recipient page was allowed to keep the screen on.");

  const senderPage = await exchange(port, { path: "/send" });
  const expectedSender = expectedFiles.get("send.html");
  expect(senderPage.status === 200 && senderPage.body.equals(expectedSender), "Production /send did not return exact built sender bytes.");
  expect(senderPage.headers["cache-control"] === "no-store", "Sender page was cacheable.");
  expect(senderPage.headers["content-type"] === "text/html; charset=utf-8", "Sender page MIME type was not exact.");
  expectSecurityHeaders(senderPage, "Sender page", SEND_CONTENT_SECURITY_POLICY, ["screen-wake-lock"]);
  const senderHead = await exchange(port, { method: "HEAD", path: "/send" });
  expect(senderHead.status === 200 && senderHead.body.length === 0, "HEAD returned sender page bytes.");
  expect(senderHead.headers["content-length"] === String(expectedSender.length), "HEAD did not report the exact sender page length.");
  expectSecurityHeaders(senderHead, "HEAD sender page", SEND_CONTENT_SECURITY_POLICY, ["screen-wake-lock"]);
  const senderSlash = await exchange(port, { path: "/send/" });
  expect(senderSlash.status === 301 && senderSlash.headers.location === "/send", "Production /send/ did not redirect to /send.");
  const senderFile = await exchange(port, { path: "/send.html" });
  expect(senderFile.status === 404, "Production exposed send.html by file name.");
  const senderQuery = await exchange(port, { path: "/send?private-query-marker" });
  expect(senderQuery.status === 400, "Production /send accepted a query string.");

  for (const file of evidence.files.filter((item) => !PRODUCTION_DOCUMENTS.includes(item.path))) {
    const response = await exchange(port, { path: `/${file.path}` });
    expect(response.status === 200, `Hashed asset was not served: ${file.path}`);
    expect(response.headers["cache-control"] === "public, max-age=31536000, immutable", `Hashed asset was not immutable: ${file.path}`);
    expect(response.headers["content-length"] === String(file.bytes), `Hashed asset length drifted: ${file.path}`);
    expect(createHash("sha256").update(response.body).digest("hex") === file.sha256, `Served asset hash drifted: ${file.path}`);
    expectSecurityHeaders(response, `Hashed asset ${file.path}`);
    const head = await exchange(port, { method: "HEAD", path: `/${file.path}` });
    expect(head.status === 200 && head.body.length === 0, `HEAD returned asset bytes: ${file.path}`);
    expect(head.headers["content-length"] === String(file.bytes), `HEAD asset length drifted: ${file.path}`);
  }

  const films = evidence.files.filter((file) => file.path.endsWith(".mp4"));
  expect(films.length === 3 && ["practice", "setup", "wildbloom-a-files-way-home"].every(name =>
    films.some(file => file.path.startsWith(`assets/${name}-`))), "Unexpected public film selection.");
  const film = films[0];
  const filmBytes = expectedFiles.get(film.path);
  for (const [range, first, last] of [["bytes=0-1", 0, 1], ["bytes=-32", film.bytes - 32, film.bytes - 1], [`bytes=${film.bytes - 64}-`, film.bytes - 64, film.bytes - 1], [`bytes=8-${film.bytes + 10}`, 8, film.bytes - 1]]) {
    const partial = await exchange(port, { path: `/${film.path}`, headers: { Range: range } });
    expect(partial.status === 206 && partial.body.equals(filmBytes.subarray(first, last + 1)), `Film range returned wrong bytes: ${range}`);
    expect(partial.headers["content-range"] === `bytes ${first}-${last}/${film.bytes}`, "Film range bounds drifted.");
    expect(partial.headers["content-length"] === String(last - first + 1), "Film range length drifted.");
    expect(partial.headers["content-type"] === "video/mp4", "Film MIME type drifted.");
    expectSecurityHeaders(partial, "Film range");
  }
  for (const range of [`bytes=${film.bytes}-`, "bytes=8-2", "bytes=-0"]) {
    const invalid = await exchange(port, { path: `/${film.path}`, headers: { Range: range } });
    expect(invalid.status === 416 && invalid.headers["content-range"] === `bytes */${film.bytes}`, "Unsatisfiable film range was accepted.");
    expectSecurityHeaders(invalid, "Unsatisfiable film range");
  }
  for (const headers of [{ Range: "bytes=0-1,4-5" }, { Range: "bytes=bad" }, { Range: "bytes=0-1", "If-Range": '"unknown"' }]) {
    const full = await exchange(port, { path: `/${film.path}`, headers });
    expect(full.status === 200 && full.body.equals(filmBytes), "Ignored film range did not return the full snapshot.");
  }
  const filmHead = await exchange(port, { method: "HEAD", path: `/${film.path}`, headers: { Range: "bytes=0-1" } });
  expect(filmHead.status === 200 && filmHead.body.length === 0 && filmHead.headers["content-length"] === String(film.bytes), "HEAD incorrectly applied a film range.");

  writeFileSync(join(deploymentRoot, "dist", "index.html"), "tampered after startup");
  for (const file of evidence.files.filter((item) => item.path !== "index.html")) {
    rmSync(join(deploymentRoot, "dist", file.path));
  }
  writeFileSync(join(deploymentRoot, "dist", "assets", "injected-abcdefgh.js"), "injected after startup");
  for (const file of evidence.files) {
    const response = await exchange(port, { path: file.path === "index.html" ? "/" : file.path === "get.html" ? "/get" : file.path === "send.html" ? "/send" : `/${file.path}` });
    expect(response.status === 200 && response.body.equals(expectedFiles.get(file.path)), `Production server did not retain its startup snapshot: ${file.path}`);
    expect(createHash("sha256").update(response.body).digest("hex") === file.sha256, `Startup snapshot hash drifted: ${file.path}`);
  }
  const injected = await exchange(port, { path: "/assets/injected-abcdefgh.js" });
  expect(injected.status === 404, "Production server exposed an asset added after startup.");
  const snapshotHealth = await exchange(port, { path: "/healthz" });
  expect(snapshotHealth.status === 200, "Production server lost readiness after its underlying release directory changed.");

  const rejected = [
    { path: "/package.json", status: 404, label: "repository file" },
    { path: "/.git/config", status: 404, label: "Git metadata" },
    { path: "/assets/unhashed.js", status: 404, label: "unhashed asset" },
    { path: "/assets/source.js.map", status: 404, label: "source map" },
    { path: "/assets/%2e%2e/index.html", status: 400, label: "encoded traversal" },
    { path: "/assets/%5c..%5cindex.html", status: 400, label: "encoded backslash traversal" },
    { path: "/bad%zz", status: 400, label: "malformed encoding" },
    { path: "http://attacker.invalid/", status: 400, label: "absolute-form target" },
    { path: "/?private-query-marker", status: 400, label: "root query string" },
    { path: "/healthz?private-query-marker", status: 400, label: "health query string" },
    { path: `/${evidence.files.find((item) => !PRODUCTION_DOCUMENTS.includes(item.path)).path}?private-query-marker`, status: 400, label: "asset query string" },
  ];
  for (const probe of rejected) {
    const response = await exchange(port, { path: probe.path });
    expect(response.status === probe.status, `Production server accepted ${probe.label}; received ${response.status}.`);
    expect(response.headers["cache-control"] === "no-store", `Rejected ${probe.label} response was cacheable.`);
    expectSecurityHeaders(response, `Rejected ${probe.label}`);
  }
  const rejectedHead = await exchange(port, { method: "HEAD", path: "/?private-query-marker" });
  expect(rejectedHead.status === 400 && rejectedHead.body.length === 0, "Rejected HEAD returned body bytes.");
  expect(rejectedHead.headers["content-length"] === "12", "Rejected HEAD did not report its bounded error length.");
  expectSecurityHeaders(rejectedHead, "Rejected HEAD query string");

  const badHost = await exchange(port, { host: "attacker.invalid" });
  expect(badHost.status === 421, "Production server accepted an undeclared Host authority.");
  for (const deceptiveHost of ["attacker@wildbloom.test", "wildbloom.test/path", "wildbloom.test?ignored"]) {
    const deceptive = await exchange(port, { host: deceptiveHost });
    expect(deceptive.status === 421, `Production server accepted a deceptive Host authority: ${deceptiveHost}`);
  }
  const post = await exchange(port, { method: "POST", path: "/healthz", body: "not accepted" });
  expect(post.status === 405 && post.headers.allow === "GET, HEAD", "Production server accepted a request body or omitted its method boundary.");
  expect(post.headers.connection === "close", "Production server retained a rejected method connection.");
  for (const bodyProbe of [
    { headers: { "Content-Length": "19" }, body: "private-body-marker", label: "length-framed GET body" },
    { headers: { "Transfer-Encoding": "chunked" }, body: "private-body-marker", label: "chunked GET body" },
  ]) {
    const response = await exchange(port, { path: "/", ...bodyProbe });
    expect(response.status === 400 && response.body.equals(Buffer.from("Bad request\n")), `Production server accepted ${bodyProbe.label}.`);
    expect(response.headers.connection === "close", `Production server retained ${bodyProbe.label} connection.`);
    expectSecurityHeaders(response, `Rejected ${bodyProbe.label}`);
  }
  for (const expectationProbe of [
    {
      headers: { "Content-Length": "19", Expect: "100-continue" },
      body: "private-body-marker",
      label: "100-continue request",
    },
    {
      headers: { Expect: "private-expectation-marker" },
      label: "unsupported expectation",
    },
  ]) {
    const response = await exchange(port, { path: "/", ...expectationProbe });
    expect(response.status === 417 && response.body.equals(Buffer.from("Expectation failed\n")), `Production server accepted ${expectationProbe.label}.`);
    expect(response.headers.connection === "close", `Production server retained ${expectationProbe.label} connection.`);
    expectSecurityHeaders(response, `Rejected ${expectationProbe.label}`);
  }
  for (const parserProbe of [
    {
      label: "conflicting request framing",
      payload: [
        "GET / HTTP/1.1",
        "Host: wildbloom.test",
        "Content-Length: 4",
        "Transfer-Encoding: chunked",
        "X-Private-Probe: private-parser-marker",
        "",
        "0",
        "",
        "",
      ].join("\r\n"),
    },
    {
      label: "invalid request header bytes",
      payload: "GET / HTTP/1.1\r\nHost: wildbloom.test\r\nX-Private-Probe: private-parser-marker\x01\r\n\r\n",
    },
    {
      label: "oversized request headers",
      payload: `GET / HTTP/1.1\r\nHost: wildbloom.test\r\nX-Private-Probe: private-parser-marker${"x".repeat(16_384)}\r\n\r\n`,
    },
  ]) {
    const response = await rawExchange(port, parserProbe.payload);
    expect(response.status === 400 && response.body.equals(Buffer.from("Bad request\n")), `Production server accepted ${parserProbe.label}.`);
    expect(response.headers["cache-control"] === "no-store", `Rejected ${parserProbe.label} response was cacheable.`);
    expect(response.headers.connection === "close", `Production server retained ${parserProbe.label} connection.`);
    expect(response.headers["content-length"] === "12", `Rejected ${parserProbe.label} response was not length bounded.`);
    expectSecurityHeaders(response, `Rejected ${parserProbe.label}`);
  }

  await new Promise((resolveTurn) => setImmediate(resolveTurn));
  const observedOutput = Buffer.concat(productionOutput).toString("utf8");
  expect(
    !observedOutput.includes("private-query-marker")
      && !observedOutput.includes("private-body-marker")
      && !observedOutput.includes("private-expectation-marker")
      && !observedOutput.includes("private-parser-marker"),
    "Production server logged a private request marker.",
  );

  expectDeploymentVerificationCli(evidence, port);

  process.stdout.write(
    `Deployment acceptance passed: ${evidence.files.length} exact built files (${evidence.buildSha256}), pinned startup snapshot, strict immutable hashes, no-store HTML/health/errors, security headers, strict configuration, hostile host/method/path/query/body/parser rejection, no private request logging and independent release-evidence verification.\n`,
  );
} finally {
  await stopChild(production);
  rmSync(deploymentRoot, { recursive: true, force: true });
}
