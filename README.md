# Collision

Open a terminal in a repository and run **collision**. See the branch, changed files, available tasks, local services and missing environment keys before starting work. No account, AI provider or project configuration required.

## Start here

Install Node.js 22 or newer. From the extracted source folder run

    npm ci
    npm run build
    npm install -g .

Or install the supplied .tgz directly with npm install -g followed by its path. This release is packaged locally. The unrelated npm package named collision is not this tool.

From a project folder try

    collision
    collision tasks
    collision changes
    collision env
    collision ports 3000
    collision free 3000
    collision dashboard --web

The last command prints a private loopback URL. Open it in a browser on this computer. Stop the server with Ctrl+C. The web dashboard refreshes every five seconds and supports filtering, pause and JSON export. It shows host CPU and memory usage. Keep the address and exports private because they include local metadata.

## Choose a command

| Question | Command | Coverage |
| --- | --- | --- |
| What can I run here? | collision tasks | Package scripts, Make targets and suggestions for Cargo, Go, pytest and Compose. Nothing runs automatically. |
| What changed? | collision changes | Git status including untracked entries. No source diffs. |
| What setup is missing? | collision env | Compare .env.example, .env.sample and .env.template keys with .env, .env.local and the current shell. Templates can include optional settings. |
| Who holds a port? | collision ports 3000 8080 | Visible TCP listeners and PIDs. Windows and Linux add executable names when available. Omit numbers for all ports. |
| Which port can I try? | collision free 3000 | Temporarily binds IPv4 loopback from the starting port. Another program can claim it after release. |
| Are services sharing resources? | collision scan --deep | Static configuration hints. Sharing may be intentional. |
| What deserves review? | collision audit | Local inspection of resource overlaps, templates, common API routes, and selected persistence patterns. |
| What happened during my session? | collision witness --duration 5m | Capture filesystem metadata. Then run collision history. |

Run collision --help for command syntax. Use --json for automation. In a large repository add a .collisionignore file with one exact child directory name per line at its parent. This controls recursive discovery and audit. Explicit folder arguments still work. The watcher uses separate built-in exclusions.

## Parallel work

In separate terminals at the same root, register the folders each developer or agent intends to edit. Choose existing directories.

    collision agents --agent editor --scope src
    collision agents --agent reviewer --scope src/components

Run collision agents in a third terminal. Overlapping declared scopes are flagged. The reported PID belongs to the watcher. An observed edit cannot establish who wrote it. Stop each watcher with Ctrl+C. Abandoned registrations expire from the view.

## Audit and CI

    collision audit --html review.html
    collision ci --json

Template keys are advisory by default. Pass --strict-env to treat unset template keys as warnings. CI returns 2 on warnings, 1 on command errors and 0 when no warning was raised. Skipped checks still need review. The included GitHub workflow builds and tests on Windows and Linux and uploads an HTML report. Set appropriate artifact access for your repository.

Audit uses pattern matching for Next.js route handlers, Python decorators, potential timestamp ties and separate writes and cleanup. The Prisma check looks for table and column names in SQL migrations. It cannot prove the current database schema or model renamed and dropped columns reliably. It never applies migrations, executes test scripts, authenticates to databases or sends requests. For live comparisons opt into probe or monitor.

## Read-only MCP integration

Configure a stdio client with command node and arguments consisting of the absolute path to dist/cli.js, mcp, and the absolute trusted workspace path. The available tools are collision_today, collision_tasks, collision_changes, collision_env and collision_audit. They accept no dynamic paths or shell commands. The client receives project metadata including filenames and environment key names. Use trusted workspaces and review your client's data handling.

## Additional diagnostics

Use absolute paths if needed. With no folder arguments scan and witness use the current directory and discover linked worktrees when launched at a Git root. To run from another folder use the absolute path to dist/cli.js. Add --json for newline-delimited report objects. No uploads or automatic changes.

