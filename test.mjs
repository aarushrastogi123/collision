import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { zipSync } from "fflate";
import { once } from "node:events";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
const dir = mkdtempSync(tmpdir() + "/collision-check-");
process.env.COLLISION_HOME = dir + "/isolated-history";
const run = (...args) =>
  execFileSync(process.execPath, ["dist/cli.js", ...args, "--json"], {
    encoding: "utf8",
  });
test("four resources, redacted", () => {
  const out = run("scan", "demo/auth", "demo/cart");
  assert.equal(JSON.parse(out).rows.length, 4);
  assert.doesNotMatch(out, /private-example|shop_data|postgres:\/\//);
});
test("listener PID", async () => {
  const s = createServer().listen(0, "127.0.0.1");
  await once(s, "listening");
  try {
    writeFileSync(dir + "/.env", "PORT=" + s.address().port);
    assert.ok(
      JSON.parse(run("scan", dir)).rows[0].status.includes(String(process.pid)),
    );
  } finally {
    s.close();
  }
});
test("Playwright network records", () => {
  function trace(n, method, start) {
    const path = dir + "/" + n + ".zip";
    const snapshot = {
      startedDateTime: new Date(start).toISOString(),
      time: 100,
      request: { method, url: "https://example.org/profile?secret=hidden" },
    };
    writeFileSync(
      path,
      zipSync({ "0-trace.network": Buffer.from(JSON.stringify({ snapshot })) }),
    );
    return path;
  }
  const a = trace(1, "GET", 0);
  assert.equal(JSON.parse(run("test", a, trace(2, "GET", 50))).rows.length, 0);
  assert.equal(
    JSON.parse(run("test", a, trace(2, "POST", 100))).rows.length,
    0,
  );
  const out = run("test", a, trace(2, "DELETE", 50));
  assert.equal(JSON.parse(out).rows[0].overlap, "50 ms");
  assert.doesNotMatch(out, /hidden|profile/);
});
test("watch file", { timeout: 6000 }, async () => {
  const p = spawn(process.execPath, ["dist/cli.js", "witness", dir, "--json"]);
  try {
    await once(p.stderr, "data");
    writeFileSync(dir + "/seen.txt", "hello");
    assert.match(String((await once(p.stdout, "data"))[0]), /seen.txt/);
  } finally {
    p.kill();
  }
});

test("discovery and HTML", () => {
  const file = dir + "/report.html";
  const result = JSON.parse(run("scan", "demo", "--deep", "--html", file));
  assert.equal(result.inventory.length, 3);
  assert.equal(result.rows.length, 4);
  assert.doesNotMatch(readFileSync(file, "utf8"), /private-example/);
});
import { readFileSync } from "node:fs";
import http from "node:http";
test("timed session history", () => {
  const env = { ...process.env, COLLISION_HOME: dir };
  const call = (...args) =>
    execFileSync(process.execPath, ["dist/cli.js", ...args, "--json"], {
      env,
      encoding: "utf8",
    });
  call("witness", "demo", "--duration", "1s");
  assert.equal(JSON.parse(call("history")).rows[0].events, 0);
});
test("HTTP overlap", { timeout: 8000 }, async () => {
  const s = http
    .createServer((req, res) => setTimeout(() => res.end("ok"), 300))
    .listen(0, "127.0.0.1");
  await once(s, "listening");
  const tmp = createServer().listen(0, "127.0.0.1");
  await once(tmp, "listening");
  const port = tmp.address().port;
  tmp.close();
  const p = spawn(process.execPath, [
    "dist/cli.js",
    "monitor",
    "http://127.0.0.1:" + s.address().port,
    "--port",
    String(port),
    "--json",
  ]);
  try {
    await once(p.stderr, "data");
    let output = "";
    p.stdout.on("data", (b) => (output += b));
    await Promise.all(
      ["PATCH", "GET"].map(async (method) =>
        assert.equal(
          await (
            await fetch("http://127.0.0.1:" + port + "/sensitive", { method })
          ).text(),
          "ok",
        ),
      ),
    );
    await new Promise((r) => setTimeout(r, 150));
    assert.match(output, /"possibleOverlap":"1 /);
    assert.doesNotMatch(output, /sensitive/);
  } finally {
    p.kill();
    s.close();
  }
});

test(
  "history survives separate processes and changed LocalAppData",
  { timeout: 8000 },
  async () => {
    const env = {
      ...process.env,
      COLLISION_HOME: dir + "/store",
      LOCALAPPDATA: dir + "/sandbox",
    };
    const p = spawn(
      process.execPath,
      ["dist/cli.js", "witness", dir, "--duration", "2s", "--json"],
      { env },
    );
    const done = once(p, "exit");
    await once(p.stderr, "data");
    writeFileSync(dir + "/tracked.txt", "sample");
    assert.equal((await done)[0], 0);
    env.LOCALAPPDATA = dir + "/host";
    const load = (...args) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          ["dist/cli.js", "history", ...args, "--json"],
          { env, encoding: "utf8" },
        ),
      ).rows;
    const [entry] = load();
    assert.ok(entry.events > 0);
    assert.ok(load(entry.session).some((x) => x.file === "tracked.txt"));
  },
);
test("script and Python ports plus stable private identifiers", () => {
  writeFileSync(
    dir + "/package.json",
    JSON.stringify({ scripts: { dev: "next dev --port 4317" } }),
  );
  writeFileSync(dir + "/app.py", "uvicorn.run(app, port=8001)");
  writeFileSync(dir + "/.env", "DATABASE_URL=postgres://localhost/shop");
  const get = () => JSON.parse(run("scan", dir)).details.map((x) => x.resource);
  const first = get();
  assert.ok(first.includes("TCP 4317") && first.includes("TCP 8001"));
  assert.deepEqual(first, get());
});

