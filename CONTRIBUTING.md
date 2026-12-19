# Contributing to Collision

Use Node.js 22 or 24. From the repository root run `npm ci`, then `npm test`. The tests start temporary loopback servers. Run them on a host where TCP listeners are visible.

Run `node dist/cli.js demo` for a repeatable example. To work on the dashboard, use `node dist/cli.js dashboard --web demo` after a build and open the printed URL.

## Before opening a pull request

- Describe the developer problem and the shortest way to reproduce it.
- Add a synthetic fixture that fails before your fix. For detection rules, include a case that should stay quiet.
- Keep scans read-only. Never execute a project script during discovery. Use temporary folders for tests and omit real credentials, paths, traces and user data.
- Run `npm test` and `node dist/cli.js ci`. Document any new flags, exit codes or data stored.
- For UI work, check keyboard navigation and a narrow viewport.

Report sensitive findings through the [security process](SECURITY.md).
