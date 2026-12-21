import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const staticRoot = path.resolve(
  root,
  process.env.PR_VIEWER_STATIC_DIR || "dist",
);
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || "0.0.0.0";

const contentTypes = new Map([
  ["css", "text/css; charset=utf-8"],
  ["gif", "image/gif"],
  ["html", "text/html; charset=utf-8"],
  ["ico", "image/x-icon"],
  ["jpeg", "image/jpeg"],
  ["jpg", "image/jpeg"],
  ["js", "text/javascript; charset=utf-8"],
  ["json", "application/json; charset=utf-8"],
  ["map", "application/json; charset=utf-8"],
  ["png", "image/png"],
  ["svg", "image/svg+xml"],
  ["txt", "text/plain; charset=utf-8"],
  ["webp", "image/webp"],
  ["woff", "font/woff"],
  ["woff2", "font/woff2"],
]);

function send(response, status, message) {
  response.writeHead(status, {
    "content-type": "text/plain; charset=utf-8",
    "content-length": Buffer.byteLength(message),
  });
  response.end(message);
}

function resolveRequestPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const relative = path.normalize(decoded).replace(/^([/\\])+/, "");
  const resolved = path.resolve(staticRoot, relative);
  if (
    resolved !== staticRoot &&
    !resolved.startsWith(`${staticRoot}${path.sep}`)
  ) {
    return null;
  }
  return resolved;
}

function cacheControl(file) {
  if (file.endsWith(".html") || file.endsWith(".json")) return "no-cache";
  if (file.includes(`${path.sep}assets${path.sep}`)) {
    return "public, max-age=31536000, immutable";
  }
  return "public, max-age=300";
}

function serveFile(request, response, file) {
  fs.stat(file, (statError, stats) => {
    if (statError || !stats.isFile()) {
      send(response, 404, "Not found\n");
      return;
    }
    const extension = path.extname(file).slice(1).toLowerCase();
    response.writeHead(200, {
      "cache-control": cacheControl(file),
      "content-length": stats.size,
      "content-type": contentTypes.get(extension) || "application/octet-stream",
      "x-content-type-options": "nosniff",
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    const stream = fs.createReadStream(file);
    stream.on("error", () => response.destroy());
    stream.pipe(response);
  });
}

const server = http.createServer((request, response) => {
  if (!request.url || !["GET", "HEAD"].includes(request.method || "")) {
    send(response, 405, "Method not allowed\n");
    return;
  }

  let url;
  try {
    url = new URL(request.url, "http://localhost");
  } catch {
    send(response, 400, "Invalid URL\n");
    return;
  }
  let file = resolveRequestPath(url.pathname);
  if (!file) {
    send(response, 400, "Invalid path\n");
    return;
  }

  let stats = null;
  try {
    stats = fs.statSync(file);
  } catch {
    stats = null;
  }

  if (stats?.isDirectory()) {
    file = path.join(file, "index.html");
  } else if (!stats && !path.extname(url.pathname)) {
    file = path.join(staticRoot, "index.html");
  }

  serveFile(request, response, file);
});

server.listen(port, host, () => {
  console.log(`Serving ${staticRoot} at http://${host}:${port}/`);
});
