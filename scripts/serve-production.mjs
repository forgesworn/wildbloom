import { createServer } from "node:http";
import { extname, resolve } from "node:path";
import { GET_SECURITY_HEADERS, SECURITY_HEADERS, SEND_SECURITY_HEADERS } from "./http-security.mjs";
import { isProductionAssetPath, isProductionDocumentPath, loadProductionBuild } from "./production-build.mjs";

const args = process.argv.slice(2);
function argumentsFrom(argv) {
  const values = { host: "127.0.0.1", port: "8080" };
  const seen = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument !== "--host" && argument !== "--port") {
      throw new Error("Unknown production-server argument.");
    }
    if (seen.has(argument)) throw new Error(`${argument} may be supplied only once.`);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`${argument} requires a value.`);
    seen.add(argument);
    values[argument.slice(2)] = value;
    index += 1;
  }
  return values;
}

// The two standalone pairing pages: their route, their built file and their response headers.
const PAIRING_PAGES = new Map([["/get", "get.html"], ["/send", "send.html"]]);
const PAIRING_FILES = new Set(PAIRING_PAGES.values());
const PAGE_HEADERS = new Map([["get.html", GET_SECURITY_HEADERS], ["send.html", SEND_SECURITY_HEADERS]]);

const options = argumentsFrom(args);
const host = options.host;
if (host.length > 253 || /[\s/?#@\\]/u.test(host)) throw new Error("Production bind host is invalid.");
if (!/^[0-9]{1,5}$/u.test(options.port)) throw new Error("Production port must be between 1 and 65535.");
const port = Number(options.port);
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("Production port must be between 1 and 65535.");
const root = resolve(process.cwd(), "dist");
const productionFiles = new Map(loadProductionBuild(root).map((file) => [file.path, file]));

function normaliseAllowedHost(value) {
  const raw = value.trim().toLowerCase();
  if (!raw || /[\s/?#@\\]/u.test(raw)) throw new Error("Production Host allowlist contains an invalid hostname.");
  const authority = raw.includes(":") && !raw.startsWith("[") ? `[${raw}]` : raw;
  let parsed;
  try {
    parsed = new URL(`http://${authority}`);
  } catch {
    throw new Error("Production Host allowlist contains an invalid hostname.");
  }
  if (parsed.username || parsed.password || parsed.port || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error("Production Host allowlist accepts hostnames only, without ports or URL syntax.");
  }
  return parsed.hostname.toLowerCase();
}

const allowedHosts = new Set((process.env.WILDBLOOM_ALLOWED_HOSTS ?? `localhost,127.0.0.1,${host}`)
  .split(",").map(normaliseAllowedHost));
if (allowedHosts.size === 0) throw new Error("Production Host allowlist must name at least one hostname.");

const contentTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".txt", "text/plain; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mp4", "video/mp4"],
  [".png", "image/png"],
  [".wasm", "application/wasm"],
]);

function hostAllowed(request) {
  const authority = request.headers.host;
  if (!authority) return false;
  try {
    const parsed = new URL(`http://${authority}`);
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return false;
    return allowedHosts.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function respond(response, status, headers, body = "") {
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    "Cache-Control": "no-store",
    "Content-Length": String(Buffer.byteLength(body)),
    ...headers,
  });
  response.end(response.req.method === "HEAD" ? undefined : body);
}

function hasRequestBody(request) {
  if (request.headers["transfer-encoding"] !== undefined) return true;
  const contentLength = request.headers["content-length"];
  return contentLength !== undefined && contentLength !== "0";
}

const server = createServer({
  connectionsCheckingInterval: 1_000,
  headersTimeout: 10_000,
  insecureHTTPParser: false,
  keepAliveTimeout: 5_000,
  maxHeaderSize: 16_384,
  rejectNonStandardBodyWrites: true,
  requestTimeout: 10_000,
  requireHostHeader: true,
}, (request, response) => {
  if (!hostAllowed(request)) {
    respond(response, 421, { "Content-Type": "text/plain; charset=utf-8" }, "Misdirected request\n");
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    request.resume();
    respond(response, 405, { Allow: "GET, HEAD", Connection: "close", "Content-Type": "text/plain; charset=utf-8" }, "Method not allowed\n");
    return;
  }
  if (hasRequestBody(request)) {
    request.resume();
    respond(response, 400, { Connection: "close", "Content-Type": "text/plain; charset=utf-8" }, "Bad request\n");
    return;
  }
  const target = request.url ?? "";
  const rawPath = target;
  if (
    !target.startsWith("/")
    || target.startsWith("//")
    || rawPath.includes("\\")
    || rawPath.includes("%")
    || target.includes("?")
    || target.includes("#")
    || rawPath.split("/").some((segment) => segment === "." || segment === "..")
  ) {
    respond(response, 400, { "Content-Type": "text/plain; charset=utf-8" }, "Bad request\n");
    return;
  }
  let url;
  try {
    url = new URL(target, "http://localhost");
  } catch {
    respond(response, 400, { "Content-Type": "text/plain; charset=utf-8" }, "Bad request\n");
    return;
  }
  if (url.pathname === "/healthz") {
    respond(response, 200, { "Content-Type": "application/json; charset=utf-8" }, '{"status":"ok"}\n');
    return;
  }

  // The trailing-slash form would break the relative asset paths, so it redirects.
  if (PAIRING_PAGES.has(url.pathname.slice(0, -1)) && url.pathname.endsWith("/")) {
    respond(response, 301, { Location: url.pathname.slice(0, -1) });
    return;
  }

  let relative;
  try {
    relative = decodeURIComponent(url.pathname === "/" ? "index.html" : PAIRING_PAGES.get(url.pathname) ?? url.pathname.slice(1));
  } catch {
    respond(response, 400, { "Content-Type": "text/plain; charset=utf-8" }, "Bad request\n");
    return;
  }
  // The pairing pages are reachable only as /get and /send, never by file name.
  if (PAIRING_FILES.has(url.pathname.slice(1)) || (!isProductionDocumentPath(relative) && !isProductionAssetPath(relative))) {
    respond(response, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found\n");
    return;
  }
  const file = productionFiles.get(relative);
  if (!file) {
    respond(response, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found\n");
    return;
  }
  // A bounded, immutable in-memory film snapshot supports native seeking.
  // Ignore multipart or malformed syntax, and all HEAD/conditional ranges.
  const isFilm = relative.endsWith(".mp4");
  const headers = {
    ...(PAGE_HEADERS.get(relative) ?? SECURITY_HEADERS),
    "Cache-Control": isProductionDocumentPath(relative) ? "no-store" : "public, max-age=31536000, immutable",
    "Content-Length": String(file.bytes),
    "Content-Type": contentTypes.get(extname(relative)) ?? "application/octet-stream",
    ...(isFilm ? { "Accept-Ranges": "bytes" } : {}),
  };
  if (isFilm && request.method === "GET" && request.headers["if-range"] === undefined) {
    const match = /^bytes=(\d*)-(\d*)$/u.exec(request.headers.range ?? "");
    if (match && (match[1] || match[2])) {
      const first = match[1] ? Number(match[1]) : Math.max(0, file.bytes - Number(match[2]));
      const last = match[1] && match[2] ? Math.min(Number(match[2]), file.bytes - 1) : file.bytes - 1;
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first >= file.bytes || last < first) {
        respond(response, 416, { "Content-Type": "text/plain; charset=utf-8", "Content-Range": `bytes */${file.bytes}`, "Accept-Ranges": "bytes" }, "Range not satisfiable\n");
        return;
      }
      response.writeHead(206, { ...headers, "Content-Length": String(last - first + 1), "Content-Range": `bytes ${first}-${last}/${file.bytes}` });
      response.end(file.content.subarray(first, last + 1));
      return;
    }
  }
  response.writeHead(200, headers);
  if (request.method === "HEAD") response.end();
  else response.end(file.content);
});

server.on("checkContinue", (request, response) => {
  request.resume();
  respond(response, 417, { Connection: "close", "Content-Type": "text/plain; charset=utf-8" }, "Expectation failed\n");
});
server.on("checkExpectation", (request, response) => {
  request.resume();
  respond(response, 417, { Connection: "close", "Content-Type": "text/plain; charset=utf-8" }, "Expectation failed\n");
});
const parserErrorBody = "Bad request\n";
const parserErrorResponse = [
  "HTTP/1.1 400 Bad Request",
  ...Object.entries({
    ...SECURITY_HEADERS,
    "Cache-Control": "no-store",
    Connection: "close",
    "Content-Length": String(Buffer.byteLength(parserErrorBody)),
    "Content-Type": "text/plain; charset=utf-8",
  }).map(([name, value]) => `${name}: ${value}`),
  "",
  parserErrorBody,
].join("\r\n");
server.on("clientError", (_error, socket) => {
  if (socket.destroyed || socket.writableEnded) return;
  if (!socket.writable) {
    socket.destroy();
    return;
  }
  socket.end(parserErrorResponse);
});

server.listen(port, host, () => process.stdout.write(`Wildbloom production server listening on http://${host}:${port}\n`));
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
