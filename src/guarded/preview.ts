import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { withinScope } from "./broker.js";
import { installation } from "./local.js";
import { authority, guardPath } from "./policy.js";
import { readBaseFile } from "./publication.js";
import { readSessionChanges, runSession } from "./session.js";

const idleLimit = 30 * 60_000;
const secret = () => randomBytes(24).toString("hex");

// Only this trusted controller executes. The project is returned as JSON, never
// interpolated into the controller or served as a navigable HTML document.
function controller() {
  const frame = document.querySelector("iframe")!;
  const label = document.querySelector("output")!;
  const code = document.querySelector("pre")!;
  let checkpoint = "";
  let busy = false;
  async function load(route: string) {
    const response = await fetch(route, { credentials: "omit", redirect: "error", cache: "no-store" });
    if (!response.ok) throw new Error();
    return response.json();
  }
  async function render(entry: string, text: string, revision: string) {
    // A template's contents are inert. Rebuild only passive, ordinary HTML.
    // In particular, sandbox alone would still allow same-frame navigation.
    const template = document.createElement("template");
    template.innerHTML = text;
    const allowed = new Set(("a abbr address article aside b blockquote br button caption code col colgroup dd details div dl dt em " +
      "figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i kbd label li main mark nav ol p pre section small span " +
      "strong sub summary sup table tbody td tfoot th thead time tr u ul").split(" "));
    const page = document.implementation.createHTMLDocument();
    const styles: HTMLStyleElement[] = [];
    const sheets: Promise<void>[] = [];
    const base = new URL("/" + entry.split("/").map(encodeURIComponent).join("/"), location.origin);
    function copy(source: Node, target: Node) {
      for (const child of source.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          target.appendChild(page.createTextNode(child.textContent ?? ""));
          continue;
        }
        if (!(child instanceof HTMLElement)) continue;
        const tag = child.localName;
        if (tag === "style" || (child instanceof HTMLLinkElement && child.relList.contains("stylesheet"))) {
          const style = page.createElement("style");
          styles.push(style);
          if (tag === "style") style.textContent = child.textContent;
          else if (sheets.length < 16) {
            const href = child.getAttribute("href");
            if (!href || !URL.canParse(href, base)) continue;
            const url = new URL(href, base);
            if (url.origin !== location.origin || !url.pathname.endsWith(".css")) continue;
            const file = decodeURIComponent(url.pathname.slice(1));
            sheets.push(load("style?file=" + encodeURIComponent(file) + "&checkpoint=" + encodeURIComponent(revision))
              .then(data => { style.textContent = data.text; }).catch(() => {}));
          }
          continue;
        }
        if (!allowed.has(tag)) continue;
        const element = page.createElement(tag);
        for (const attr of ["class", "id", "style", "dir", "lang", "title", "open", "colspan", "rowspan"]) {
          if (child.hasAttribute(attr)) element.setAttribute(attr, child.getAttribute(attr)!);
        }
        copy(child, target.appendChild(element));
      }
    }
    copy(template.content, page.body);
    await Promise.all(sheets);
    for (const style of styles) {
      // Style text serializes without HTML escaping. Never emit a literal '<'.
      style.textContent = style.textContent?.replaceAll("<", "\\3c ") ?? "";
      page.head.appendChild(style);
    }
    frame.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">' +
      page.head.innerHTML + page.body.outerHTML;
  }
  async function refresh(manual = false) {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const data = await load(manual ? "refresh" : "current?checkpoint=" + encodeURIComponent(checkpoint));
      if (data.checkpoint === checkpoint && !manual) return;
      const html = /\.html?$/i.test(data.entry);
      if (html) await render(data.entry, data.text, data.checkpoint);
      code.textContent = html ? "" : data.text;
      code.hidden = html;
      frame.hidden = !html;
      checkpoint = data.checkpoint;
      label.textContent = data.entry + " · " + checkpoint.slice(0, 8);
    } catch {
      frame.srcdoc = "";
      code.textContent = "";
      checkpoint = "";
      label.textContent = "Preview unavailable. Check the session or restart the preview.";
    } finally { busy = false; }
  }
  document.querySelector("button")!.onclick = () => { void refresh(true); };
  void refresh();
  setInterval(() => { void refresh(); }, 2000);
}

