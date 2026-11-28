# a2p2a-agents notices

## License and distribution

**Project license:** [Prosperity Public License 3.0.0](LICENSE). Noncommercial use is free; commercial use has a 30-day trial (one trial per company, not per person). Continued commercial use after the trial requires separate authorization. For commercial licensing, contact the contributor, [tendQQ](https://github.com/tendQQ), via the [project repository](https://github.com/tendQQ/a2p2a). See [LICENSE](LICENSE) for the full terms and required attribution.

**Third-party components:** This release includes third-party open-source components, each under its own license. See [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md) for the inventory and available notices and license texts. Before distributing, manually review the final artifact against that inventory and verify the third-party license obligations, including any missing texts or notices and any applicable source-distribution obligations. This check applies to the artifact actually shipped, not just a previous dependency inventory. Cordis is by Shigma.

**LGPL notice:** This release includes LGPL-3.0-or-later components (the prebuilt libvips binaries bundled with Sharp). See [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md#lgpl-30-or-later-components) for the full license texts and source locations. The [provenance register](THIRD-PARTY-LICENSES.md#provenance) also records resources and references beyond npm dependencies.

## WeChat media protocol attribution

[`plugins/connector-wechat/media.mjs`](plugins/connector-wechat/media.mjs) implements the WeChat iLink media protocol (images, files, voice and video) in Node.js. The protocol reference was the Python SDK **weixin-ilink 0.3.5** (MIT, Copyright (c) 2026 **zongrongjin**). This project reimplemented the protocol facts, not the SDK code, and does not ship the SDK. Encryption uses Node.js `node:crypto`.

## Historical components not distributed here

- Prior snapshots integrated **`@harusame64/desktop-touch-mcp` 1.14.0** (MIT, Copyright (c) 2026 **Harusame64**). The local copy added the missing Excel AccessVBOM setup script and extended modal detection for Simplified Chinese. The current package does not include that vendor tree, binaries, dependencies or historical patches. A separately installed desktop MCP can be configured via the built-in `/mcp` command.
- Anthropic's separately licensed PowerPoint skill from the Hermes Agent repository is not included.
- User credentials, conversations and knowledge data are not distributed. See [local data paths](README.md#data-directory).

## 许可证与分发

**项目许可证：** [Prosperity Public License 3.0.0](LICENSE)。非商业使用免费；商业用途可试用 30 天（每家公司一次，不按个人计算），试用期后继续商用需另行取得授权。商业授权请通过[项目仓库](https://github.com/tendQQ/a2p2a)联系贡献者 [tendQQ](https://github.com/tendQQ)。完整条款与署名要求见 [LICENSE](LICENSE)。

**第三方组件：** 发行包内含第三方开源组件，各自适用其许可证。[THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md) 列出组件及可用的声明、许可证正文。分发前须人工对照清单复核最终发行件，核实第三方许可义务，包括有无缺失的许可证或声明，以及是否涉及源码分发义务。以实际发出的发行件为准，不能只看过去的依赖清单。Cordis 由 Shigma 开发。

**LGPL 提示：** 本发行包包含 LGPL-3.0-or-later 组件（随 Sharp 分发的 libvips 预编译二进制）。完整许可与源码地址见 [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md#lgpl-30-or-later-components)。[来源登记](THIRD-PARTY-LICENSES.md#provenance) 另列 npm 依赖以外的资源及参考。

## 微信媒体协议署名

[`plugins/connector-wechat/media.mjs`](plugins/connector-wechat/media.mjs) 用 Node.js 实现了微信 iLink 媒体协议（图片、文件、语音、视频）。协议参考为 Python SDK **weixin-ilink 0.3.5**（MIT，Copyright (c) 2026 **zongrongjin**）。本项目按协议重新实现，未复用 SDK 代码，也不分发该 SDK。加密使用 Node.js 的 `node:crypto`。

## 本版不分发的历史组件

- 历史快照曾集成 **`@harusame64/desktop-touch-mcp` 1.14.0**（MIT，Copyright (c) 2026 **Harusame64**）。本地副本曾补上 Excel AccessVBOM 配置脚本，并完善简体中文模态窗口检测。本包不包含这套 vendor 目录、二进制、依赖或历史补丁。独立安装的桌面 MCP 可以通过内置 `/mcp` 配置。
- 不包含 Hermes Agent 仓库内由 Anthropic 单独授权的 PowerPoint 技能。
- 不分发用户凭据、会话和知识数据。见[本地数据路径](README.md#数据目录)。