import { mkdirSync, renameSync, unlinkSync } from "node:fs";
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
test(
  "persist create, edit, rename and removal in exact live order",
  { timeout: 10000 },
  async () => {
    const folder = dir + "/events";
    mkdirSync(folder);
    const p = spawn(process.execPath, [
      "dist/cli.js",
      "witness",
      folder,
      "--duration",
      "3s",
      "--json",
    ]);
    const exit = once(p, "close");
    let live = "";
    p.stdout.on("data", (b) => (live += b));
    await once(p.stderr, "data");
    const current = JSON.parse(run("history")).rows[0];
    assert.equal(current.status, "active");
    const a = folder + "/a.txt",
      b = folder + "/b.txt";
    for (const op of [
      () => writeFileSync(a, "first"),
      () => writeFileSync(a, "second"),
      () => renameSync(a, b),
      () => unlinkSync(b),
    ]) {
      const before = live.length;
      op();
      await pause(250);
      assert.ok(live.length > before);
    }
    assert.equal((await exit)[0], 0);
    const saved = JSON.parse(run("history", current.session)).rows;
    const observed = live
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l).rows[0]);
    assert.deepEqual(saved.slice(1), observed);
    assert.equal(saved.at(-1).events, observed.length - 1);
    assert.equal(saved.at(-1).reason, "timeout");
    assert.equal(JSON.parse(run("history")).rows[0].status, "completed");
    console.log("persisted events:", saved.length - 2);
  },
);
test("legacy, partial and abandoned sessions", () => {
  const base = process.env.COLLISION_HOME + "/sessions/";
  mkdirSync(base, { recursive: true });
  writeFileSync(
    base + "1-999999.jsonl",
    '{"session":"1-999999","start":"old"}\n{"file":"saved"}\n{"fi',
  );
  writeFileSync(
    base + "2-999999.jsonl",
    '{"session":"2-999999","start":"old"}\n{"end":"then"}\n',
  );
  const all = JSON.parse(run("history")).rows;
  const old = all.find((x) => x.session === "1-999999");
  assert.equal(old.events, 1);
  assert.equal(old.status, "abandoned");
  assert.equal(all.find((x) => x.session === "2-999999").status, "completed");
});
test("shared vs separate configurations", async () => {
  const folders = ["left", "right"].map((n) => dir + "/" + n);
  const s = createServer().listen(0, "127.0.0.1");
  await once(s, "listening");
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  function setup(f, id) {
    writeFileSync(
      f + "/.env",
      "PORT=" +
        (port + id) +
        "\nDATABASE_URL=postgres://localhost/shop" +
        id +
        "\nREDIS_URL=redis://localhost/" +
        id,
    );
    writeFileSync(
      f + "/compose.yaml",
      "volumes:\n  data:\n    name: store" + id,
    );
  }
  for (const f of folders) {
    mkdirSync(f);
    setup(f, 0);
  }
  const kinds = JSON.parse(run("scan", ...folders))
    .rows.map((r) => r.resource.split(" ")[0])
    .sort();
  assert.deepEqual(kinds, ["Postgres", "Redis", "TCP", "Volume"]);
  setup(folders[1], 1);
  assert.deepEqual(JSON.parse(run("scan", ...folders)).rows, []);
});
test("default Git root scan discovers nested services without scanning generated folders", () => {
  const root = dir + "/repo";
  for (const part of [
    ".git",
    "web/backend",
    "web/.next",
    "web/node_modules/pkg",
  ])
    mkdirSync(root + "/" + part, { recursive: true });
  writeFileSync(
    root + "/web/package.json",
    JSON.stringify({ scripts: { dev: "next dev --port 4317" } }),
  );
  writeFileSync(root + "/web/backend/app.py", "uvicorn.run(app,port=8001)");
  writeFileSync(root + "/web/.next/.env", "PORT=4317");
  writeFileSync(root + "/web/node_modules/pkg/.env", "PORT=8001");
  const result = JSON.parse(run("scan", root));
  assert.equal(result.inventory.length, 3);
  assert.deepEqual(
    result.details
      .filter((d) => d.resource)
      .map((d) => d.resource)
      .sort(),
    ["TCP 4317", "TCP 8001"],
  );
  assert.equal(result.rows.length, 0);
});
test("probe detects paired failures and denied preflights without sending POST", async () => {
  let active = 0;
  const methods = new Set();
  const s = http
    .createServer((req, res) => {
      methods.add(req.method);
      const failed = active > 0 && req.method === "GET";
      active++;
      setTimeout(() => {
        active--;
        res.writeHead(failed ? 503 : 200);
        res.end("ok");
      }, 50);
    })
    .listen(0, "127.0.0.1");
  await once(s, "listening");
  const url = "http://127.0.0.1:" + s.address().port;
  async function check(...args) {
    const p = spawn(process.execPath, [
      "dist/cli.js",
      "probe",
      url,
      url + "/check",
      "--json",
      ...args,
    ]);
    let out = "";
    p.stdout.on("data", (b) => (out += b));
    assert.equal((await once(p, "close"))[0], 2);
    return JSON.parse(out).rows;
  }
  try {
    const r = await check();
    assert.equal(r[0].soloFailures + r[1].soloFailures, 0);
    assert.ok(r[0].pairedFailures + r[1].pairedFailures > 0);
    const cors = await check("--preflight", url);
    assert.equal(cors[1].soloFailures, 5);
    assert.deepEqual([...methods], ["GET", "OPTIONS"]);
  } finally {
    s.close();
  }
});
test("verify checks output isolation and requires measured overlap", () => {
  const file = dir + "/runs.json";
  const a = {
    group: "write",
    worker: 0,
    batch: 1,
    start: 0,
    end: 10,
    expected: { token: "private-marker" },
    actual: { token: "private-marker" },
  };
  function check(b) {
    writeFileSync(file, JSON.stringify([a, { ...a, worker: 1, ...b }]));
    try {
      return [0, run("verify", file)];
    } catch (e) {
      return [e.status, String(e.stdout)];
    }
  }
  const good = check({ start: 2 });
  assert.equal(good[0], 0);
  assert.doesNotMatch(good[1], /private-marker/);
  assert.match(check({ start: 11, end: 12 })[1], /Timing inconclusive/);
  const bad = check({ actual: {} });
  assert.equal(bad[0], 2);
  assert.match(bad[1], /Mismatch/);
});
const fixture = dir + "/workspace";
test("generic workspace, nested tasks and environment checks", () => {
  for (const name of ["api", "tools", "native", "ignored"])
    mkdirSync(fixture + "/" + name, { recursive: true });
  writeFileSync(
    fixture + "/package.json",
    JSON.stringify({
      packageManager: "pnpm@9",
      scripts: { dev: "echo private-marker" },
    }),
  );
  writeFileSync(fixture + "/tools/go.mod", "module tools");
  writeFileSync(fixture + "/native/Cargo.toml", "[package]");
  writeFileSync(fixture + "/api/requirements.txt", "pytest");
  writeFileSync(
    fixture + "/api/.env.example",
    "TEST_DEMO_KEY=private-marker\nMISSING_FOR_COLLISION_TEST=",
  );
  writeFileSync(fixture + "/api/.env", "TEST_DEMO_KEY=private-value");
  writeFileSync(fixture + "/ignored/.env.example", "IGNORED_SECRET=");
  writeFileSync(fixture + "/.collisionignore", "ignored");
  const output = run("today", fixture);
  assert.doesNotMatch(output, /private-marker|private-value|IGNORED_SECRET/);
  assert.match(output, /MISSING_FOR_COLLISION_TEST/);
  for (const command of [
    "go test",
    "cargo build",
    "pnpm run dev",
    "python -m pytest",
  ])
    assert.ok(output.includes(command));
  assert.equal(JSON.parse(output).inventory.length, 4);
  assert.match(run("ci", fixture), /MISSING_FOR_COLLISION_TEST/);
  assert.throws(() => run("ci", fixture, "--strict-env"), { status: 2 });
});
test("generic audit isolates rule findings from secrets", () => {
  const f = dir + "/appdemo";
  mkdirSync(f + "/migrations/initial", { recursive: true });
  writeFileSync(
    f + "/route.ts",
    'export async function POST(){ db.create({}); db.findMany({orderBy: {createdAt:"desc"}});db.deleteMany({}) }',
  );
  writeFileSync(
    f + "/schema.prisma",
    "model Event {\n id String @id\n content Json?\n}",
  );
  writeFileSync(
    f + "/migrations/initial/migration.sql",
    'CREATE TABLE "Event" ("id" TEXT);',
  );
  const out = run("audit", f);
  assert.match(out, /Timestamp-only/);
  assert.match(out, /Event.content/);
  assert.doesNotMatch(out, /Event.id/);
});
test("port owner and alternative port", async () => {
  const s = createServer().listen(0, "127.0.0.1");
  await once(s, "listening");
  try {
    const port = s.address().port;
    assert.ok(
      JSON.parse(run("ports", String(port))).rows[0].pid.includes(
        String(process.pid),
      ),
    );
    assert.ok(JSON.parse(run("free", String(port))).rows[0].port > port);
  } finally {
    s.close();
  }
});
test("agent watchers flag overlapping scopes", { timeout: 15000 }, async () => {
  const children = [];
  try {
    for (const scope of [".", "api"]) {
      const p = spawn(process.execPath, [
        "dist/cli.js",
        "agents",
        fixture,
        "--agent",
        "test" + children.length,
        "--scope",
        scope,
        "--json",
      ]);
      children.push(p);
      await once(p.stdout, "data");
    }
    const data = JSON.parse(run("agents", fixture)).rows;
    assert.equal(data.length, 2);
    assert.ok(data.every((r) => r.state === "Overlapping scope"));
  } finally {
    children.forEach((p) => p.kill());
  }
});
test(
  "loopback dashboard protects snapshot and redacts values",
  { timeout: 18000 },
  async () => {
    const p = spawn(process.execPath, [
      "dist/cli.js",
      "dashboard",
      "--web",
      fixture,
    ]);
    try {
      const url = String((await once(p.stdout, "data"))[0]).trim();
      assert.equal((await fetch(new URL("/", url))).status, 404);
      const html = await (await fetch(url)).text();
      assert.match(html, /Export JSON/);
      new Function(html.split("<script>")[1].split("</script>")[0]);
      const state = await (await fetch(url + "state")).json();
      assert.equal(state.inventory.length, 4);
      assert.doesNotMatch(JSON.stringify(state), /private-value/);
    } finally {
      p.kill();
    }
  },
);
test("MCP stdio discovery and tool call", { timeout: 20000 }, async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } =
    await import("@modelcontextprotocol/sdk/client/stdio.js");
  const client = new Client({ name: "smoke", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["dist/cli.js", "mcp", fixture],
        env: { ...process.env },
      }),
    );
    assert.equal((await client.listTools()).tools.length, 5);
    const result = await client.callTool({
      name: "collision_tasks",
      arguments: {},
    });
    assert.match(result.content[0].text, /cargo build/);
  } finally {
    await client.close();
  }
});
test("Vite, Express and implicit Next ports are found without executing project code", () => {
  const root = dir + "/ports-app";
  for (const folder of ["frontend", "backend", "web"]) {
    mkdirSync(root + "/" + folder, { recursive: true });
    writeFileSync(root + "/" + folder + "/package.json", "{}");
  }
  writeFileSync(
    root + "/frontend/vite.config.ts",
    "throw Error(); export default {server: {port: 5231}, preview: {port: 4455}}",
  );
  writeFileSync(
    root + "/backend/index.js",
    "const PORT=process.env.PORT || 5052; app.listen(PORT, handler)",
  );
  writeFileSync(
    root + "/web/package.json",
    JSON.stringify({ scripts: { dev: "next dev" } }),
  );
  const scan = () =>
    JSON.parse(run("scan", root, "--deep"))
      .details.map((r) => r.resource)
      .filter(Boolean)
      .sort();
  assert.deepEqual(scan(), ["TCP 3000", "TCP 5052", "TCP 5231"]);
  writeFileSync(root + "/backend/.env", "PORT=5053");
  assert.deepEqual(scan(), ["TCP 3000", "TCP 5053", "TCP 5231"]);
});
test("unexpected runtime on an inferred application port", async () => {
  const { unexpectedListener } = await import("./dist/everyday.js");
  assert.deepEqual(unexpectedListener("Express", ["postgres.exe"]), [
    "postgres.exe",
  ]);
  assert.deepEqual(unexpectedListener("Next.js", ["node.exe"]), []);
  assert.deepEqual(unexpectedListener("Python", ["python.exe", ""]), []);
  assert.deepEqual(unexpectedListener("Go", ["custom.exe"]), []);
});
