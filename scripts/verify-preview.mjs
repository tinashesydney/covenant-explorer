import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.env.PREVIEW_PORT ?? 4173);
const url = `http://127.0.0.1:${port}/`;
const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { stdio: ["ignore", "pipe", "pipe"] },
);

let log = "";
server.stdout?.on("data", (chunk) => {
  log += chunk;
});
server.stderr?.on("data", (chunk) => {
  log += chunk;
});

async function ready() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (server.exitCode !== null) break;
    try {
      const response = await fetch(url);
      if (response.ok || response.status === 404) return;
    } catch {
      // The preview server is still binding the port.
    }
    await delay(200);
  }
  throw new Error(`Preview did not start at ${url}\n${log}`);
}

let code = 1;
try {
  await ready();
  code = await new Promise((resolve) => {
    const child = spawn(process.execPath, ["scripts/verify-p0.mjs"], {
      stdio: "inherit",
      env: { ...process.env, PREVIEW_URL: url },
    });
    child.on("exit", (status) => resolve(status ?? 1));
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  code = 1;
} finally {
  if (server.exitCode === null) server.kill("SIGTERM");
}
process.exit(code);
