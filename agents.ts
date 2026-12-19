import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  watch,
  realpathSync,
  statSync,
} from "node:fs";
import { relative, resolve, join, isAbsolute, sep } from "node:path";
import type { Row } from "./audit.js";
function location(root: string, storage: string) {
  return join(
    storage,
    "claims",
    createHash("sha256").update(realpathSync(root)).digest("hex"),
  );
}
export function claims(root: string, storage: string) {
  const folder = location(root, storage),
    rows: Row[] = [];
  let files: string[];
  try {
    files = readdirSync(folder);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return rows;
    throw e;
  }
  for (const name of files.filter((f) => f.endsWith(".json"))) {
    try {
      const path = join(folder, name);
      if (Date.now() - statSync(path).mtimeMs > 20000) continue;
      const r = JSON.parse(readFileSync(path, "utf8"));
      process.kill(r.pid, 0);
      rows.push({
        agent: r.agent,
        scope: r.scope,
        watcher: r.pid,
        events: r.events,
        state: "Watching",
      });
    } catch {
      continue;
    }
  }
  for (const a of rows)
    for (const b of rows) {
      if (a === b) continue;
      const x = String(a.scope),
        y = String(b.scope);
      if (
        x === "." ||
        y === "." ||
        x === y ||
        x.startsWith(y + "/") ||
        y.startsWith(x + "/")
      )
        a.state = "Overlapping scope";
    }
  return rows;
}
export function register(
  root: string,
  storage: string,
  agent: string,
  target: string,
  ignore: RegExp,
  emit: (row: Row) => void,
) {
  if (!/^[a-zA-Z0-9_.-]{1,48}$/.test(agent)) throw Error();
  root = realpathSync(root);
  const dir = realpathSync(resolve(root, target));
  const rel = relative(root, dir);
  if (
    rel === ".." ||
    rel.startsWith(".." + sep) ||
    isAbsolute(rel) ||
    !statSync(dir).isDirectory()
  )
    throw Error();
  let scope = rel.split(sep).join("/") || ".";
  if (process.platform === "win32") scope = scope.toLowerCase();
  const folder = location(root, storage);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, randomUUID() + ".json");
  const record = { agent, scope, pid: process.pid, events: 0 };
  const save = () =>
    writeFileSync(file, JSON.stringify(record), { mode: 0o600 });
  const w = watch(dir, { recursive: true }, (event, path) => {
    if (
      !path ||
      path.split(sep).some((p) => ignore.test(p)) ||
      resolve(dir, path).startsWith(storage)
    )
      return;
    record.events++;
    save();
    emit({ agent, scope, event, path, source: "unattributed" });
  });
  save();
  const refresh = () => {
    save();
    emit(
      claims(root, storage).find((r) => r.watcher === process.pid) ?? record,
    );
  };
  refresh();
  const timer = setInterval(refresh, 4000);
  const stop = () => {
    clearInterval(timer);
    w.close();
    try {
      unlinkSync(file);
    } catch {}
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  w.on("error", () => {
    stop();
    process.exitCode = 1;
  });
}
