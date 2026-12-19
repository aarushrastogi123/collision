import { readFileSync, readdirSync, readlinkSync } from "node:fs";
export function linuxListeners() {
  const sockets = new Map<string, string>();
  const ports = new Map<string, Set<string>>();
  let accessible = false;
  for (const name of ["tcp", "tcp6"]) {
    let lines: string[];
    try {
      lines = readFileSync("/proc/net/" + name, "utf8").split("\n");
      accessible = true;
    } catch {
      continue;
    }
    for (const line of lines) {
      const fields = line.trim().split(/\s+/);
      if (fields[3] !== "0A" || !fields[9]) continue;
      const port = String(parseInt(fields[1].split(":")[1], 16));
      sockets.set(fields[9], port);
      if (!ports.has(port)) ports.set(port, new Set());
    }
  }
  if (!accessible) throw Error("procfs unavailable");
  for (const pid of readdirSync("/proc").filter((n) => /^\d+$/.test(n))) {
    const base = "/proc/" + pid + "/fd/";
    let files: string[];
    try {
      files = readdirSync(base);
    } catch {
      continue;
    }
    for (const fd of files) {
      try {
        const socket = readlinkSync(base + fd).match(/^socket:\[(\d+)\]$/);
        if (socket) {
          const p = sockets.get(socket[1]);
          if (p) ports.get(p)!.add(pid);
        }
      } catch {
        continue;
      }
    }
  }
  for (const owners of ports.values()) if (!owners.size) owners.add("unknown");
  return ports;
}