### Scan
Compares .env then .env.local, literal PORT and *_PORT values, PostgreSQL, MySQL and Redis URLs, and explicit or external top-level Compose volume names. No interpolation or container inspection. Any matching TCP listener PID can be the intended service. Check bind addresses and whether a port is a client destination before changing anything. Windows uses netstat, Linux uses /proc with an lsof fallback and other platforms need lsof. Restricted permissions can hide listeners. Configuration IDs use a local random key stored in resource.key. Keep it private. IDs are temporary if storage is inaccessible. HTTP identifiers remain temporary.

### Witness
Shows live file events until Ctrl+C. Filenames and folder names are visible. Events may repeat or be missed. No attribution, history, content capture or rollback.

### Test
Use trusted local Playwright trace ZIPs from the same parallel run, one per test. Enable trace recording for all workers, including passing tests. Trace numbers follow argument order. ZIPs are read into memory. The parser expects .network snapshot records with startedDateTime and time in milliseconds. Alternatively supply a JSON array as in demo/requests.json with non-sensitive worker labels and timestamps in milliseconds on a common clock.

Two different traces or workers using the same origin and path during overlapping intervals are flagged when one uses POST, PUT, PATCH or DELETE. Query strings, bodies and account identities are ignored. This can flag unrelated requests and miss sequential interference. Compare the two traces locally and rerun with separate fixtures to investigate. Keep traces private.

Supported test targets are Windows and Linux with Node 22 and 24. Listener details depend on operating system permissions. Unknown PIDs indicate limited visibility.


## Storage and port checks in 1.0

Set COLLISION_HOME to the same writable absolute directory in each shell to override storage. Witness prints its session path. Without an override Windows also checks the current legacy LOCALAPPDATA location. A deleted sandbox log cannot be reconstructed. Restricted scans label incomplete listener inventory.

Literal ports in selected npm scripts, Procfile, Next config, Python app/main/server entry points and uvicorn.ini are hints. Dynamic values can be missed. A PID on an inferred port does not prove the process belongs to the project. A single inferred port in use is shown in inventory without flagging a conflict.

### Session status
Timed sessions finish as completed. Handled signals and watcher errors are interrupted with a reason. Without an end record, a missing PID suggests abandoned. A live PID and a recent log heartbeat suggest active. After 35 seconds without an update a surviving PID is marked stale. Older sessions without heartbeat metadata may be unknown. PID reuse and permissions can affect this estimate. Malformed lines are skipped with a warning. Tests use private temporary history.


### Compare read-only local endpoints

    collision probe http://127.0.0.1:3000 http://127.0.0.1:8080/health
    collision probe http://127.0.0.1:3000 http://127.0.0.1:8080/api/items --preflight http://127.0.0.1:3000

Use only endpoints you know are safe to read. Each command defaults to five rounds (adjust with --rounds 1 through 25) of two individual requests and a concurrent pair. The first URL receives GET. The second receives GET unless --preflight specifies the frontend origin, which sends OPTIONS checking permission for POST with Authorization and Content-Type. No POST, cookies, tokens or request bodies are sent. HTTP loopback only, no redirects or query strings. Responses above 2 MiB or taking over four seconds count as failures.

Use --json for separate timing fields. Exit 2 indicates a baseline failure, a changed response body after a stable baseline, failed paired check, new paired status or incomplete client overlap. Median latency is descriptive. Client timing cannot establish simultaneous server execution, data integrity or write safety.

### Check recorded concurrency results

Run `collision verify records.json` on a JSON array. Each record needs a non-sensitive group label, integer batch and worker IDs, numeric start and end from the same monotonic clock per batch, and JSON expected and actual values. Optional mode is serial or parallel (default). Use one entry per worker per batch. Example:

```json
[
 {"group":"model","batch":0,"worker":0,"start":1,"end":5,"expected":true,"actual":true},
 {"group":"model","batch":0,"worker":1,"start":2,"end":6,"expected":true,"actual":true}
]
```

Exit 2 means a mismatch, a parallel batch without any overlapping pair, or overlap in a serial control. Operation timing does not establish simultaneous SQL execution. This command analyzes existing data offline. Supply precomputed checks for sensitive results or tolerance comparisons.



