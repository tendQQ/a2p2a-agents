# 发布操作手册：a2p2a-agents

本手册给维护者使用。命令在发布快照根目录执行，不能在生产深2根目录执行。Windows PowerShell 如限制 `.ps1`，将 `npm` / `npx` 换成 `npm.cmd` / `npx.cmd`。不要在验收阶段执行真实 publish 或 unpublish。

## 0. 离线构建与验收（Windows x64）

在此源码快照运行 `npm.cmd run bundle -- "<只读的离线旧 stage package 根路径>"`。该路径仅用于补齐本源码树 `node_modules` 缺少的依赖，不写入生产、不安装。`dist/self-contained-latest.json` 记录 stage。对该 stage 执行 `npm.cmd pack <stage> --offline --ignore-scripts`，再运行 `npm.cmd run bundle:smoke -- <tgz> <stage上一层/graph.json> <证据目录>`。可直接解开 tgz 并以 `node package/bin/shen.mjs --help` 启动，无需 npm 安装。

发布件剔除 vendored 依赖的类型声明、非运行 TS 源、sourcemap、普通 Markdown 及 Domino 的 `test/`；保留运行时入口和法律声明，Sharp 上游 README 中的第三方许可说明保留为文本声明。构建器只把默认启用的 UI 通道放进主包；其余插件独立交付。回滚时只需在重新构建前把相应类从 `A2P2A_ARTIFACT_TRIM`（`declarations,ts,maps,md`，其余依赖）或 `A2P2A_SDK_TRIM`（`d.ts,d.mts,d.cts,ts,maps,md`，三家 SDK）清单移去。环境变量未设置时启用全部类，空字符串保留全部类；原离线依赖树不变。可以用 `node tools/bundle-smoke.mjs <stage> <graph.json> <证据目录> --stage-sdk` 验证每个 SDK 累计阶段。最终按上节从 tgz 完整验收。

自包含布局：DeepSeek 内核源码在 `src/kernel/`，同目录的 `entries.json` 记录入口；显式指定 `SHEN_DSH_ANCHOR` 可用另一套内核。非内核的 SDK 和原生依赖仍位于 `vendor/kernel/node_modules/`。构建器默认只读校验内联树，不重写源码。维护内核快照时，以相同离线输入在没有 `src/kernel/` 或 `vendor/kernel/` 的干净工作副本加 `--sync-inline`，先验证并复核差异再替换；变更裁剪选择也须据此重新生成。每个内核包保留原始 `LICENSE`。stdio 走项目内客户端，Streamable HTTP 保留官方 MCP SDK。候选产物未公开发布；公开分发前须另行确认第三方许可审计的待核项。

## 1. 准备 npm 账号

使用有发布权限的 npm 账号，在 npm 上验证邮箱并按账号/包策略完成双因素认证。确认发到公共 npm registry（`https://registry.npmjs.org/`）。

```sh
npm login --registry=https://registry.npmjs.org/
npm whoami --registry=https://registry.npmjs.org/
```

## 2. 发布检查清单

- `package.json` 的 `name` 是 `a2p2a-agents`，本候选版本为 `0.2.0`，`bin.a2p2a` 指向实际存在的入口。已发过的版本号不能覆盖或复用。
- README、LICENSE、NOTICE、THIRD-PARTY-LICENSES 均存在并进入 tarball。根 `LICENSE` 首行是 `Required Notice:`，随后是 PolyForm Shield License 1.0.0 全文。第三方清单由离线打包的依赖树生成，人工复核缺失许可证正文、GPL/AGPL/LGPL 等条目及分发义务。未清结的许可证风险不要发布。跨平台可选依赖也要复核，单平台清单不是跨平台证明。
- 本体自有部分采用 PolyForm Shield License 1.0.0，可用于包括商用在内的许可用途，竞品限制见根 `LICENSE`。九个官方插件可按各自的 BSD-3-Clause 自由使用和再分发。 / The host’s own code and docs use PolyForm Shield License 1.0.0, which permits commercial use subject to its competitive-use terms. The nine official plugins can be freely used and redistributed under their own BSD-3-Clause terms.
- `npx a2p2a-agents` 依赖 npm 能解析包名与 CLI bin；先按上节对 tarball 做解包验收，完成帮助、版本、插件发现与本地 mock 工具回合。实网扫码另行在明确授权及隔离测试账号下验证。
- `plugins/` 只包含默认启用的 `ui-web`；`docs/API.md` 与 `docs/DRIVER.md` 随包分发。tarball 不得包含数据/凭据、桌面 vendor、`_removed-plugins/`、原样复制的生产 `node_modules/`、测试产物或历史备份。包外的源码发布也应单独检查。

## 3. Dry run

```sh
npm publish <已验收的.tgz> --dry-run --access public --ignore-scripts
```

核对逐文件清单、版本、压缩/解包大小和最终摘要。离线审查内容时可附加 `--offline`；离线 dry-run 不验证账户权限、包名可用性或 registry 状态。

## 4. 正式发布

只在上述检查通过后，由有权限的维护者执行：

```sh
npm publish <已验收的.tgz> --access public
```

## 5. 发布后验证

从不含源码和依赖的另一临时目录运行，必要时用新的 npm 缓存排除旧缓存影响：

```sh
npx a2p2a-agents@latest --help
```

核对退出码为 0、当前版本为预期版本，再在独立的数据目录检查首次启动与微信连接。不要用生产数据目录做演练。

## 6. 撤回或修复

先确认要撤回的精确版本。在发布 72 小时内，可按 npm 撤回政策申请 `npm unpublish a2p2a-agents@0.1.0`；比如已有其他包依赖时可能被拒绝。超过 72 小时不是默认可撤回，只有 npm 政策允许的例外（如无依赖者、过去一周下载量低于 300 且仅有一名所有者）才可能通过。以 [npm Unpublish Policy](https://docs.npmjs.com/policies/unpublish/) 当时规则为准。撤回的包名与版本组合不能重新使用；完整撤包还有同名重新发布的等待期。不要用 `--force` 撤整个包替代版本撤回。

不能撤回时，用 `npm deprecate a2p2a-agents@0.1.0 "Use the fixed release instead"` 标记问题版本，发布更高的修复版并重新验证 `latest`。
