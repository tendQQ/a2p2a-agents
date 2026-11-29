# a2p2a-agents：漏洞与 Bug 复查

> 历史审查记录，路径、行号、旧启动器及测试值按当时版本记载，不是当前发行验收结果。

## 结论与范围

**启动入口可运行，但不能判定项目没有漏洞或 Bug。** 本次检查覆盖启动链路、配置/模型管理、任务调度、工作区文件工具、本地网页、微信入站权限以及发布文件清单和生产依赖。

这是检查报告，不是修复验收：没有修改业务源码、真实用户配置或真实凭据；测试使用临时 SHEN_HOME、虚拟密钥和本地模拟服务。没有运行真实模型问答，也未登录实际微信。本报告新增为本次检查的留档。

证据等级：
- **直接验证**：执行实际入口、模块函数或渲染函数，使用隔离数据。
- **内存 mock 复现**：提取实际源码函数，以假的 kernel/fs/数据库状态控制时序；不是完整真实系统端到端测试。
- **静态确认**：源到目标的代码链明确，但未做真实外部攻击。
- **依赖通告**：npm advisory 命中，不等于本应用所有相关路径均可利用。

## 测试记录

- Node：v24.14.0；项目要求 Node >=22.5。
- `shen2.cmd --version`：成功，输出旧版程序名与版本 0.2.0 / 内核 0.2.0-rc.2。
- `shen2.cmd --help`：成功，输出命令帮助。
- `npm.cmd run test:plugins`：独立运行全部通过，退出码 0。
- `npm.cmd run test:all`：全套运行通过，退出码 0（含 npm test 与插件测试）；部分测试包含显式条件跳过，不代表所有外部平台能力均已验证。
- `npm.cmd audit --omit=dev --json`：退出码 1，报告 17 个受影响依赖节点（8 high、9 moderate、0 critical）。这是依赖告警的正常非零退出，不是审计命令崩溃。
- `npm.cmd pack --dry-run --json --ignore-scripts`：成功，发布清单 6355 项；没有内置 plugins/ 文件，也没有 shen2.cmd。
- 环境问题：直接调用 `npm` 会被本机 PowerShell 执行策略拦截 npm.ps1；改用 npm.cmd 后正常。这不是 shen2 启动脚本自身的 Bug。

## 优先处理的问题

### 1. 网页把任务/模型等字段作为 HTML 插入，存在存储型 DOM XSS 入口

**优先级：高。证据：真实渲染函数 + 模拟 DOM sink；没有执行真实浏览器攻击。**

