# Changelog

All notable changes to ResetWatch are documented here.
This file follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.1.1] - 2026-12-29

### Added

- **Widget Scale Slider & Presets (Desktop)**: live `75%–135%` zoom slider plus `85% / 100% / 115%` presets in Settings, scaling both card and mini capsule smoothly.
- **Side-by-Side Settings & History Window (Desktop)**: opens cleanly beside the main widget so skin swaps, avatar uploads, custom names, opacity, and scale preview live without covering the mascots.

### Fixed

- **Windows 11 Cross-Process Blur White Titlebar**: switched card and pill transparent windows to `focusable: false` (`WS_EX_NOACTIVATE`) with DPI-safe JS pointer dragging, completely eliminating DWM inactive white titlebar artifacts.
- **Windows 125%/150% Fractional DPI Drag Growth**: replaced `setPosition()` with fixed-dimension `setBounds()` and locked `min/maxSize` so holding/dragging the widget never grows its window size.
- **Left-Click Z-Order Raise**: clicking the non-focusable desktop widget immediately brings it above other normal windows via `moveTop()` without stealing keyboard focus.

## [1.1.0] - 2026-12-29

### Added

- **Live 5-Hour & Weekly Remaining Quota Gauges (Desktop)**: reads live 5-hour and 7-day remaining percentages and reset countdowns directly via official local CLIs (`codex app-server` `account/rateLimits/read` and `agy usage --json`), with graceful login guidance and one-click toggle.
- **Optional Worker Quota Sync (Desktop → Worker → Android)**: sanitized `/api/quota` endpoint with Bearer auth lets desktop push only remaining percentages (zero credentials/tokens) so the Android companion app and `4×2` home-screen widget display `5h XX% · 周 XX%`.
- **Automatic GitHub Releases Workflow** (`.github/workflows/release.yml`): pushing a `v*` tag automatically builds both the Windows portable `.exe` and Android `.apk` in GitHub Actions and publishes them directly to GitHub Releases.

### Fixed

- **Windows 11 Pill Mode White Titlebar/Border Glitch**: separated `cardWindow` and `pillWindow` with `thickFrame: false` so toggling to mini capsule mode never triggers Windows DWM to paint a white classic titlebar strip.

## [1.0.0] - 2026-12-29

### Added

- Windows Electron widget with a frosted-glass card, compact pill mode, and a portable x64 EXE build.
- Native Android Jetpack Glance widgets in 4×2, 4×1, and 2×2 sizes, with an installable debug APK build.
- Editable character names on both platforms, with GPT and Gemini as the defaults, and configurable refresh intervals.
- Multi-source reset tracking for OpenAI Codex and Google Antigravity, including automatic failover from TiboSay to DidCodexReset for Codex.
- Optional Cloudflare Worker to aggregate public reset data, with clients falling back to direct requests when the proxy is unavailable.
