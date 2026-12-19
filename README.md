# Collision 0.2.5

Local TypeScript CLI for Node 22+. Run npm ci and npm run build, then npm install -g . or replace collision with node dist/cli.js below.

    collision doctor
    collision scan --deep
    collision status
    collision dashboard
    collision scan --deep --html report.html
    collision witness --duration 5m
    collision history
    collision history 1797663989662-32088
    collision monitor http://127.0.0.1:8000 --port 8787
    collision test first.zip second.zip
    collision demo

Doctor and status both show nested projects, supported resources, visible host TCP ports with PIDs and potential conflicts. Scan omits the full listener table. At Git roots it also checks two levels of nested projects. Use --deep for deeper discovery or folders without Git. Windows process names come from tasklist when available. A process name alone cannot establish workspace ownership. Discovery checks common manifests and environment files up to eight levels and 2500 directories, skipping hidden and common generated folders. Dashboard refreshes every four seconds in interactive terminals. Use left/right to change tabs, up/down to scroll, R and Q. Noninteractive runs print one snapshot. Use --json for structured output. Scan, doctor, status and test accept --html with a new filename. Reports can include project names and local ports. Keep them private.

Witness records timestamps, folder names, relative filenames and event types under %USERPROFILE%\AppData\Local\.collision\sessions on Windows or ~/.collision/sessions elsewhere. Logs remain until manually removed. No file contents or author attribution. Durations use whole seconds, minutes or hours. Without duration press Ctrl+C. History lists the last 20 sessions across projects. Pass an actual session ID to see details.

Monitor is an opt-in loopback HTTP proxy for trusted local test services. Replace 8000 with your actual backend port. Send test requests through http://127.0.0.1:8787 instead of directly to the backend. Requests including headers and bodies are forwarded. Only timing, status, method and temporary resource identifiers are displayed. No automatic capture, HTTPS or WebSockets. Use disposable test data. Ctrl+C stops it. Overlap alone does not prove a failure.

Run npm test for the Windows-tested suite. Listener checks need host visibility.

Use absolute paths if needed. With no folder arguments scan and witness use the current directory and discover linked worktrees when launched at a Git root. To run from another folder use the absolute path to dist/cli.js. Add --json for newline-delimited report objects. No uploads or automatic changes.

### Scan
Compares .env then .env.local, literal PORT and *_PORT values, PostgreSQL, MySQL and Redis URLs, and explicit or external top-level Compose volume names. No interpolation or container inspection. Any matching TCP listener PID can be the intended service. Check bind addresses and whether a port is a client destination before changing anything. Windows uses netstat, other platforms need lsof. Restricted permissions can hide listeners. Configuration IDs use a local random key stored in resource.key. Keep it private. IDs are temporary if storage is inaccessible. HTTP identifiers remain temporary.

### Witness
Shows live file events until Ctrl+C. Filenames and folder names are visible. Events may repeat or be missed. No attribution, history, content capture or rollback.

### Test
Use trusted local Playwright trace ZIPs from the same parallel run, one per test. Enable trace recording for all workers, including passing tests. Trace numbers follow argument order. ZIPs are read into memory. The parser expects .network snapshot records with startedDateTime and time in milliseconds. Alternatively supply a JSON array as in demo/requests.json with non-sensitive worker labels and timestamps in milliseconds on a common clock.

Two different traces or workers using the same origin and path during overlapping intervals are flagged when one uses POST, PUT, PATCH or DELETE. Query strings, bodies and account identities are ignored. This can flag unrelated requests and miss sequential interference. Compare the two traces locally and rerun with separate fixtures to investigate. Keep traces private.

Tested on Windows with synthetic network records, local fixtures, a live file event and a TCP listener.


## Storage and port checks in 0.2.5

Set COLLISION_HOME to the same writable absolute directory in each shell to override storage. Witness prints its session path. Without an override Windows also checks the current legacy LOCALAPPDATA location. A deleted sandbox log cannot be reconstructed. Restricted scans label incomplete listener inventory.

Literal ports in selected npm scripts, Procfile, Next config, Python app/main/server entry points and uvicorn.ini are hints. Dynamic values can be missed. A PID on an inferred port does not prove the process belongs to the project. A single inferred port in use is shown in inventory without flagging a conflict.

### Session status
Timed sessions finish as completed. Handled signals and watcher errors are interrupted with a reason. Without an end record, a missing PID suggests abandoned. A live PID and a recent log heartbeat suggest active. After 35 seconds without an update a surviving PID is marked stale. Older sessions without heartbeat metadata may be unknown. PID reuse and permissions can affect this estimate. Malformed lines are skipped with a warning. Tests use private temporary history.


### Compare read-only local endpoints

    collision probe http://127.0.0.1:4317 http://127.0.0.1:8001/health
    collision probe http://127.0.0.1:4317 http://127.0.0.1:8001/predict --preflight http://127.0.0.1:4317

Use only endpoints you know are safe to read. Each command runs five rounds of two individual requests and a concurrent pair. The first URL receives GET. The second receives GET unless --preflight specifies the frontend origin, which sends OPTIONS checking permission for POST with Authorization and Content-Type. No POST, cookies, tokens or request bodies are sent. HTTP loopback only, no redirects or query strings. Responses above 2 MiB or taking over four seconds count as failures.

Use --json for separate timing fields. Exit 2 indicates a baseline failure, failed paired check, new paired status or incomplete client overlap. Median latency is descriptive. Client timing cannot establish simultaneous server execution, data integrity or write safety.

### Check recorded concurrency results

Run `collision verify records.json` on a JSON array. Each record needs a non-sensitive group label, integer batch and worker IDs, numeric start and end from the same monotonic clock per batch, and JSON expected and actual values. Optional mode is serial or parallel (default). Use one entry per worker per batch. Example:

```json
[
 {"group":"model","batch":0,"worker":0,"start":1,"end":5,"expected":true,"actual":true},
 {"group":"model","batch":0,"worker":1,"start":2,"end":6,"expected":true,"actual":true}
]
```

Exit 2 means a mismatch, a parallel batch without any overlapping pair, or overlap in a serial control. Operation timing does not establish simultaneous SQL execution. This command analyzes existing data offline. Supply precomputed checks for sensitive results or tolerance comparisons.
