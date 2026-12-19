import { existsSync, readFileSync, readdirSync, lstatSync } from "node:fs";
import { join, relative, basename } from "node:path";
import { excluded } from "./excludes.js";
export type Row = Record<string, string | number>;
export function audit(dirs: string[], ignored: RegExp) {
  const rows: Row[] = [];
  const seen = new Set<string>();
  let count = 0;
  for (const dir of dirs) {
    function add(level: string, file: string, check: string, action: string) {
      rows.push({
        level,
        file: basename(dir) + "/" + relative(dir, file).replaceAll("\\", "/"),
        check,
        action,
      });
    }
    function text(f: string) {
      if (!existsSync(f)) return "";
      const st = lstatSync(f);
      return st.isFile() && st.size < 1_000_000 ? readFileSync(f, "utf8") : "";
    }
    function walk(folder: string, depth: number) {
      if (depth > 8 || seen.has(folder) || count > 4000) return;
      seen.add(folder);
      const skip = excluded(folder);
      for (const ent of readdirSync(folder, { withFileTypes: true })) {
        if (skip.has(ent.name)) continue;
        const file = join(folder, ent.name);
        if (
          ent.name.startsWith(".") ||
          ignored.test(ent.name) ||
          /^(dataset|generated|models|data)$/.test(ent.name)
        )
          continue;
        if (ent.isDirectory()) {
          walk(file, depth + 1);
          continue;
        }
        if (
          !ent.isFile() ||
          !/^(route|page)\.[jt]sx?$|\.py$|schema\.prisma$|^package\.json$/.test(
            ent.name,
          )
        )
          continue;
        if (++count > 4000) {
          add(
            "skip",
            file,
            "File limit reached",
            "Run audit on a smaller folder",
          );
          return;
        }
        const src = text(file);
        if (!src) continue;
        if (ent.name === "package.json") {
          const scripts = JSON.parse(src).scripts || {};
          if (scripts.test)
            add(
              "info",
              file,
              "Test script available",
              "Review before running npm test",
            );
        }
        if (/\.py$/.test(file)) {
          for (const m of src.matchAll(
            /@(?:app|router)\.(get|post|put|patch|delete)\(["']([\w/{:}.-]+)["']/g,
          ))
            add(
              "info",
              file,
              m[1].toUpperCase() + " " + m[2],
              "Declared Python route",
            );
          if (/import torch\b/.test(src))
            add(
              "skip",
              file,
              "PyTorch inference",
              "Supply serial and paired fixture results to collision verify",
            );
        }
        if (/^route\./.test(ent.name)) {
          for (const m of src.matchAll(
            /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g,
          ))
            add("info", file, m[1], "Declared Next.js route");
          if (
            /orderBy:\s*\{\s*createdAt:\s*["']desc["']\s*,?\s*\}/.test(src) &&
            src.includes("deleteMany(")
          )
            add(
              "warn",
              file,
              "Timestamp-only retention",
              "Add a deterministic insertion sequence and test tied timestamps",
            );
          if (
            /\.create\(/.test(src) &&
            src.includes("deleteMany(") &&
            !src.includes("$transaction")
          )
            add(
              "warn",
              file,
              "Separate write and cleanup calls",
              "Check transaction boundaries and concurrent writes per user",
            );
        }
        if (ent.name === "schema.prisma") {
          const base = join(folder, "migrations");
          const sql =
            existsSync(base) && lstatSync(base).isDirectory()
              ? readdirSync(base, { withFileTypes: true })
                  .filter((d) => d.isDirectory())
                  .map((d) => text(join(base, d.name, "migration.sql")))
                  .join("\n")
              : "";
          if (!sql) {
            add(
              "skip",
              file,
              "No SQL migration files",
              "Check migration source",
            );
            continue;
          }
          for (const model of src.matchAll(/model\s+(\w+)\s*\{([^}]+)\}/g)) {
            const table = model[2].match(/@@map\("([^"]+)"\)/)?.[1] || model[1];
            const statements = sql
              .split(";")
              .filter((q) => q.includes('TABLE "' + table + '"'))
              .join("\n");
            if (!statements) {
              add(
                "warn",
                file,
                "No migration for " + table,
                "Check table mapping and migration history",
              );
              continue;
            }
            for (const col of model[2].matchAll(
              /^\s*(\w+)\s+(?:String|Int|Float|Json|Boolean|DateTime|Decimal|BigInt|Bytes)\??[ \t]*(.*)$/gm,
            )) {
              const name = col[2].match(/@map\("([^"]+)"\)/)?.[1] || col[1];
              if (!statements.includes('"' + name + '"'))
                add(
                  "warn",
                  file,
                  "Migration missing " + table + "." + name,
                  "Compare schema and applied migrations before deploying",
                );
            }
          }
        }
      }
    }
    walk(dir, 0);
  }
  return rows;
}
