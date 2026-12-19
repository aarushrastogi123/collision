import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  mkdtempSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const read = (f) => readFileSync(f, "utf8");
const pkg = JSON.parse(read("package.json"));
const dest = resolve(process.argv[2] || "release");
mkdirSync(dest, { recursive: true });
const stage = mkdtempSync(join(dest, "stage-"));
const base = pkg.homepage;
const md = read("README.md");
for (const [, file] of md.matchAll(/\]\(([^)]+)\)/g)) {
  if (!/^(https:|#)/.test(file)) readFileSync(file);
}
const body =
  md.slice(0, md.indexOf("From a source checkout")) +
  "Install the CLI globally or try the bundled demo without a global install.\n\n```sh\nnpm install -g collision-local\ncollision demo\n```\n\nFor a one-time run use `npx --yes collision-local demo`.\n\n" +
  md.slice(md.indexOf("The package is **"));
const registry = body
  .replace(
    /\]\(assets\//g,
    "](https://raw.githubusercontent.com/" +
      base.split("github.com/")[1] +
      "/main/assets/",
  )
  .replace(/\]\((?!https:|#)/g, "](" + base + "/blob/main/");
writeFileSync(join(stage, "README.md"), registry);
const files = [
  "LICENSE",
  "CHANGELOG.md",
  "docs/commands.md",
  "demo/requests.json",
  ...["auth", "cart"].flatMap((d) =>
    [".env", "compose.yaml"].map((f) => "demo/" + d + "/" + f),
  ),
  ...[
    "agents",
    "audit",
    "checks",
    "cli",
    "everyday",
    "excludes",
    "help",
    "linux",
    "mcp",
    "web",
  ].map((n) => "dist/" + n + ".js"),
];
for (const f of files) {
  if (f.endsWith(".env"))
    assert.equal(
      read(f).replaceAll("\r", "").trim(),
      "PORT=3000\nDATABASE_URL=postgres://demo:private-example@localhost/shop\nREDIS_URL=redis://localhost/0",
      "Unexpected fixture contents",
    );
  const path = join(stage, f);
  mkdirSync(resolve(path, ".."), { recursive: true });
  copyFileSync(f, path);
}
delete pkg.devDependencies;
delete pkg.scripts;
pkg.files = files;
writeFileSync(join(stage, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
const [pack] = JSON.parse(
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      "pack",
      "--json",
      "--ignore-scripts",
      "--pack-destination",
      dest,
    ],
    { cwd: stage, encoding: "utf8" },
  ),
);
assert.deepEqual(
  pack.files.map((f) => f.path).sort(),
  [...files, "package.json", "README.md"].sort(),
);
console.log(pack.filename, pack.entryCount + " verified files", pack.integrity);
