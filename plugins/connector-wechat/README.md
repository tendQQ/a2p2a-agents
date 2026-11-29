# a2p2a-plugin-connector-wechat

## Host, installation and license

This official plugin runs inside **a2p2a-agents 0.1.1** (plugin API v1), not as a standalone program. Its runtime dependencies and host helpers are supplied by a2p2a-agents; this package does not declare or install npm dependencies. Unpack the npm tarball and place its `package/` contents under `<a2p2a-agents>/plugins/connector-wechat/`, not under `node_modules` or `_catalog`. If the host already ships the plugin, do not install a duplicate or overwrite the built-in copy; use a test host copy for upgrades. Host-relative imports require that directory layout. The primary release's catalog plugins can also be installed with `a2p2a plugin install <id>`.

The plugin-owned code is BSD-3-Clause; see [LICENSE](LICENSE). Host code retains its own license, and third-party components retain their respective licenses (see the host's `THIRD-PARTY-LICENSES.md`).

依赖和宿主工具由 a2p2a-agents 主包提供；本插件不能脱离宿主运行，不单独安装 npm 依赖。自有插件代码为 BSD-3-Clause；主程序及第三方组件按各自许可分发。
