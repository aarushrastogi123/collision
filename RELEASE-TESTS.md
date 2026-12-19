# Collision 1.0.0 verification

| Platform | Node.js | Passed | Failed |
| --- | --- | ---: | ---: |
| Windows x64 | 22.14.0 | 23 | 0 |
| Windows x64 | 24.24.0 | 23 | 0 |
| Alpine 3.22 x86_64 under WSL2 | 22.24.0 | 23 | 0 |
| Alpine 3.23.8 x86_64 under WSL2 | 24.24.0 | 23 | 0 |

These are four executions of the same suite. Linux passed without lsof. Windows and Linux clean installs of the release tarball ran version, demo and CI checks. The demo identified four shared resources and one overlapping pair. npm audit reported zero known vulnerabilities in the locked installation at test time.

Headless Edge ran the web dashboard with the demo fixture at widths of 320, 390, 768, 1024 and 1280 CSS pixels. Checks covered navigation, selected-tab contrast, filter results, horizontal overflow, pause and resume controls and JSON export. Screenshots were visually inspected. Mobile widths were simulated on Windows.

The hosted GitHub Actions matrix has not run. Native macOS, physical mobile devices, Firefox and Safari were not tested. No package was published.
