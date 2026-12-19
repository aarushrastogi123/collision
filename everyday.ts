import { readFileSync, existsSync, lstatSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, basename } from "node:path";
import { parse } from "dotenv";
import { createServer } from "node:net";
import type { Row } from "./audit.js";
function read(dir: string, name: string) {
  const file = join(dir, name);
  if (!existsSync(file)) return "";
  const info = lstatSync(file);
  return info.isFile() && info.size < 1048576 ? readFileSync(file, "utf8") : "";
}
export function environment(dir: string) {
  const sample = [".env.example", ".env.sample", ".env.template"].filter((n) =>
    existsSync(join(dir, n)),
  );
  const declared = new Set(
    sample.flatMap((n) => Object.keys(parse(read(dir, n)))),
  );
  const local = {
    ...parse(read(dir, ".env")),
    ...parse(read(dir, ".env.local")),
  };
  const missing = [...declared].filter((k) => !(local[k] || process.env[k]));
  return {
    sample: sample.join(", ") || "No template",
    checked: declared.size,
    missing,
  };
}
export function tasks(dir: string): Row[] {
  const rows: Row[] = [];
  function add(tool: string, command: string) {
    rows.push({ project: basename(dir), tool, command });
  }
  const pkg = read(dir, "package.json");
  if (pkg)
    try {
      const data = JSON.parse(pkg);
      const lock = [
        "pnpm-lock.yaml",
        "yarn.lock",
        "bun.lock",
        "bun.lockb",
      ].find((f) => existsSync(join(dir, f)));
      const pm = String(data.packageManager || "").split("@")[0];
      const tool = ["npm", "pnpm", "yarn", "bun"].includes(pm)
        ? pm
        : lock
          ? lock.split(/[-.]/)[0]
          : "npm";
      for (const key of Object.keys(data.scripts || {}))
        if (/^[\w.:-]+$/.test(key)) add(tool, tool + " run " + key);
    } catch {
      add("warning", "Check package.json syntax");
    }
  for (const m of read(dir, "Makefile").matchAll(/^([\w.-]+):(?!=)/gm))
    if (!m[1].startsWith(".")) add("make", "make " + m[1]);
  if (read(dir, "Cargo.toml"))
    for (const t of ["build", "test", "run"]) add("Cargo", "cargo " + t);
  if (read(dir, "go.mod")) add("Go", "go test ./...");
  if (
    read(dir, "pyproject.toml").includes("pytest") ||
    read(dir, "requirements.txt").includes("pytest")
  )
    add("Python", "python -m pytest");
  for (const file of [
    "compose.yaml",
    "compose.yml",
    "docker-compose.yml",
    "docker-compose.yaml",
  ])
    if (read(dir, file)) {
      add("Compose", "docker compose ps");
      break;
    }
  return rows;
}
export function changes(dir: string) {
  try {
    const raw = execFileSync(
      "git",
      [
        "--no-optional-locks",
        "-c",
        "core.fsmonitor=false",
        "-C",
        dir,
        "status",
        "--porcelain=v1",
        "--branch",
        "-z",
        "--no-renames",
      ],
      { encoding: "utf8", timeout: 3500, stdio: ["ignore", "pipe", "ignore"] },
    )
      .split("\0")
      .filter(Boolean);
    const branch = raw.shift()?.slice(3) || "Detached";
    return {
      branch,
      files: raw.map((line) => ({
        status: line.slice(0, 2).trim(),
        file: line.slice(3),
      })),
    };
  } catch {
    return { branch: "Git unavailable or outside a repository", files: [] };
  }
}
export async function free(start: number) {
  if (!Number.isInteger(start) || start < 1 || start > 65535) throw Error();
  for (let port = start; port <= Math.min(start + 99, 65535); port++) {
    const available = await new Promise<boolean>((done, reject) => {
      const s = createServer();
      s.once("error", (e: NodeJS.ErrnoException) =>
        ["EADDRINUSE", "EACCES"].includes(e.code || "")
          ? done(false)
          : reject(e),
      );
      s.listen(port, "127.0.0.1", () => s.close(() => done(true)));
    });
    if (available) return port;
  }
  throw Error();
}
