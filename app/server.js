// Minimal HTTP server shared by the two applications. It only serves the files it is
// given and only listens on this machine.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const MAX_BODY = 1024 * 1024;

export class HttpError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request.setEncoding("utf8")) {
    body += chunk;
    if (body.length > MAX_BODY) throw new HttpError(413, "Request too large");
  }
  let value;
  try {
    value = JSON.parse(body);
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
  if (value === null || typeof value !== "object") throw new HttpError(400, "JSON object expected");
  return value;
}

/**
 * @param port TCP port on 127.0.0.1
 * @param files { "/path": "file on disk" }
 * @param api { "GET /path" or "POST /path": async (body) => result sent as JSON }
 * @param connect other addresses the page may contact, such as a node
 */
export function serve({ port, files, api = {}, connect = [] }) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const headers = {
    // The page can only load its own files, and no other site can display it in a frame.
    "Content-Security-Policy": `default-src 'none'; script-src 'self'; style-src 'self'; connect-src ${["'self'", ...connect].join(" ")}; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
  };

  async function respond(request) {
    // Any website open in the same browser can send requests to 127.0.0.1. Checking
    // Host and Origin stops it from issuing diplomas through this server.
    if (!hosts.includes(request.headers.host)) throw new HttpError(403, "Unknown host");
    const { pathname } = new URL(request.url, "http://localhost");

    const handler = api[`${request.method} ${pathname}`];
    if (handler) {
      if (request.method === "GET") return ["application/json", JSON.stringify(await handler())];
      if (!hosts.some((host) => request.headers.origin === `http://${host}`)) throw new HttpError(403, "Unknown origin");
      if (request.headers["content-type"] !== "application/json") throw new HttpError(415, "JSON expected");
      return ["application/json", JSON.stringify(await handler(await readJson(request)))];
    }
    if (request.method === "GET" && Object.hasOwn(files, pathname)) {
      return [TYPES[extname(files[pathname])], await readFile(files[pathname])];
    }
    throw new HttpError(404, "Not found");
  }

  const server = createServer(async (request, response) => {
    try {
      const [type, content] = await respond(request);
      response.writeHead(200, { ...headers, "Content-Type": `${type}; charset=utf-8` }).end(content);
    } catch (error) {
      const code = error.code >= 400 && error.code < 500 ? error.code : 500;
      if (code === 500) console.error(error);
      const message = code === 500 ? "Unexpected error, see the terminal" : error.message;
      response.writeHead(code, { ...headers, "Content-Type": "application/json" }).end(JSON.stringify({ error: message }));
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", (error) =>
      reject(error.code === "EADDRINUSE" ? new Error(`Port ${port} is already used: is the application already running?`) : error));
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
