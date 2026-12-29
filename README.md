# ResetWatch

**在 Windows 桌面和 Android 主屏幕上查看 OpenAI Codex 与 Google Antigravity 的公开额度重置动态。**

[![CI](https://github.com/Oth1nus/QResetWatch_GPT-Gemini/actions/workflows/ci.yml/badge.svg)](https://github.com/Oth1nus/QResetWatch_GPT-Gemini/actions/workflows/ci.yml)
[![Android Build](https://github.com/Oth1nus/QResetWatch_GPT-Gemini/actions/workflows/build-android.yml/badge.svg)](https://github.com/Oth1nus/QResetWatch_GPT-Gemini/actions/workflows/build-android.yml)
[![MIT License](https://img.shields.io/badge/License-MIT%20(source)-blue.svg)](LICENSE)

## 桌面实拍 · Screenshots

<p>
  <img src="docs/screenshots/desktop-card.png" width="310" alt="Windows 毛玻璃卡片，显示 Codex 重置预告和 Antigravity 上次重置" />
  <img src="docs/screenshots/desktop-settings.png" width="310" alt="Windows 设置面板，可编辑 GPT 和 Gemini 的显示名称" />
</p>

<img src="docs/screenshots/desktop-pill.png" width="310" alt="Windows 迷你胶囊，同时显示 GPT 和 Gemini 的重置动态" />

## 功能 · Features

- **Windows 桌面挂件**（[`apps/desktop`](apps/desktop)）提供毛玻璃卡片与独立无白边迷你胶囊，支持置顶、贴靠桌面、鼠标穿透和系统托盘。卡片显示重置预告、**本机 5h / 周剩余额度实时进度条**（通过官方 `codex app-server` 与 `agy usage --json` 读取）、最近 14 天热力条与来源链接，新重置会触发系统通知。
- **Android 主屏幕小组件**（[`apps/android`](apps/android)）使用 Kotlin 和 Jetpack Glance，提供 `4×2` 双角色卡片（支持同步显示 `5h / 周` 剩余额度）、`4×1` 胶囊条和 `2×2` 紧凑双排三种规格，支持后台刷新和系统通知。
- **角色与刷新设置**支持编辑角色名称、更换头像和调整刷新间隔。角色名称默认是 GPT 和 Gemini。
- **共享数据层**（[`packages/shared`](packages/shared)）负责解析公开重置信号。Codex 优先读取 TiboSay，失败时切换到 DidCodexReset。Antigravity 读取 AGY Resets，两个服务独立更新。
- **可选 Cloudflare Worker**（[`apps/worker`](apps/worker)）提供统一的 `/api/status` 接口。代理不可用时，客户端回退到直连数据源。

## 快速开始 · Quick Start

### Windows 桌面端和共享测试

在项目根目录使用 Node.js 20 运行以下命令。PowerShell 若限制 `npm.ps1` 执行，可使用 `npm.cmd` 运行同样的命令。

```powershell
npm ci
npm test
npm run desktop
```

在 Windows 打包 x64 便携版，生成 `apps/desktop/dist/ResetWatch-1.1.0-Portable.exe`。

```powershell
npm run desktop:build
```

### Android APK

- **GitHub Actions**。在仓库的 [**Actions → Build Android APK**](https://github.com/Oth1nus/QResetWatch_GPT-Gemini/actions/workflows/build-android.yml) 中手动运行工作流。涉及 Android 源码或构建工作流的推送和拉取请求也会触发构建。在成功的运行页面下载 `resetwatch-android-debug`，解压后安装 `app-debug.apk`。
- **本地 Gradle**。准备 JDK 17、Gradle 8.10.2 与 Android SDK（Platform 35、Build Tools 34.0.0），然后从项目根目录运行以下命令。APK 生成在 `apps/android/app/build/outputs/apk/debug/app-debug.apk`。

```powershell
cd apps/android
gradle assembleDebug
```

### 可选部署 · Cloudflare Worker

在已登录 Cloudflare 的环境中，从项目根目录部署 Worker。将部署后得到的 HTTPS 根地址填入客户端设置的「自定义代理地址」，客户端会自动拼接 `/api/status`。

```powershell
npm run deploy --workspace=apps/worker
```

### 自动发版 · GitHub Releases

仓库已配置 [`.github/workflows/release.yml`](.github/workflows/release.yml)。推送 `v*` 标签（如 `git tag v1.1.0 && git push origin v1.1.0`）或在 Actions 页面手动触发后，GitHub 云端会自动并行打包 Windows 便携版 `.exe` 与 Android `.apk` 并直接挂到对应 Release 页面。

## 版本记录 · Changelog

已支持双 Agent **5 小时窗口 + 每周窗口剩余额度实时显示**与云端自动发版。完整更新历史见 [CHANGELOG.md](CHANGELOG.md)。

## 许可与致谢 · License & Credits

源代码和文档文字采用 [MIT License](LICENSE)。随项目提供的第三方角色素材及其衍生图标适用于非商业个人挂件展示。截图包含角色素材，展示和署名条件见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

感谢公开重置数据维护者 [TiboSay](https://tibosay.com)、[DidCodexReset](https://didcodexreset.com) 和 [AGY Resets](https://agyresets.com)。
