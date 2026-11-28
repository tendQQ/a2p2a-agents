# 改插件与排错
SUMMARY: 插件状态不对、热重载没生效、加插件后测试挂了时怎么办——按这套顺序定位。
---
## 先看状态，不要先读代码
```
node bin/shen.mjs plugins            # 清单：状态 / 能力 / 工具数
/plugins show <id>                   # 详情：配置、工具、命令、通道运行状态
/plugins doctor                      # 每个问题都带"怎么办"
/plugins reload [id]                 # 热重载（进程内重新 import / 外接进程重启）
```
七态含义：`ready` 正常 · `disabled` 被关 · `not_configured` 配置没填 · `unsupported` 平台不支持 ·
`missing_runtime` 缺外部程序/依赖插件 · `denied` 被权限拒绝 · `broken` 装配失败（看 detail）。
**状态是事实，不许为了让日志好看而改状态**。

## 改完不生效
- 进程内插件：`/plugins reload <id>` 立刻生效（宿主用带 cache-buster 的 `import`）。
- 外接进程插件：同一条命令会**重启它的进程**（旧进程不退出就是 `stop()` 没收干净）。
- 工具集变化对**已挂的会话**不一定立刻可见：开新会话（`/new`）或重启 `shen2` 最稳。
- 提示词段/人格变化会让缓存前缀作废一次——这是正常的，不必为它回滚。

## 加插件后测试挂了
1. `node tools/encoding-test.mjs`：文件被以错误代码页写过会直接语法错（本项目真踩过）。
2. `node tools/audit-dupes.mjs`：死导入与同名重复实现。
3. `node tools/description-lint.mjs`：描述是否英文、一行、≤120。
4. `npm run test:plugins`：宿主 / 插件组 / 界面通道 / MCP 瘦身 / 作用域 / 预算 / 集成。
5. 涉及 CLI 渲染或工具集：`npm run test:accept` 与 `npm test`。

## 几个"看着像 bug"的坑
- **模型调用失败不抛错**：`kernel.submit()` 照常 resolve、正文为空。判成败要看结果。
- **取消被覆盖**：`cancel` 之后收尾逻辑仍会跑，别把状态盖回 `done`/`failed`。
- **作用域**：包装服务方法（`tools.register`、`prompt.section`）时 `this` 就是"这次注册属于哪个会话"，
  用 `bind` 会丢，必须 `original.call(this, …)`。
- **端口没放**：界面/通道 `stop()` 不彻底 → CLI 退出时被吊住（`node --check` 不报，运行时才现）。