位置：[page.mjs:112](<../plugins/ui-web/page.mjs#L112>)、[page.mjs:234–274](<../plugins/ui-web/page.mjs#L234-L274>)。

`esc()` 只调用 String，没有 HTML/属性转义。`applyState()` 却把任务 goal、工作区、模型标签和插件详情拼入 innerHTML。任务目标来自派单输入，随后会出现在网页任务快照。

隔离验证：给任务 goal 传入 `<img src=x onerror="window.__AUDIT_XSS=1">`，调用实际 renderPage 生成的 applyState，得到：

```text
Task HTML contains unescaped event handler: true
```

前提是攻击者可影响被展示字段，且用户打开含有效 token 的网页。浏览器通常会执行这种事件处理属性；恶意脚本可读取当前 URL token，并使用同源 /say、/cancel 接口操作智能体。**本次确认的是未转义危险 HTML 到达 sink，不声称已经在真实浏览器完成接管。**

建议：以 textContent/DOM API 渲染数据；确需 HTML 时进行按上下文转义或使用可信 sanitizer。部署 CSP，禁止 inline event handler，并增加恶意任务名/模型标签回归测试。

### 2. 微信消息没有应用层授权名单，却可以执行本地管理命令

**优先级：高（开启微信且有非可信发件人可达时）。证据：静态调用链 + 实际命令过滤函数验证。**

位置：[wechat.mjs:634–675](<../src/wechat.mjs#L634-L675>)、[shen.mjs:1093–1129](<../bin/shen.mjs#L1093-L1129>)、[shen.mjs:391–397](<../bin/shen.mjs#L391-L397>)。

所有被上游投递的 sender 都会进入同一前端，且最后发件人会被保存为 owner。没有固定 owner/allowlist 校验。斜杠消息只经过少量交互命令黑名单，然后调用本地 handleCommand。

实际过滤函数对 `/memory`、`/tasks 1`、`/mcp add ...`、`/config set ...` 都返回空字符串，即不拒绝。可达的非可信发件人可能读取本机长期记忆/任务详情，或改变插件、MCP、产品配置；不需要依靠模型遵从提示词。

限制：微信插件默认关闭；本次没有证明任意互联网陌生人均能把消息投递给该账号，也没有对真实微信发起测试。问题针对“平台已经允许投递，但应用没有做进一步授权”的边界。

建议：从本机显式绑定可信发件人，默认拒绝其他人；在下载附件和处理命令之前鉴权。为远程管理命令建立最小允许清单；MCP、插件、凭据、配置等变更要求本地授权；按 sender 隔离会话。

### 3. 创建后端会话期间取消任务，任务仍可能继续执行

**优先级：高。证据：受控异步内存 mock 复现。**

位置：[dispatch.mjs:90–113](<../src/dispatch.mjs#L90-L113>)、[workspace-tools.mjs:40–46](<../src/workspace-tools.mjs#L40-L46>)。

任务最初没有 session_id。runTask 等待 createAgent 时，如果用户取消，cancelTask 收到空 session ID，只有台账被标 cancelled。createAgent 返回后第 111 行无条件把任务恢复成 running，第 113 行照常 submit。

内存复现中，pending 创建阶段取消后释放 gate，submit 仍被调用，任务最终变 done。catch 中的“取消优先”只覆盖抛错路径，挡不住正常创建/执行路径。

建议：派单时提前持久化预定 session ID；每个 await 后检查取消 token；用状态条件更新阻止 cancelled→running；创建完发现已取消时释放 agent，不再 submit。

### 4. 同工作区没有互斥，两个任务可以同时写文件

**优先级：高（数据完整性）。证据：内存 mock 并发验证。**

位置：[dispatch.mjs:140–148](<../src/dispatch.mjs#L140-L148>)、[backend.mjs:17–23](<../src/backend.mjs#L17-L23>)。

running 只按 taskId 记录，每次 dispatch 都立即创建 agent。同工作区派两次会生成两个会话，在同一个 cwd 并发执行。mock 得到 `maxConcurrentSubmits=2`。

此外兜底交付文件名只使用秒级时间和截断目标 slug，同目标同秒收尾会重名，第 23 行直接覆盖。

建议：每个规范化工作区路径建立独占队列/租约；跨进程使用数据库锁或 lease。交付文件名加入 task ID/UUID，并使用排他创建。

### 5. “其他工作区只读”检查可被嵌套工作区和链接别名绕过

**优先级：高（约定的只读边界/数据完整性）。证据：静态确认 + 内存路径/fs mock。**

位置：[basic-tools.mjs:21–30](<../src/basic-tools.mjs#L21-L30>)、[basic-tools.mjs:56–63](<../src/basic-tools.mjs#L56-L63>)。

- 第 58 行把当前 root 下所有 denyWriteRoots 排除；若 B 是 A 的子目录且独立登记为工作区，A 可直接写 B。
- readAnywhere=true 时 scoped 提前返回，跳过父链链接检查；deny 只比较词法路径。现有 junction `A/alias → B` 时，写 A/alias/file 不会命中 B 的词法路径。

mock 两种情况均放行。没有创建真实 junction，也没有覆盖真实工作区文件。这里不是把产品有意允许全盘读写本身当成漏洞，而是其明确声称的“别人的工作区不许写”不成立。

建议：使用 canonical/realpath 与已存在父链检查；正确处理 Windows reparse point。仅豁免本工作区本身，不能豁免子目录里的其他工作区；注册阶段可直接拒绝重叠工作区。

### 6. 合法模型 ID 会映射成同一个密钥名，覆盖彼此密钥

**优先级：中。证据：实际 models 模块 + 临时目录 + 虚拟密钥。**

位置：[models.mjs:9](<../src/models.mjs#L9>)、[models.mjs:29](<../src/models.mjs#L29>)、[models.mjs:125–129](<../src/models.mjs#L125-L129>)。

例如 a-b 与 a_b 都合法，默认 apiKeyEnv 都是 SHEN_KEY_A_B；a 与 A 也会冲突。隔离复现输出：

```text
[{"id":"a-b","env":"SHEN_KEY_A_B"},{"id":"a_b","env":"SHEN_KEY_A_B"}]
stored fake key count: 1
```

给第二个模型保存 key 会覆盖第一个模型。不同模型接口可能因此拿到非预期凭据，导致认证失败或跨接口发送错误密钥。

建议：默认密钥名使用无碰撞编码/稳定唯一 ID；新增时检查冲突，显式共享密钥必须有明确选项。迁移时不要覆盖旧密钥。

### 7. 思考档位路由名与正常模型 ID 冲突

**优先级：中至高（取决于是否使用多个接口）。证据：真实函数提取 + 内存 mock。**

位置：[runtime.mjs:100–111](<../src/runtime.mjs#L100-L111>)、[runtime.mjs:306–313](<../src/runtime.mjs#L306-L313>)。

main 的 high 变体被命名为 main-high，但用户也能合法注册 main-high。providersFor 使用同名对象键覆盖，变体覆盖原路由。

mock 中原 main-high 的 baseURL、apiKeyEnv 和 model 被 main 的配置替换，可能导致既有会话走错接口/模型/账户。

建议：内部路由使用不可与用户合法 ID 冲突的命名空间或 opaque ID，并校验整张路由表唯一性。

### 8. 点号配置路径允许修改 Object.prototype

**优先级：中；本地配置命令需要已有操作权限，不能单独据此声称未认证远程执行。证据：实际函数在独立 Node 进程中验证。**

位置：[shen.mjs:161–180](<../bin/shen.mjs#L161-L180>)、[shen.mjs:225–238](<../bin/shen.mjs#L225-L238>)。

configSetPath 不拒绝 `__proto__` 等继承链键。对空配置调用路径 `__proto__.auditFlag` 后，新的普通对象也有 auditFlag。独立进程验证输出：

```text
host Object.prototype polluted: polluted
```

测试后清除了测试属性；没有修改用户配置。交互式 /config 在长生命周期进程中可能影响其他模块；微信配置命令又没有被过滤，应与第 2 项一起修。

建议：set/unset/get 统一拒绝 __proto__、prototype、constructor；只遍历 own property，使用 null-prototype map 或安全路径工具；校验配置 schema。

### 9. 非默认思考档位可能使自动压缩失效，热加载窗口也不更新

**优先级：中。证据：映射查找内存验证 + 代码确认；未做真实长上下文付费调用。**

位置：[runtime.mjs:211–236](<../src/runtime.mjs#L211-L236>)、[runtime.mjs:306–313](<../src/runtime.mjs#L306-L313>)、[runtime.mjs:400](<../src/runtime.mjs#L400>)。

窗口表只记录原始模型 ID，而变体 provider 是 main-low 等。第 235 行查不到窗口得到 0，第 236 行退出，不再自动压缩。reloadModels 也只更新 provider，不刷新 windows。

建议：维护变体到基础模型/窗口的映射；创建变体与热加载时原子同步窗口。增加高压力变体会话测试。

### 10. 未调用 finish_task、甚至没有正文，也会被兜底标为 done

**优先级：中。证据：空 submit 的内存 mock。**

位置：[dispatch.mjs:129–133](<../src/dispatch.mjs#L129-L133>)；对照正常收尾规则：[backend.mjs:65–69](<../src/backend.mjs#L65-L69>)。

只要 submit 正常到 idle，任务仍为 running/pending 时，就写一份兜底 Markdown 并标 done，同时 missing 却为“后端未明确说明还差什么”。空输出也是如此。正常 finish_task 又规定 missing 非空应为 blocked，状态语义不一致。

建议：兜底可以保留落盘，但应标 needs_review/blocked，不能把“回合停了”等同“任务完成”。模型错误应有单独失败信号，不只依赖抛异常。

### 11. npm 发布清单漏掉所有内置插件和 Windows 启动器

**优先级：中（分发时）；不影响当前源码目录直接运行。证据：pack dry-run 实际清单。**

位置：[package.json:14–23](<../package.json#L14-L23>)；插件发现依赖：[host.mjs:51](<../src/plugins/host.mjs#L51>)。

files 白名单没有 plugins/，Windows 启动器写成 shen.cmd，但实际文件是 shen2.cmd。dry-run 中三者 plugins/、shen2.cmd、shen.cmd 均不存在；安装后内置网页、语言包、微信、桌面插件等会缺失。

建议：修正 files，加入插件目录及正确启动器；对 pack 后安装到空目录的产物做冒烟测试，不只测源码目录。

### 12. 生产依赖存在已知安全通告

**优先级：逐项按可达性处理。证据：npm audit 在线数据库结果。**

17 是受影响依赖节点总数，包含上游传播项，不是 17 个独立应用漏洞。重要根因包括：

- MCP OAuth 客户端可能向恶意授权服务器发送凭据：[GHSA-6qxp-vccf-f47h](<https://github.com/advisories/GHSA-6qxp-vccf-f47h>)。
- image-size 特制图片解析死循环：[GHSA-5p2g-fcmc-qvqq](<https://github.com/advisories/GHSA-5p2g-fcmc-qvqq>)、[GHSA-w3rx-r6r6-pgpr](<https://github.com/advisories/GHSA-w3rx-r6r6-pgpr>)。
- 嵌套 fflate 的畸形 ZIP64 解压死循环：[GHSA-px8p-9vwx-vf98](<https://github.com/advisories/GHSA-px8p-9vwx-vf98>)。
- http-cache-semantics 缓存跨用户泄露：[GHSA-ch52-4w7c-c8xp](<https://github.com/advisories/GHSA-ch52-4w7c-c8xp>)。
- uuid 边界检查问题：[GHSA-w5hq-g745-h8pq](<https://github.com/advisories/GHSA-w5hq-g745-h8pq>)。

本次没有逐项证明应用可触达这些库的易受攻击分支，也没有递归审计所有 vendored 依赖。根 npm audit 对 vendor 内嵌依赖覆盖有限。

建议：逐项核对锁定版本与实际 import/调用链，在隔离分支升级并回归。不建议直接执行 npm audit fix --force；当前建议中包含主版本变更或降级，可能破坏 DSH 兼容性。

## 修复顺序建议

1. 网页不可信数据渲染、微信 sender 授权与管理命令权限。
2. 取消状态机、同工作区互斥、只读路径边界。
3. 密钥名和模型变体路由唯一性、配置原型污染。
4. 自动压缩映射、未 finish 的状态语义、发布清单。
5. 依赖升级与新增恶意输入/竞态/打包产物回归测试。

额外防数据丢失建议：[storage.mjs:24–29](<../src/storage.mjs#L24-L29>) 把不存在、损坏、权限错误一律静默 fallback；read-modify-write 调用可能在读取失败后覆盖原文件。建议只对 ENOENT 使用默认值，对损坏/权限错误 fail-closed 并保留原数据。此项没有使用真实凭据做破坏性复现，不计作已实证数据丢失事故。

## 测试最终状态

全套 `npm.cmd run test:all` 已结束，退出码 0。另行启动的插件测试也以退出码 0 结束。现有测试覆盖常规路径，但没有阻止本报告记录的恶意渲染输入、创建会话期间取消、同工作区并发、命名碰撞等边界问题。没有把本次发现自动写入正式回归测试，也没有实施修复。
