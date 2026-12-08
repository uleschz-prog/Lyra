#!/usr/bin/env node
/**
 * Genera public/lyra-presentacion.pdf a partir de /presentacion/imprimir.
 *
 * Abre Google Chrome / Chromium en modo headless y lo controla por el
 * DevTools Protocol (WebSocket nativo de Node 22): sin dependencias nuevas.
 * Cada diapositiva es una página 16:9 de 1280 × 720 px (definida con @page en la ruta).
 *
 * Uso:
 *   1. npx next build && npx next start -p 3107
 *   2. node scripts/generate-presentation-pdf.mjs [url] [salida]
 *
 * Variables opcionales:
 *   CHROME_PATH  ruta al ejecutable de Chrome/Chromium.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const url = process.argv[2] ?? "http://localhost:3107/presentacion/imprimir";
const output = path.resolve(process.argv[3] ?? "public/lyra-presentacion.pdf");
const TIMEOUT_MS = 90_000;

const chromePath = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]
  .filter(Boolean)
  .find((candidate) => existsSync(candidate));

if (!chromePath) {
  console.error("No encontré Chrome ni Chromium. Define CHROME_PATH.");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Inicia Chrome headless y devuelve el proceso y su URL de DevTools. */
export async function launchChrome() {
  const profile = mkdtempSync(path.join(tmpdir(), "lyra-cdp-"));
  const child = spawn(
    chromePath,
    [
      "--headless",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--force-color-profile=srgb",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i += 1) await sleep(100);
  if (!existsSync(portFile)) throw new Error("Chrome no abrió el puerto de DevTools.");
  const port = readFileSync(portFile, "utf8").split("\n")[0].trim();
  const close = () => {
    child.kill("SIGKILL");
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // Chrome puede seguir escribiendo en el perfil temporal un instante; no es un error.
    }
  };
  return { port, close };
}

/** Abre una pestaña y devuelve un cliente CDP mínimo. */
export async function openPage(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" });
  const target = await response.json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method && listeners.has(message.method)) {
      for (const listener of listeners.get(message.method)) listener(message.params);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      nextId += 1;
      pending.set(nextId, { resolve, reject });
      socket.send(JSON.stringify({ id: nextId, method, params }));
    });
  const once = (method) =>
    new Promise((resolve) => {
      const list = listeners.get(method) ?? [];
      const handler = (params) => {
        listeners.set(method, (listeners.get(method) ?? []).filter((item) => item !== handler));
        resolve(params);
      };
      listeners.set(method, [...list, handler]);
    });
  const navigate = async (href) => {
    await send("Page.enable");
    const loaded = once("Page.loadEventFired");
    await send("Page.navigate", { url: href });
    await loaded;
    await send("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true });
    await sleep(1800);
  };
  return { send, navigate, close: () => socket.close() };
}

async function main() {
  const chrome = await launchChrome();
  const timer = setTimeout(() => {
    console.error(`Tiempo agotado (${TIMEOUT_MS / 1000} s).`);
    chrome.close();
    process.exit(1);
  }, TIMEOUT_MS);
  try {
    const page = await openPage(chrome.port);
    await page.navigate(url);
    const { data } = await page.send("Page.printToPDF", {
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
      marginTop: 0,
      marginBottom: 0,
      marginLeft: 0,
      marginRight: 0,
    });
    const pdf = Buffer.from(data, "base64");
    writeFileSync(output, pdf);
    page.close();
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
    console.log(`PDF listo: ${output} · ${pages} páginas · ${(pdf.length / 1024).toFixed(0)} KB`);
  } finally {
    clearTimeout(timer);
    chrome.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