function shell(nonce: string) {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Poimen preview</title>
<style>body{margin:0;display:flex;flex-direction:column;height:100dvh;font:14px system-ui}header{padding:12px;background:#142832;color:white;display:flex;align-items:center;gap:16px;flex-wrap:wrap}output{flex:1;overflow-wrap:anywhere}button{padding:5px 12px;cursor:pointer}iframe,pre{flex:1;margin:0;border:0}pre{padding:16px;overflow:auto}</style>
<header><strong>Poimen</strong><output>Loading preview…</output><span>Static · scripts off</span><button>Refresh</button></header>
<pre hidden></pre><iframe title="Session preview" sandbox hidden></iframe>
<script nonce="${nonce}">(${controller.toString()})()</script>`;
}

/** Preview a single pinned base plus its live session overlay. Never bind or proxy a project server. */
export async function runPreview(root: string, session: string, entry: string): Promise<void> {
  const initial = installation(root);
  const issued = authority(initial).policyRevision;
  let generation: number | undefined;
  function snapshot(file: string, expected?: string, seen?: string) {
    const location = installation(root);
    if (initial.project !== location.project) throw new Error("Preview project changed.");
    guardPath(location, file);
    const policy = authority(location, [file]);
    if (policy.policyRevision !== issued) throw new Error("Preview policy changed.");
    const options = { ...policy, session, role: "host" as const };
    const status = runSession(location.root, location.storage, "status", options).status!;
    generation ??= status.generation;
    if (generation !== status.generation || status.phase !== "active" || status.policyRevision !== policy.policyRevision ||
        (expected !== undefined && expected !== status.checkpoint)) throw new Error("Preview requires an active, current session.");
    if (!withinScope(status, file)) throw new Error("Preview path outside the session scope.");
    const checkpoint = status.checkpoint;
    if (seen === checkpoint) return { checkpoint };
    // Recheck the same active owner and checkpoint inside the snapshot transaction.
    const changes = readSessionChanges(location.root, location.storage, {
      ...options, role: "agent", owner: status.owner, generation, expectedCheckpoint: checkpoint,
    });
    const change = changes.find(item => item.path === file);
    const text = change ? change.content : readBaseFile(location.root, status.base, file);
    if (text === null) throw new Error("Preview file not found in this session.");
    policy.validate(file, text);
    return { checkpoint, entry: file, text };
  }
  let last = snapshot(entry).checkpoint;
  const hostname = secret() + ".localhost";
  const prefix = "/" + secret() + "/";
  let origin = "";
  let host = "";
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 5000 }, (request, response) => {
    const nonce = secret();
    response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'nonce-" + nonce +
      "'; connect-src 'self'; style-src 'unsafe-inline'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-DNS-Prefetch-Control", "off");
    response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    const site = request.headers["sec-fetch-site"];
    if (!host || request.method !== "GET" || request.headers.host !== host || !request.url?.startsWith(prefix)
      || (request.headers.origin !== undefined && request.headers.origin !== origin)
      || (site !== undefined && site !== "same-origin" && site !== "none")) {
      response.writeHead(403).end();
      return;
    }
    try {
      const url = new URL(request.url, origin);
      if (!url.pathname.startsWith(prefix)) throw new Error();
      const route = url.pathname.slice(prefix.length);
      if (url.pathname === prefix) {
        snapshot(entry, undefined, last);
        timer.refresh();
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(shell(nonce));
        return;
      }
      const checkpoint = url.searchParams.get("checkpoint") ?? "";
      let data;
      if (route === "current" || route === "refresh") {
        data = snapshot(entry, undefined, checkpoint);
        // Background polling must not renew an unattended preview forever.
        if (route === "refresh" || last !== data.checkpoint) timer.refresh();
        last = data.checkpoint;
      } else if (route === "style") {
        const file = url.searchParams.get("file") ?? "";
        if (!file.endsWith(".css")) throw new Error();
        data = snapshot(file, checkpoint);
      } else throw new Error();
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(data));
    } catch { response.writeHead(404).end(); }
  });
  server.on("upgrade", (_request, socket) => socket.destroy());
  const stop = () => { server.close(); server.closeAllConnections(); };
  const timer = setTimeout(stop, idleLimit);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Could not bind private preview.");
    host = hostname + ":" + address.port;
    origin = "http://" + host;
    process.stdout.write("Private static preview (keep this URL private, Ctrl+C to stop): " + origin + prefix + "\n");
    await once(server, "close");
  } finally {
    clearTimeout(timer);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    if (server.listening) stop();
  }
}
