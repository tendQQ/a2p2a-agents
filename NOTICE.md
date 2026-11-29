# a2p2a-agents notices

## License and distribution

**Scope.** The a2p2a-agents host’s own code and documentation (`src/`, `bin/`, `docs/`) are under the [PolyForm Shield License 1.0.0](LICENSE). The nine official plugins under `plugins/` (including `_catalog`) use [BSD-3-Clause](plugins/driver-echo/LICENSE). You may freely use and redistribute the plugins under their own license terms. Bundled third-party components retain their own licenses. See [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md).

### What you can and cannot do

**You can**

- Use a2p2a-agents for personal work, inside a company, or to deliver work to clients. You can sell products, run a SaaS offering, and modify or extend the software for any permitted purpose.
- Redistribute copies, including modified versions for permitted purposes, under the Distribution License. Give each recipient the license terms or the license URL, plus the `Required Notice:` line supplied with the software.
- Keep and use the outputs you create with it, such as documents, code, videos, designs, and reports. Shield imposes no restriction on your own output. If an output incorporates this software or third-party material, the incorporated material keeps its applicable license.

**You cannot**

- Use a2p2a-agents or a modified version to provide a competing product, including rebranding it for sale as your own competing product or offering it as a competing agent service. The rule covers competition with this software or any product the licensor or its affiliates provide using it. Free competing products and services count too, including across interfaces and platforms. See the full terms for the New Products and Discontinued Products provisions.
- Distribute copies without providing the license terms (or their URL) and the required notice.

**In short:** The test changes from “can I use it commercially?” to “can I use it to compete with you?”

See [LICENSE](LICENSE) for the full terms and the required notice.

**Third-party components:** This release includes third-party open-source components, each under its own license. See [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md) for the inventory and available notices and license texts. Before distributing, manually review the final artifact against that inventory and verify the third-party license obligations, including any missing texts or notices and any applicable source-distribution obligations. This check applies to the artifact actually shipped, not just a previous dependency inventory. Cordis is by Shigma.

**Precompiled binaries.** See the license inventory for the LGPL notices, full license texts and source references for Sharp/libvips, and for the separate ripgrep and PCRE2 attributions. The inventory also records the provenance of resources and references beyond npm dependencies. [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md)

## WeChat media protocol attribution

[`plugins/connector-wechat/media.mjs`](plugins/connector-wechat/media.mjs) implements the WeChat iLink media protocol (images, files, voice and video) in Node.js. The protocol reference was the Python SDK **weixin-ilink 0.3.5** (MIT, Copyright (c) 2026 **zongrongjin**). This project reimplemented the protocol facts, not the SDK code, and does not ship the SDK. Encryption uses Node.js `node:crypto`.

## 许可证与分发

**许可范围。** a2p2a-agents 本体的自有代码和文档（`src/`、`bin/`、`docs/`）采用 [PolyForm Shield License 1.0.0](LICENSE)。`plugins/` 下的九个官方插件（含 `_catalog`）采用 [BSD-3-Clause](plugins/driver-echo/LICENSE)，可以按各目录的许可条款自由使用和再分发。随包第三方组件保留各自原许可，见 [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md)。

### 你能做什么 / 不能做什么

**能做的**

- 个人用、公司内部用、对外交付、做产品卖钱、做成 SaaS、二次开发改造，全都行，前提是用于许可允许的用途。
- 改完再分发也行。按 Distribution License，向每位接收者附带许可条款或其网址，以及软件所附的 `Required Notice:` 声明行。
- 你用它产出的成果（文档、代码、视频、设计、报告）归你，你自己的成果不受 Shield 许可限制。成果若纳入本软件或第三方材料，纳入的部分仍适用各自的许可。

**不能做的**

- 拿它（或改过的版本）做一个**与我们竞争的同类产品**对外提供，包括换个名字当成自己的竞争产品卖、包装成同类智能体对外服务。竞品范围包括与本软件竞争，或与许可方及其关联方使用本软件提供的任何产品竞争。免费提供、换界面或换平台也可能构成竞争。关于新产品和已停供产品的例外，见许可全文。
- 分发时不带许可条款（或其网址）和 Required Notice。

**一句话总结**：把限制从“能不能商用”改成“能不能拿去跟我竞争”。

完整条款及 Required Notice 见 [LICENSE](LICENSE)。

**第三方组件：** 发行包内含第三方开源组件，各自适用其许可证。[THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md) 列出组件及可用的声明、许可证正文。分发前须人工对照清单复核最终发行件，核实第三方许可义务，包括有无缺失的许可证或声明，以及是否涉及源码分发义务。以实际发出的发行件为准，不能只看过去的依赖清单。Cordis 由 Shigma 开发。

**预编译二进制。** 许可册收录 Sharp/libvips 的 LGPL 声明、许可全文及源码参考，也列出 ripgrep 和 PCRE2 各自的署名。来源登记涵盖 npm 依赖以外的资源和参考。[THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md)

## 微信媒体协议署名

[`plugins/connector-wechat/media.mjs`](plugins/connector-wechat/media.mjs) 用 Node.js 实现了微信 iLink 媒体协议（图片、文件、语音、视频）。协议参考为 Python SDK **weixin-ilink 0.3.5**（MIT，Copyright (c) 2026 **zongrongjin**）。本项目按协议重新实现，未复用 SDK 代码，也不分发该 SDK。加密使用 Node.js 的 `node:crypto`。
