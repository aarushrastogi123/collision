import { readFileSync, existsSync, lstatSync } from "node:fs";
import { join } from "node:path";
export function excluded(dir: string) {
  const path = join(dir, ".collisionignore");
  if (!existsSync(path) || !lstatSync(path).isFile()) return new Set<string>();
  return new Set(
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter((x) => x && !x.startsWith("#")),
  );
}
