#!/usr/bin/env node
import { readFileSync, existsSync, watch, realpathSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { execFileSync } from "node:child_process";
import { parse } from "dotenv";
import { parse as yaml } from "yaml";
import { unzipSync } from "fflate";
import { createHmac, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

import { readdirSync, mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { createServer, request } from "node:http";
import { emitKeypressEvents } from "node:readline";
const args = process.argv.slice(2);
function option(flag: string) {
  const i = args.indexOf(flag);
  if (i < 0) return;
  if (!args[i + 1] || args[i + 1].startsWith("--")) {
    console.error("Missing value for " + flag);
    process.exit(1);
  }
  return args.splice(i, 2)[1];
}
const duration = option("--duration"),
  html = option("--html"),
  port = option("--port") || "8787";
const preflightOrigin = option("--preflight");
const json = args.includes("--json"),
  deep = args.includes("--deep");
const [cmd = "help", ...paths] = args.filter(
  (a) => !["--json", "--deep"].includes(a),
);
const storage = resolve(
  process.env.COLLISION_HOME ||
    join(
      homedir(),
      ...(process.platform === "win32" ? ["AppData", "Local"] : []),
      ".collision",
    ),
);
const home = join(storage, "sessions");
const legacy = join(
  process.env.LOCALAPPDATA || homedir(),
  ".collision",
  "sessions",
);
const locations = [
  ...new Set(process.env.COLLISION_HOME ? [home] : [home, legacy]),
];
let pageSize = 0;
let visibility = "not checked",
  offset = 0;
const ignored =
  /^(node_modules|\.git|dist|\.next.*|\.venv|venv|__pycache__|coverage|build|\.cache|\.turbo|target|vendor)$/;
let inventory: Row[] = [],
  details: Row[] = [],
  liveRows: Row[] = [],
  page = 0;
const safe = (s: string) =>
  clean(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
function render(title: string, rows: Row[]) {
  if (json)
    console.log(
      JSON.stringify({
        title,
        visibility,
        inventory,
        details,
        listeners: liveRows,
        rows,
      }),
    );
  else if (cmd === "dashboard" && !html) {
    const interactive = process.stdout.isTTY && process.stdin.isTTY;
    if (interactive) {
      console.clear();
      const tabs = ["Projects", "Resources", "Listeners", "Findings"];
      console.log(
        "  COLLISION   /   " +
          tabs.map((t, i) => (i === page ? "[" + t + "]" : t)).join("    "),
      );
      const view = [inventory, details, liveRows, rows][page];
      pageSize = view.length;
      const n = Math.max(1, process.stdout.rows - 8);
      report(tabs[page], view.slice(offset, offset + n));
      console.log(
        "  " +
          view.length +
          " total    ↑ ↓ scroll   ← → switch    R refresh    Q exit",
      );
    } else {
      console.log(
        "  COLLISION / Dashboard snapshot · live refresh needs an interactive terminal",
      );
      console.log(
        "  Projects " +
          inventory.length +
          "   TCP ports " +
          liveRows.length +
          "   Findings " +
          rows.length +
          "   Inventory " +
          visibility,
      );
      report("Project resources", details);
      if (rows.length) report("Review", rows);
    }
  } else {
    if (inventory.length) report("Projects", inventory);
    report("Resources", details);
    if (["status", "dashboard", "doctor"].includes(cmd))
      report("Visible TCP listeners", liveRows);
    if (rows.length || !title.startsWith("Findings")) report(title, rows);
    else
      console.log(
        details.some((d) => d.resource)
          ? "  No overlaps flagged in the detected resources."
          : "  No supported resources detected. Try collision scan --deep or specify project folders.",
      );
    console.log(
      "  Findings are leads. Only configured resources were compared.",
    );
  }
  if (html && !(cmd === "demo" && title.startsWith("Findings"))) {
    const section = (name: string, data: Row[]) =>
      "<h2>" +
      safe(name) +
      " · " +
      data.length +
      "</h2><table>" +
      data
        .map(
          (r) =>
            "<tr>" +
            Object.entries(r)
              .map(
                ([k, v]) =>
                  "<td><small>" +
                  safe(k) +
                  "</small>" +
                  safe(String(v)) +
                  "</td>",
              )
              .join("") +
            "</tr>",
        )
        .join("") +
      "</table>";
    writeFileSync(
      html,
      "<!doctype html><meta charset=utf-8><title>Collision report</title><style>body{background:#101820;color:#edf6fc;font:16px system-ui;margin:6%}h2,small{color:#65ded1}small{display:block;margin-bottom:6px}table{width:100%;border-collapse:collapse}td{padding:14px;border-bottom:1px solid #365061}</style><h1>Collision / Local report</h1>" +
        new Date().toISOString() +
        section(title, rows) +
        section("Projects", inventory) +
        section("Resources", details) +
        section("Listeners", liveRows),
      { flag: "wx" },
    );
  }
}
function discover(base: string[], maxDepth = 8) {
  const found = new Set(base);
  let visited = 0;
  function walk(dir: string, depth: number) {
    if (++visited > 2500 || depth > 8) {
      if (visited === 2501 || depth > 8)
        console.error("Discovery limit reached");
      return;
    }
    try {
      const files = readdirSync(dir, { withFileTypes: true });
      if (
        files.some(
          (f) =>
            f.isFile() &&
            /^(package\.json|requirements\.txt|pyproject\.toml|app\.py|Cargo\.toml|go\.mod|\.env(\.local)?|(docker-)?compose\.ya?ml)$/.test(
              f.name,
            ),
        )
      )
        found.add(dir);
      if (depth >= maxDepth) return;
      for (const f of files)
        if (
          visited <= 2500 &&
          f.isDirectory() &&
          !f.isSymbolicLink() &&
          !ignored.test(f.name) &&
          !f.name.startsWith(".")
        )
          walk(join(dir, f.name), depth + 1);
    } catch {
      console.error("Directory skipped");
    }
  }
  for (const dir of base) walk(dir, 0);
  return [...found];
}
function framework(dir: string) {
  const tags: string[] = [];
  const has = (f: string) => existsSync(join(dir, f));
  if (has("package.json"))
    try {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      tags.push(
        deps.next
          ? "Next.js"
          : deps.react
            ? "React"
            : deps.express
              ? "Express"
              : "Node.js",
      );
    } catch {
      tags.push("Invalid package.json");
    }
  if (has("requirements.txt") || has("pyproject.toml") || has("app.py"))
    tags.push("Python");
  if (has("Cargo.toml")) tags.push("Rust");
  if (has("go.mod")) tags.push("Go");
  return tags.join(" + ") || "Folder";
}
function witness() {
  const ms = duration?.match(/^([1-9]\d*)(s|m|h)$/);
  const limit = ms
    ? Number(ms[1]) *
      ({ s: 1000, m: 60000, h: 3600000 } as Record<string, number>)[ms[2]]
    : 0;
  if (duration && (!limit || limit > 2147483647)) throw Error();
  const dirs = roots();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const session = Date.now() + "-" + process.pid;
  const log = join(home, session + ".jsonl");

  let count = 0,
    stopped = false;
  function record(row: Row) {
    appendFileSync(log, JSON.stringify(row) + "\n", { mode: 0o600 });
  }
  record({
    session,
    pid: process.pid,
    start: new Date().toISOString(),
    folders: dirs.map((d) => basename(d)).join(", "),
  });
  const watchers = dirs.map((dir) => {
    const w = watch(dir, { recursive: true }, (event, file) => {
      if (
        stopped ||
        !file ||
        file.split(/[\\/]/).some((p) => ignored.test(p)) ||
        resolve(dir, file).startsWith(home)
      )
        return;
      const row = {
        time: new Date().toISOString(),
        folder: basename(dir),
        event,
        file,
      };
      record(row);
      count++;
      report("Witness", [row]);
    });
    w.on("error", () => {
      console.error("Watch failed");
      finish("watch error");
      process.exitCode = 1;
    });
    console.error(
      "Watching " + clean(dir) + " · session " + session + " · Ctrl+C to stop",
    );
    return w;
  });
  console.error("Session log: " + clean(log));
  let timer: NodeJS.Timeout | undefined;
  const heartbeat = setInterval(() => {
    const now = new Date();
    try {
      utimesSync(log, now, now);
    } catch {
      finish("log unavailable");
    }
  }, 10000);
  function finish(reason: string) {
    if (stopped) return;
    stopped = true;
    clearInterval(heartbeat);
    watchers.forEach((w) => w.close());
    clearTimeout(timer);
    const summary = {
      session,
      status: reason === "timeout" ? "completed" : "interrupted",
      reason,
      end: new Date().toISOString(),
      events: count,
    };
    record(summary);
    report("Session complete", [summary]);
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.once(signal, () => finish(signal));
  if (limit) timer = setTimeout(() => finish("timeout"), limit);
}
import { utimesSync, statSync } from "node:fs";
function incomplete(start: Row, path: string) {
  const pid = Number(start.pid || String(start.session).split("-")[1]);
  if (!Number.isSafeInteger(pid) || pid <= 0) return "unknown";
  try {
    process.kill(pid, 0);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ESRCH"
      ? "abandoned"
      : "unknown";
  }
  if (!start.pid) return "unknown";
  return Date.now() - statSync(path).mtimeMs < 35000 ? "active" : "stale";
}
function history() {
  const key = paths[0];
  if (key && !/^\d+-\d+$/.test(key)) throw Error();
  const sources = new Map<string, string>();
  for (const dir of locations) {
    try {
      for (const name of readdirSync(dir)) {
        if (
          /^\d+-\d+\.jsonl$/.test(name) &&
          (!key || name === key + ".jsonl") &&
          !sources.has(name)
        )
          sources.set(name, join(dir, name));
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  const names = [...sources.keys()].sort().reverse().slice(0, 20);
  if (!names.length)
    console.error("No session found. Checked " + clean(locations.join(", ")));

  report(
    "Witness history",
    names.flatMap((n) => {
      const data: Row[] = readFileSync(sources.get(n)!, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .flatMap((l) => {
          try {
            const row = JSON.parse(l);
            if (row && typeof row === "object") return [row];
          } catch {}
          console.error("Skipped unreadable history record in " + n);
          return [];
        });
      if (!data.length) return [];
      const last = data.at(-1)!;
      const status = last.end
        ? last.status || "completed"
        : incomplete(data[0], sources.get(n)!);
      return key
        ? data
        : [
            {
              ...data[0],
              status,
              reason: last.reason || "unspecified",
              end: last.end || "—",
              events: data.filter((r) => r.file).length,
            },
          ];
    }),
  );
}
import { performance } from "node:perf_hooks";
async function probe() {
  if (paths.length !== 2) throw Error();
  const targets = paths.map((raw) => {
    const u = new URL(raw);
    if (
      u.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) ||
      u.username ||
      u.password ||
      u.hash ||
      u.search
    )
      throw Error();
    return u;
  });
  const preflight = preflightOrigin ? new URL(preflightOrigin) : null;
  if (
    preflight &&
    (preflight.origin !== targets[0].origin ||
      preflight.href !== preflight.origin + "/")
  )
    throw Error();
  const median = (a: number[]) =>
    [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  async function hit(i: number) {
    const options = i === 1 && preflight;
    const start = performance.now();
    try {
      const r = await fetch(targets[i], {
        method: options ? "OPTIONS" : "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(4000),
        headers: options
          ? {
              Origin: options.origin,
              "Access-Control-Request-Method": "POST",
              "Access-Control-Request-Headers": "authorization,content-type",
            }
          : {},
      });
      const allows = (field: string, value: string) =>
        (r.headers.get("access-control-allow-" + field) || "")
          .toLowerCase()
          .split(",")
          .map((v) => v.trim())
          .includes(value);
      const origin = r.headers.get("access-control-allow-origin");
      const ok =
        r.ok &&
        (!options ||
          ((origin === options.origin || origin === "*") &&
            allows("methods", "post") &&
            allows("headers", "authorization") &&
            allows("headers", "content-type")));
      const reader = r.body?.getReader();
      let size = 0;
      if (reader)
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 2097152) {
            await reader.cancel();
            throw Error();
          }
        }
      return { start, end: performance.now(), status: r.status, ok };
    } catch {
      return { start, end: performance.now(), status: 0, ok: false };
    }
  }
  type Sample = Awaited<ReturnType<typeof hit>>;
  const solo: Sample[][] = [[], []],
    paired: Sample[][] = [[], []];
  const rows: Row[] = [];
  let overlap = 0;
  for (let j = 0; j < 5; j++) {
    for (const i of [j % 2, 1 - (j % 2)]) solo[i].push(await hit(i));
    const [a, b] = await Promise.all([hit(0), hit(1)]);
    paired[0].push(a);
    paired[1].push(b);
    if (
      a.status &&
      b.status &&
      Math.min(a.end, b.end) > Math.max(a.start, b.start)
    )
      overlap++;
  }
  for (const i of [0, 1]) {
    const baseline = solo[i],
      parallel = paired[i];
    const latency = (a: Sample[]) =>
      median(a.map((s) => s.end - s.start)).toFixed(1) + " ms";
    const failures = (a: Sample[]) => a.filter((s) => !s.ok).length;
    const delta = parallel.filter(
      (s) => !baseline.some((b) => b.status === s.status),
    ).length;
    rows.push({
      endpoint:
        (i ? "Backend " : "Frontend ") +
        (i && preflight ? "OPTIONS" : "GET") +
        " :" +
        (targets[i].port || 80),
      soloMedian: latency(baseline),
      pairedMedian: latency(parallel),
      soloFailures: failures(baseline),
      pairedFailures: failures(parallel),
      statuses: [
        ...new Set([...baseline, ...parallel].map((s) => s.status || "error")),
      ].join(","),
      result: failures(baseline)
        ? "Baseline failed"
        : failures(parallel) || delta
          ? "Review paired responses"
          : overlap !== 5
            ? "Coverage incomplete"
            : "Checks passed",
    });
  }
  const title =
    "Client overlap " +
    overlap +
    "/5 · solo median | paired median | solo failures | paired failures | HTTP";
  report(title, rows);
  if (rows.some((r) => r.result !== "Checks passed")) process.exitCode = 2;
}

import { isDeepStrictEqual } from "node:util";
function verifyRuns(files: string[]) {
  type Entry = {
    group: string;
    batch: number;
    worker: number;
    start: number;
    end: number;
    expected: unknown;
    actual: unknown;
    mode?: string;
  };
  const groups = new Map<string, Map<number, Entry[]>>();
  for (const file of files) {
    const entries = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(entries) || !entries.length) throw Error();
    for (const e of entries) {
      if (
        !e ||
        typeof e.group !== "string" ||
        !e.group.trim() ||
        !Number.isSafeInteger(e.batch) ||
        !Number.isSafeInteger(e.worker) ||
        !Number.isFinite(e.start) ||
        !Number.isFinite(e.end) ||
        e.end <= e.start ||
        !Object.hasOwn(e, "expected") ||
        !Object.hasOwn(e, "actual") ||
        !["serial", "parallel", undefined].includes(e.mode)
      )
        throw Error();
      const batches = groups.get(e.group) ?? new Map<number, Entry[]>();
      const batch = batches.get(e.batch) ?? [];
      if (batch.some((r) => r.worker === e.worker)) throw Error();
      batch.push(e);
      batches.set(e.batch, batch);
      groups.set(e.group, batches);
    }
  }
  if (!groups.size) throw Error();
  const rows: Row[] = [];
  for (const [group, batches] of groups) {
    let samples = 0,
      mismatches = 0,
      overlaps = 0;
    const mode = batches.values().next().value![0].mode ?? "parallel";
    for (const batch of batches.values()) {
      let end = -Infinity,
        overlap = false;
      for (const item of batch.sort((a, b) => a.start - b.start)) {
        if ((item.mode ?? "parallel") !== mode) throw Error();
        if (item.start < end) overlap = true;
        end = Math.max(end, item.end);
        samples++;
        if (!isDeepStrictEqual(item.expected, item.actual)) mismatches++;
      }
      if (overlap) overlaps++;
    }
    const coverage =
      mode === "serial" ? overlaps === 0 : overlaps === batches.size;
    const result = mismatches
      ? "Mismatch"
      : !coverage
        ? "Timing inconclusive"
        : "Passed";
    if (!coverage || mismatches) process.exitCode = 2;
    rows.push({
      group,
      mode,
      samples: samples + " samples",
      overlap: overlaps + "/" + batches.size + " batches overlapped",
      mismatches: mismatches + " mismatches",
      result,
    });
  }
  report("Recorded outcomes", rows);
}

function monitor() {
  const url = new URL(paths[0]);
  if (
    url.protocol !== "http:" ||
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.pathname !== "/" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\d+$/.test(port) ||
    +port === +(url.port || 80)
  )
    throw Error();
  const pending = new Map<string, Set<string>>();
  let seq = 0;
  const server = createServer((req, res) => {
    const path = req.url || "/";
    if (!/^\/(?!\/)/.test(path) || req.headers["x-collision-hop"]) {
      res.writeHead(400).end();
      return;
    }
    const resource = id(path.split("?")[0]),
      method = req.method || "GET",
      tag = ++seq + " " + method,
      start = Date.now();
    const active = pending.get(resource) || new Set<string>();
    const matches = [...active].filter((t) =>
      / (POST|PUT|DELETE|PATCH)\b/.test(t + " " + tag),
    );
    active.add(tag);
    pending.set(resource, active);
    const upstream = request(
      url,
      {
        path,
        method,
        headers: { ...req.headers, host: url.host, "x-collision-hop": "1" },
      },
      (r) => {
        res.writeHead(r.statusCode || 502, r.headers);
        r.pipe(res);
        r.on("error", () => res.destroy());
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    res.once("close", () => {
      upstream.destroy();
      active.delete(tag);
      if (!active.size) pending.delete(resource);
      report("Live HTTP", [
        {
          request: tag,
          resource,
          status: res.writableFinished ? res.statusCode : "aborted",
          elapsed: Date.now() - start + " ms",
          possibleOverlap: matches.join(", ") || "none",
        },
      ]);
    });
    req.pipe(upstream);
  });
  server.on("error", () => {
    console.error("Cannot bind monitor port");
    process.exitCode = 1;
  });
  server.listen(+port, "127.0.0.1", () =>
    console.error(
      "Route local test traffic through http://127.0.0.1:" +
        port +
        " · Ctrl+C stops",
    ),
  );
}

function resourceKey() {
  const path = join(storage, "resource.key");
  try {
    mkdirSync(storage, { recursive: true, mode: 0o700 });
    if (!existsSync(path))
      try {
        writeFileSync(path, randomBytes(32), { flag: "wx", mode: 0o600 });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      }
    const key = readFileSync(path);
    if (key.length === 32) return key;
  } catch {}
  console.error("Local key unavailable. Resource IDs are temporary.");
  return randomBytes(32);
}
const salt = ["scan", "dashboard", "doctor", "status"].includes(cmd)
  ? resourceKey()
  : randomBytes(32);
const id = (s: string) =>
  createHmac("sha256", salt).update(s).digest("hex").slice(0, 12);
const clean = (s: string) => s.replace(/[\x00-\x1f\x7f-\x9f]/g, "?");
type Row = Record<string, string | number>;
function report(title: string, rows: Row[]) {
  if (json) return console.log(JSON.stringify({ title, rows }));
  const color = process.stdout.isTTY && !process.env.NO_COLOR;
  console.log(
    "\n  COLLISION   /   " + clean(title) + "   ·   " + rows.length + "\n",
  );
  for (const row of rows) {
    const [label, ...rest] = Object.values(row);
    console.log(
      (color ? "\x1b[36m" : "") +
        "  " +
        clean(String(label)) +
        (color ? "\x1b[0m" : "") +
        "   " +
        clean(rest.join("   |   ")),
    );
  }
  if (!rows.length) console.log("  No matching evidence found.");
}
function roots() {
  const dirs = paths.length ? paths : ["."];
  const all = new Set<string>();
  for (const dir of dirs) {
    all.add(realpathSync(dir));
    if (!paths.length)
      try {
        const git = (...a: string[]) =>
          execFileSync("git", ["-C", dir, ...a], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
          }).trimEnd();
        if (
          realpathSync(git("rev-parse", "--show-toplevel")) ===
          realpathSync(dir)
        )
          for (const line of git("worktree", "list", "--porcelain", "-z").split(
            "\0",
          ))
            if (line.startsWith("worktree ") && existsSync(line.slice(9)))
              all.add(realpathSync(line.slice(9)));
      } catch {}
  }
  return [...all];
}
function listeners() {
  const map = new Map<string, Set<string>>();
  try {
    const win = process.platform === "win32";
    const raw = execFileSync(
      win ? "netstat" : "lsof",
      win ? ["-ano", "-p", "tcp"] : ["-nP", "-iTCP", "-sTCP:LISTEN"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    for (const line of raw.split("\n")) {
      const m = win
        ? line.match(/:(\d+)\s+\S+\s+LISTENING\s+(\d+)/)
        : line.match(/^\S+\s+(\d+).*:(\d+) \(LISTEN\)/);
      if (!m) continue;
      const p = m[win ? 1 : 2];
      if (!map.has(p)) map.set(p, new Set());
      map.get(p)!.add(m[win ? 2 : 1]);
    }
  } catch {
    visibility = "unavailable";
    console.error("Listener inventory unavailable");
  }
  if (map.size) visibility = "visible";
  else if (visibility !== "unavailable")
    visibility = process.env.LOCALAPPDATA?.includes("#!sandbox")
      ? "restricted"
      : "empty or restricted";
  if (!map.size)
    console.error("No visible TCP listeners. PID checks may be restricted.");
  return map;
}
function scan(dirs: string[], demo = false) {
  inventory = [];
  details = [];
  liveRows = [];
  const inferred = new Set<string>();
  const groups = new Map<string, Set<string>>(),
    rows: Row[] = [];
  visibility = "not checked";
  const live = demo ? new Map<string, Set<string>>() : listeners();
  const names = new Map<string, string>();
  if (live.size && process.platform === "win32") {
    try {
      const tasks = execFileSync("tasklist", ["/FO", "CSV", "/NH"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 2500,
      });
      for (const line of tasks.split("\n")) {
        const m = line.match(/^"([^"]+)","(\d+)"/);
        if (m) names.set(m[2], m[1]);
      }
    } catch {
      console.error("Process names unavailable; showing PIDs only");
    }
  }
  const describe = (pids: Set<string>) =>
    [...pids]
      .map((pid) => names.get(pid) || "")
      .filter(Boolean)
      .join(", ");
  for (const [port, pids] of live)
    liveRows.push({
      port: "TCP " + port,
      pid: [...pids].join(", "),
      ...(describe(pids) ? { process: describe(pids) } : {}),
    });
  if (!demo && !live.size)
    details.push({
      check: "TCP inventory",
      state: visibility,
    });
  for (const [i, dir] of dirs.entries()) {
    const name = i + 1 + "/" + basename(dir);
    const files = [".env", ".env.local"].filter((f) =>
      existsSync(join(dir, f)),
    );
    inventory.push({
      project: name,
      stack: framework(dir),
      environment: files.join(", ") || "No env files",
      compose:
        [
          "compose.yaml",
          "compose.yml",
          "docker-compose.yml",
          "docker-compose.yaml",
        ].find((f) => existsSync(join(dir, f))) || "No Compose file",
    });
    const add = (k: string) => {
      if (!groups.has(k)) groups.set(k, new Set());
      groups.get(k)!.add(name);
    };
    function portMatch(value: string) {
      const p = Number(value);
      if (p > 0 && p <= 65535) {
        const name = "TCP " + p;
        inferred.add(name);
        add(name);
      }
    }
    for (const f of [
      "package.json",
      "next.config.js",
      "next.config.ts",
      "next.config.mjs",
      "app.py",
      "main.py",
      "server.py",
      "uvicorn.ini",
      "Procfile",
    ]) {
      const path = join(dir, f);
      if (!existsSync(path)) continue;
      let body = readFileSync(path, "utf8");
      if (f === "package.json") {
        try {
          body = Object.values(JSON.parse(body).scripts || {}).join("\n");
        } catch {
          continue;
        }
      }
      if (f === "package.json" || f === "Procfile") {
        for (const line of body.split("\n")) {
          if (!/\b(next|vite|uvicorn|node|react-scripts)\b/.test(line))
            continue;
          for (const match of line.matchAll(
            /(?:^|\s)(?:--port[= ]+|-p +|PORT=)(\d{1,5})\b/g,
          ))
            portMatch(match[1]);
        }
      } else if (f.endsWith(".py")) {
        for (const match of body.matchAll(
          /(?:uvicorn|app)\.run\([^)]*?\bport\s*=\s*(\d{1,5})\b/g,
        ))
          portMatch(match[1]);
      } else
        for (const match of body.matchAll(/^\s*port\s*[:=]\s*(\d{1,5})\b/gm))
          portMatch(match[1]);
    }
    const env: Record<string, string> = Object.create(null);
    for (const f of [".env", ".env.local"])
      if (existsSync(join(dir, f)))
        Object.assign(env, parse(readFileSync(join(dir, f))));
    for (const [k, v] of Object.entries(env)) {
      if (/(^|_)PORT$/.test(k) && /^\d+$/.test(v) && +v > 0 && +v <= 65535)
        add("TCP " + Number(v));
      if (!/^(postgres(ql)?|mysql|rediss?):\/\//i.test(v)) continue;
      try {
        const u = new URL(v),
          kind = u.protocol.startsWith("redis")
            ? "Redis"
            : u.protocol === "mysql:"
              ? "MySQL"
              : "Postgres";
        const host = ["localhost", "127.0.0.1", "[::1]"].includes(
          u.hostname.toLowerCase(),
        )
          ? "local"
          : u.hostname.toLowerCase();
        const port =
          u.port || { Redis: "6379", Postgres: "5432", MySQL: "3306" }[kind];
        const db = u.pathname.slice(1) || (kind === "Redis" ? "0" : u.username);
        add(kind + " #" + id(JSON.stringify([host, port, db])));
      } catch {
        console.error("Skipped invalid connection URL in " + clean(name));
      }
    }
    for (const f of [
      "compose.yaml",
      "compose.yml",
      "docker-compose.yml",
      "docker-compose.yaml",
    ]) {
      if (!existsSync(join(dir, f))) continue;
      const doc = yaml(readFileSync(join(dir, f), "utf8"));
      for (const [key, item] of Object.entries<any>(doc?.volumes ?? {})) {
        const vol = item?.name || (item?.external ? key : null);
        if (typeof vol === "string" && !vol.includes("$"))
          add("Volume #" + id(vol));
      }
      break;
    }
  }
  for (const [resource, owners] of groups) {
    const pids = resource.startsWith("TCP ")
      ? live.get(resource.slice(4))
      : undefined;
    details.push({
      resource,
      projects: [...owners].join(", "),
      ...(pids && describe(pids) ? { process: describe(pids) } : {}),
      state: pids
        ? "Listener PID " + [...pids].join(", ")
        : resource.startsWith("TCP")
          ? live.size
            ? "No listener observed"
            : "PID check inconclusive"
          : "Configured",
    });
    if (owners.size > 1 || (pids && !inferred.has(resource)))
      rows.push({
        resource,
        projects: [...owners].join(", "),
        status: pids
          ? "Listening PID " + [...pids].join(", ")
          : "Shared configuration",
        action: resource.startsWith("TCP")
          ? "Check bind address and owner"
          : "Verify isolation before writes",
      });
  }
  render("Findings · " + dirs.length + " folders", rows);
}
type Request = {
  worker: string;
  start: number;
  end: number;
  method: string;
  url: string;
};
function analyze(files: string[]) {
  const events: Request[] = [];
  for (const [i, file] of files.entries()) {
    const buf = readFileSync(file);
    if (file.endsWith(".zip")) {
      const entries = unzipSync(buf, {
        filter: (e) => e.name.endsWith(".network"),
      });
      for (const bytes of Object.values(entries))
        for (const line of Buffer.from(bytes).toString().split("\n")) {
          if (!line.trim()) continue;
          const s = JSON.parse(line).snapshot;
          if (!s?.request || s.time < 0) continue;
          const start = Date.parse(s.startedDateTime);
          events.push({
            worker: "trace " + (i + 1),
            start,
            end: start + s.time,
            method: s.request.method,
            url: s.request.url,
          });
        }
    } else events.push(...JSON.parse(buf.toString()));
  }
  if (!events.length) throw Error();
  const groups = new Map<string, Request[]>(),
    rows: Row[] = [];
  for (const e of events.sort((a, b) => a.start - b.start)) {
    if (
      !Number.isFinite(e.start) ||
      !Number.isFinite(e.end) ||
      e.end < e.start ||
      !e.worker ||
      !/^[A-Z]+$/.test(e.method)
    )
      throw Error();
    const u = new URL(e.url),
      key = u.origin + u.pathname;
    const active = (groups.get(key) || []).filter((a) => a.end > e.start);
    for (const a of active)
      if (
        a.worker !== e.worker &&
        [a, e].some((x) =>
          ["PATCH", "PUT", "POST", "DELETE"].includes(x.method),
        )
      )
        rows.push({
          resource: "HTTP #" + id(key),
          first: a.worker + " " + a.method,
          second: e.worker + " " + e.method,
          overlap: Math.min(a.end, e.end) - e.start + " ms",
        });
    active.push(e);
    groups.set(key, active);
  }
  render("Possible interference · " + events.length + " requests", rows);
}
try {
  switch (cmd) {
    case "probe":
      await probe();
      break;
    case "demo": {
      const base = fileURLToPath(new URL("../demo/", import.meta.url));
      scan(
        ["auth", "cart"].map((n) => join(base, n)),
        true,
      );
      analyze([join(base, "requests.json")]);
      break;
    }

    case "scan":
    case "doctor":
    case "dashboard":
    case "status": {
      const base = roots();
      const update = () =>
        scan(
          deep || cmd !== "scan"
            ? discover(base)
            : [
                ...new Set(
                  base.flatMap((dir) =>
                    existsSync(join(dir, ".git")) ? discover([dir], 2) : [dir],
                  ),
                ),
              ],
        );
      update();
      if (
        cmd === "dashboard" &&
        !json &&
        !html &&
        process.stdin.isTTY &&
        process.stdout.isTTY
      ) {
        emitKeypressEvents(process.stdin);
        process.stdin.setRawMode(true);
        process.stdin.resume();
        const timer = setInterval(() => {
          try {
            update();
          } catch {
            console.error("Refresh failed");
          }
        }, 4000);
        process.stdin.on("keypress", (_, key) => {
          if (!key) return;
          if (
            key.name === "q" ||
            key.name === "escape" ||
            (key.ctrl && key.name === "c")
          ) {
            clearInterval(timer);
            process.stdin.setRawMode(false);
            process.stdin.pause();
            return;
          }
          if (["left", "right"].includes(key.name)) offset = 0;
          if (key.name === "down")
            offset = Math.min(offset + 1, Math.max(0, pageSize - 1));
          if (key.name === "up") offset = Math.max(0, offset - 1);
          if (key.name === "right") page = (page + 1) % 4;
          if (key.name === "left") page = (page + 3) % 4;
          update();
        });
      }
      break;
    }
    case "verify":
      verifyRuns(paths);
      break;
    case "test":
      analyze(paths);
      break;
    case "witness":
      witness();
      break;
    case "history":
      history();
      break;
    case "monitor":
      monitor();
      break;
    case "--version":
      console.log("0.2.5");
      break;
    default:
      console.log(
        "Collision 0.2.5 | scan [--deep] | doctor | status | dashboard | witness [--duration 5m] | history [session] | probe frontendURL backendURL [--preflight frontendOrigin] | monitor http://127.0.0.1:8000 [--port 8787] | verify records.json | test traces... | demo | --json | --html file",
      );
      if (cmd !== "help" && cmd !== "--help") process.exitCode = 1;
  }
} catch (e) {
  console.error(
    "Could not complete " +
      clean(cmd) +
      " · " +
      ((e as NodeJS.ErrnoException).code ||
        "check arguments, input format and access"),
  );
  process.exitCode = 1;
}
