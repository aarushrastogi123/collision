# Release history

| Version | Scope |
| --- | --- |
| 0.2.5 | Local scans, file event history and concurrent traffic checks |
| 0.3.0 | Static audit, configurable rounds, response comparison |
| 0.4.0 | Shared workspace declarations and overlap warnings |
| 0.5.0 | Workspace summary, daily commands and local browser dashboard |
| 0.6.0 | CI reporting, GitHub workflow and discovery exclusions |
| 0.7.0 | Five workspace tools over MCP stdio |
| 1.0.0-rc.1 | Integrated CLI, packaging, cross-stack fixtures and regression checks |
| 1.0.0-rc.2 | Vite and Node server port discovery, Next.js default hints, unexpected listener warnings and optional strict environment checks |
| 1.0.0 | Linux procfs port discovery, responsive web dashboard, hover contrast and Node 22/24 CI matrix |

## Supported scope

Windows and Linux on Node 22 and 24. Hosted CI runs on push or pull request. Agent scopes are declared by users. File events cannot establish which process wrote a file. Probe uses local HTTP, and verify analyzes supplied outcomes.
