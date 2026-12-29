# Changelog

All notable changes to ResetWatch are documented here.
This file follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Planned (v1.1)

### Added

- Live gauges for remaining quota in the 5-hour and weekly windows.

## [1.0.0] - 2026-12-29

### Added

- Windows Electron widget with a frosted-glass card, compact pill mode, and a portable x64 EXE build.
- Native Android Jetpack Glance widgets in 4×2, 4×1, and 2×2 sizes, with an installable debug APK build.
- Editable character names on both platforms, with GPT and Gemini as the defaults, and configurable refresh intervals.
- Multi-source reset tracking for OpenAI Codex and Google Antigravity, including automatic failover from TiboSay to DidCodexReset for Codex.
- Optional Cloudflare Worker to aggregate public reset data, with clients falling back to direct requests when the proxy is unavailable.
