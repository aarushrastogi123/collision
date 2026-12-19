# Collision 1.0.0

A dev server fails to start because port 5000 is busy. Before stopping anything, run `collision ports 5000` to see the listener and `collision free 5000` to find a candidate port.

## Try it

Download the attached npm archive and run these commands with Node 22 or 24.

```sh
npm install -g ./collision-local-1.0.0.tgz
collision demo
collision dashboard --web
```

The demo uses two small services with four shared resources and a pair of overlapping HTTP requests. Run `collision` in your own repository to see its branch, tasks, configured services and environment hints.

## Included

- TCP listener lookup on Windows and Linux, with process names when available.
- Nested workspace discovery and shared database, Redis and Compose volume checks.
- A local web dashboard with filters, live updates and JSON export.
- Timed file monitoring, declared agent scopes and read-only MCP tools.
- Local HTTP comparisons, trace analysis and CI checks.

## Scope

Shared resources may be intentional. Listener names cannot prove ownership. Agent scopes are declarations, and request overlap alone does not prove interference. See the command guide for coverage and privacy details.

When reporting a problem, include your CLI version, operating system and the smallest synthetic example that demonstrates it.
