![Collision — See what’s using your ports.](assets/banner.png)

# Collision

**Find the process using a port, see which projects share a database, and pick a free port without stopping anything.**

Collision is a local CLI for developers who switch between repos, run multiple services, or work in parallel Git worktrees. It reads configuration and compares it with the TCP listeners your operating system can see.

[Quick start](#quick-start) · [Dashboard](#dashboard) · [Command guide](docs/commands.md) · [Contributing](CONTRIBUTING.md)

## Quick start

Requires Node.js 22 or newer. Tested on Windows and Linux with Node 22 and 24.

From a source checkout, run the bundled demo with no running services.

```sh
npm ci
npm run build
node dist/cli.js demo
```

To use `collision` from any project, run `npm install -g .` from the checkout. If you downloaded the release archive, install it directly instead.

```sh
npm install -g ./collision-local-1.0.0.tgz
```

The package is **collision-local**. Its terminal command is **collision**. The unscoped npm package named `collision` is unrelated.

## When your dev server won’t start

Your API expects port 5000. Before killing a process, find out what it does.

```sh
collision ports 5000
collision free 5000
```

A typical result looks like this.

```text
  COLLISION   /   TCP / visible   ·   1

  TCP 5000   9776   |   postgres.exe

  COLLISION   /   Available now   ·   1

  127.0.0.1   5001   |   Released after check
```

Here PostgreSQL owns 5000. You can leave it running and configure your API to try 5001. Collision releases the test port immediately, so another process can still claim it.

## Start your day in any repo

| Run | What you get |
| --- | --- |
| `collision` | Branch, changed files, services, tasks and warnings in one view |
| `collision tasks` | Commands from package scripts, Make, Go, Rust, Python and Compose |
| `collision env` | Unset template keys, with values hidden |
| `collision scan --deep` | Potentially shared ports, databases, Redis instances and Docker volumes |
| `collision audit` | Resource findings plus selected API and database code checks |
| `collision witness --duration 5m` | A timed record of filesystem events, available through `collision history` |

Template keys are advisory by default. Some projects list several providers and require only one. Use `collision ci --strict-env` when every declared key is required.

## Dashboard

```sh
collision dashboard --web
```

Open the private loopback URL printed in your terminal. Filter rows, pause refresh or export a JSON snapshot. Press Ctrl+C in the terminal to stop the server.

![Collision showing two demo services sharing a TCP port, PostgreSQL, Redis and a Docker volume](assets/dashboard.png)

The screenshot uses the bundled demo. A shared resource is a reason to check your setup. It may be intentional.

Prefer the terminal? Run `collision dashboard` and use the arrow keys to explore. Press **R** to refresh or **Q** to exit.

## Working in parallel

- **Two branches** — run `collision scan ../api-main ../api-feature` to compare local resources.
- **Two developers or agents** — use `collision agents --agent editor --scope src` to declare a folder, then `collision agents` to check for overlapping scopes. Filesystem events alone cannot identify who made an edit.
- **Two endpoints** — use `collision probe` with two safe loopback HTTP URLs to compare individual and paired requests. It does send requests.
- **CI** — run `collision ci --json`. Exit code 0 means no warnings, 2 means review findings, and 1 means a command error. Skipped checks still need review.

[Explore trace analysis, local monitoring and the read-only MCP tools →](docs/commands.md)

## What stays local

Ordinary scans do not upload your source, start project scripts, connect to your databases or terminate processes. Resource identifiers use a private local key. Restricted environments can hide listeners. An empty report cannot prove isolation.

Reports may contain file paths, environment key names and process metadata. Review exports before sharing. Witness keeps event metadata until you remove its logs. Only run the monitor against trusted local test services.

## Project

[Release checks](RELEASE-TESTS.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [MIT license](LICENSE)

Built by [Aarush Rastogi](https://github.com/aarushrastogi123).
