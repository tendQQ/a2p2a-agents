# 配置参考

本页按叶键列出 [`src/config.mjs`](../src/config.mjs) 的默认值，并注明访客等特殊路径。`config.json` 位于数据目录中；环境变量优先级和旧目录回退规则见 [README：数据目录](../README.md#数据目录)。

- 查看：`a2p2a config list`。设置/撤销：`a2p2a config set <键> <值>` / `a2p2a config unset <键>`。也可编辑 `config.json`；点号表示嵌套，不是 JSON 中的平面键名。例如 `{"processPlugins":{"readyTimeoutMs":5000}}`。
- 注册键的优先级：**环境变量 > `config.json` > `plugins.json` 的插件设置（仅插件项）> 默认值**。进程插件在同一层里先找插件专属键，再找全局键；因此全局环境变量也能覆盖文件里的插件专属键。`A2P2A_HOME` 只选数据目录，注册键没有对应的 `A2P2A_*` 别名。
- 数字和数组在环境变量里用 JSON 格式（如 `5000`、`[2000,4000]`，不是带 JSON 引号的数字字符串）；目录直接用路径文字。实际被选中的注册值类型或范围不符，会报含键名和来源的 `Invalid config`，而不是回退。`spawn.*` 例外：非法的生效值只禁用 `spawn_task`，普通派活照常；`config list` 中该无效生效值显示为 `null`。文件整体无法解析则由存储层告警并按空配置读；这不等同于一个合法 JSON 中的字段类型错误。插件专属值通常在该插件加载时校验；`config list` 不会为每个进程插件展开环境覆盖，也不显示访客模式的特殊默认值。
- 生效栏：**重启**＝保存不代表正在运行的实例已更新；重新启动主进程最稳妥。**插件重载**＝改文件后可用 `/plugins reload <id>` 重建已启用插件，也可重启；全局进程设置需要重载每个受影响的插件。改启动环境变量总要用新环境启动新进程。**立即**指下一次读取/执行，不改已经进行中的操作。
- `ms`：整数毫秒，默认允许 `1..2147483647`；`int`：安全整数，默认允许 `1..9007199254740991`。括号内注明不同范围；`delays` 是非空的正毫秒整数数组；`directory` 是 `""` 或绝对路径（不含 NUL）。旧键类型描述的是用途，不表示它们用了同样的注册校验。

## 进程插件、模型重试、转述与探测

| 键 | 类型 | 默认 | 环境变量 | 生效 | 用途与调节影响 |
|---|---|---:|---|---|---|
| `processPlugins.readyTimeoutMs` | `ms` | `30000` | `SHEN_PROCESS_PLUGINS_READY_TIMEOUT_MS` | 插件重载 | 发出 `init` 后等 `ready` 的时间；越大越容忍慢启动，越小越早把未就绪的进程插件标为 `broken` 并终止。默认时长的取舍见 [v0.1 发布说明](../README.md#已知行为与设计决定)。 |
| `processPlugins.callTimeoutMs` | `ms` | `300000` | `SHEN_PROCESS_PLUGINS_CALL_TIMEOUT_MS` | 插件重载 | 进程插件一次工具/命令调用等 `result` 的时间；越小越早拒绝该调用，越大能等更久。请求超时不等于结束插件进程。 |
| `processPlugins.<id>.readyTimeoutMs` | `ms` | 继承全局 | `SHEN_PROCESS_PLUGINS_<ID>_READY_TIMEOUT_MS` | 插件重载 | 仅调整一个进程插件的启动等待，例如 `desktop-win` 的变量是 `SHEN_PROCESS_PLUGINS_DESKTOP_WIN_READY_TIMEOUT_MS`。 |
| `processPlugins.<id>.callTimeoutMs` | `ms` | 继承全局 | `SHEN_PROCESS_PLUGINS_<ID>_CALL_TIMEOUT_MS` | 插件重载 | 仅调整一个进程插件的调用等待；以 `DESKTOP_WIN` 这样的形式替换 `<ID>`（连字符转下划线）。 |
| `modelRetry.maxRetries` | `int`（≥0） | `5` | `SHEN_MODEL_RETRY_MAX_RETRIES` | 重启 | 每会话累计可用的自动重试次数，不是每轮重置；越大越可能恢复，也可能等更久/多发请求；`0` 禁用重试。 |
| `modelRetry.schedules.network` | `delays` | `[2000,4000,8000,16000,32000]` | `SHEN_MODEL_RETRY_SCHEDULES_NETWORK` | 重启 | 网络、超时、5xx、流中断等的退避表；延迟调大减轻连续请求压力，调小恢复更快但可能反复碰到同一错误。次数超过表长时沿用末项。 |
| `modelRetry.schedules.rate` | `delays` | `[10000,30000,60000,120000,180000]` | `SHEN_MODEL_RETRY_SCHEDULES_RATE` | 重启 | 429 限流的退避表；调大给上游更多恢复时间，调小更早再试。次数超过表长时沿用末项。 |
| `modelRetry.maxRetryAfterMs` | `ms` | `180000` | `SHEN_MODEL_RETRY_MAX_RETRY_AFTER_MS` | 重启 | 适用条件与普通 HTTP 429 的区别见 [v0.1 发布说明](../README.md#已知行为与设计决定)。本值不得小于任一退避表项；适用时，调大会采纳更长的等待建议，调小可避免建议等待时间过长。 |
| `delivery.relayExpiresMs` | `ms` | `180000` | `SHEN_DELIVERY_RELAY_EXPIRES_MS` | 重启 | 从挂上微信转述标记到前端输出转述正文的有效期；缩短会丢弃更多迟到转述，放宽可容忍慢模型。这不是已入队消息的过期时间，也不改变显式发消息。 |
| `modelProbe.timeoutMs` | `ms` | `30000` | `SHEN_MODEL_PROBE_TIMEOUT_MS` | 立即 | 下次模型测试/连通性探测的超时；调小更快失败但可能误判慢端点，调大等待更久。不改正常对话请求的超时。 |

## 命令、文件、网页与插件辅助接口

| 键 | 类型 | 默认 | 环境变量 | 生效 | 用途与调节影响 |
|---|---|---:|---|---|---|
| `command.defaultTimeoutMs` | `ms`（≥1000） | `120000` | `SHEN_COMMAND_DEFAULT_TIMEOUT_MS` | 重启¹ | `run_command` 未指定超时时的等待，受 `command.maxTimeoutMs` 限制；越小越早终止长命令。 |
| `command.maxTimeoutMs` | `ms`（≥1000） | `600000` | `SHEN_COMMAND_MAX_TIMEOUT_MS` | 重启¹ | `run_command` 的超时上限，请求超限时被钳到此值；越大允许单条命令运行越久。 |
| `command.maxCaptureChars` | `int` | `2000000` | `SHEN_COMMAND_MAX_CAPTURE_CHARS` | 重启¹ | 合并标准输出/错误的捕获字符上限；调大保留更多但占用更多内存，调小会更早丢弃后续输出。内联输出另有固定 `200000` 字符门槛。 |
| `command.outputTailChars` | `int` | `20000` | `SHEN_COMMAND_OUTPUT_TAIL_CHARS` | 重启¹ | 返回给调用者的输出文本尾部上限；大则上下文更多，小则更省上下文；不等于落盘日志上限。 |
| `command.tempDir` | `directory` | `""` | `SHEN_COMMAND_TEMP_DIR` | 重启¹ | 超长输出的 `shen-cmd-*.log` 写到哪里；空用系统临时目录。非空须为已存在的可写目录；写失败则不返回日志路径。 |
| `command.snapshotMaxFiles` | `int` | `4000` | `SHEN_COMMAND_SNAPSHOT_MAX_FILES` | 重启¹ | 命令前后文件快照最多记录多少文件；调大覆盖更多但扫描更重，截断时放弃差异警告。 |
| `command.snapshotMaxDepth` | `int`（≥0） | `12` | `SHEN_COMMAND_SNAPSHOT_MAX_DEPTH` | 重启¹ | 命令快照的目录深度，根为 `0`；调大覆盖更深，调小更轻但遇到超深目录时快照截断，不做差异警告。 |
| `files.readPageChars` | `int` | `50000` | `SHEN_FILES_READ_PAGE_CHARS` | 重启¹ | `read`/`read_any` 默认每页字符数，受 `files.maxReadPageChars` 限制；大则读得多、上下文占用也大。 |
| `files.maxReadPageChars` | `int` | `200000` | `SHEN_FILES_MAX_READ_PAGE_CHARS` | 重启¹ | `read`/`read_any` 的单页字符上限；调小多翻页，调大允许一次返回更多。 |
| `writeLockTimeoutMs` | `ms` | `30000` | `SHEN_WRITE_LOCK_TIMEOUT_MS` | 重启 | 同一路径已有写者时等待写锁的上限；大则容许更长的排队，小则更快超时报错，不改变串行写。 |
| `webFetchFollow.idleTimeoutMs` | `ms` | `15000` | `SHEN_WEB_FETCH_FOLLOW_IDLE_TIMEOUT_MS` | 重启¹ | `web_fetch_follow` 单跳 HTTP 空闲超时；越小越快断开无数据的连接，也更易误判慢响应。 |
| `webFetchFollow.maxResponseBytes` | `int` | `2097152` | `SHEN_WEB_FETCH_FOLLOW_MAX_RESPONSE_BYTES` | 重启¹ | 单跳响应正文的字节上限；调大容许更大页面、提高内存开销，调小更早拒绝大响应。 |
| `webFetchFollow.maxTextChars` | `int` | `50000` | `SHEN_WEB_FETCH_FOLLOW_MAX_TEXT_CHARS` | 重启¹ | 解码后返回的正文字符上限；调小减少上下文，但更早截断；不减少下载字节。 |
| `webFetchFollow.totalTimeoutMs` | `ms`（≥0） | `0` | `SHEN_WEB_FETCH_FOLLOW_TOTAL_TIMEOUT_MS` | 重启¹ | 整次抓取（含跳转）的总时限；`0` 不设总时限，仍有单跳空闲超时。设为正值后越小越早结束整条链。 |
| `pluginFull.maxFileReadBytes` | `int` | `67108864` | `SHEN_PLUGIN_FULL_MAX_FILE_READ_BYTES` | 插件重载 | 完整插件接口一次读文件的字节上限；调大会容许更大的文件，也会增加内存占用。 |
| `pluginFull.shellTimeoutMs` | `ms` | `120000` | `SHEN_PLUGIN_FULL_SHELL_TIMEOUT_MS` | 插件重载 | 完整插件接口执行 shell 的默认超时；越小越早终止慢命令，插件可在调用时指定正数覆盖。这不是核心 `run_command` 上限。 |
| `pluginFull.shellMaxBufferBytes` | `int` | `16777216` | `SHEN_PLUGIN_FULL_SHELL_MAX_BUFFER_BYTES` | 插件重载 | 完整插件 shell 的 `execFile` 输出缓冲上限；调大容许更多输出，调小更容易因输出过多失败。 |
| `diagnostics.errorDetailMaxChars` | `int`（1–10000） | `160` | `SHEN_DIAGNOSTICS_ERROR_DETAIL_MAX_CHARS` | 插件重载 | 当前接到 `web-search` 的 DeepSeek 错误详情截断；越大留更多排查信息。不是所有错误日志的全局上限。 |

¹ 这些值在工具组装时读取。新工具实例（例如新建后端任务会话时组装的工具）可读取新文件；已组装的工具不逐调用重读。重启可统一刷新。

## 知识、上下文、任务与后台调度

| 键 | 类型 | 默认 | 环境变量 | 生效 | 用途与调节影响 |
|---|---|---:|---|---|---|
| `knowledge.searchPageSize` | `int` | `30` | `SHEN_KNOWLEDGE_SEARCH_PAGE_SIZE` | 重启 | 搜索的默认结果数；大则每次返回得多，小则更便于控制上下文。值偏离 `30` 时，相关模型工具才露出分页参数。 |
| `knowledge.listPageSize` | `int`（≥0） | `0` | `SHEN_KNOWLEDGE_LIST_PAGE_SIZE` | 重启 | 知识/技能列表的分页大小；`0` 保持不分页，正值越小越需要翻页。 |
| `context.memoryMaxBytes` | `int`（≥0） | `0` | `SHEN_CONTEXT_MEMORY_MAX_BYTES` | 重启 | 提示词中用户记忆摘要的 UTF-8 预算；`0` 不设此上限，正值越小纳入的内容越少。不删除存储中的记忆。 |
| `context.knowledgeIndexMaxBytes` | `int`（≥0） | `0` | `SHEN_CONTEXT_KNOWLEDGE_INDEX_MAX_BYTES` | 重启 | 提示词中知识索引的 UTF-8 预算；`0` 不设此上限，正值越小纳入的条目/摘要越少。不删除知识。 |
| `context.workspaceNoteMaxBytes` | `int` | `2000` | `SHEN_CONTEXT_WORKSPACE_NOTE_MAX_BYTES` | 重启 | 工作区必记便笺的 UTF-8 写入上限；调小更易拒绝新超限内容（不会自动裁切）。 |
| `context.libraryIndexMaxBytes` | `int` | `1200` | `SHEN_CONTEXT_LIBRARY_INDEX_MAX_BYTES` | 重启 | 工作区资料库提示索引的 UTF-8 预算；越小注入越少，不影响资料文件。 |
| `context.libraryIndexMaxEntries` | `int` | `40` | `SHEN_CONTEXT_LIBRARY_INDEX_MAX_ENTRIES` | 重启 | 最多尝试纳入索引的资料库条目数，同时受字节预算约束；调大可列更多，调小可减短提示。 |
| `context.residentTaskLimit` | `int` | `20` | `SHEN_CONTEXT_RESIDENT_TASK_LIMIT` | 重启 | 常驻任务摘要默认最多取多少条；大则保留更多任务上下文。 |
| `effects.maxAttempts` | `int` | `8` | `SHEN_EFFECTS_MAX_ATTEMPTS` | 重启 | 持久副作用队列的最大尝试次数；调大可容忍更多暂时故障，调小更早终止并记失败。 |
| `effects.minDelayMs` | `ms` | `2000` | `SHEN_EFFECTS_MIN_DELAY_MS` | 重启 | 副作用失败的起始退避；调大重试更稀疏，不能大于 `effects.maxDelayMs`。 |
| `effects.maxDelayMs` | `ms` | `60000` | `SHEN_EFFECTS_MAX_DELAY_MS` | 重启 | 副作用失败的退避上限；调大可延长连续失败后的等待，调小会更频繁再试。 |
| `effects.scanIntervalMs` | `ms` | `1000` | `SHEN_EFFECTS_SCAN_INTERVAL_MS` | 重启 | 副作用队列定时扫描间隔；越小越快处理到期项，空扫也更多。 |
| `tasks.listPageSize` | `int` | `50` | `SHEN_TASKS_LIST_PAGE_SIZE` | 重启 | 任务默认列表条数（Web UI 也在初始化时读取）；越大一页越长。核心任务工具偏离默认值时才开放分页参数。 |
| `tasks.maxSteers` | `int` | `20` | `SHEN_TASKS_MAX_STEERS` | 重启 | 单任务可接受的追加指令次数；越小越早拒收新的追加指令。 |
| `tasks.maxSteerCodePoints` | `int` | `4000` | `SHEN_TASKS_MAX_STEER_CODE_POINTS` | 重启 | 单条追加指令的 Unicode 码点上限；越大允许更长的指令。 |
| `spawn.maxDepth` | `int`（≥0） | `2` | `SHEN_SPAWN_MAX_DEPTH` | 重启 | 根深度为 `0`，台账维护；默认允许子、孙两层，不能派出深度 `3`。`0` 禁止派子任务。 |
| `spawn.maxChildren` | `int`（≥0） | `5` | `SHEN_SPAWN_MAX_CHILDREN` | 重启 | 每个父任务可派出的直接子任务累计上限。`0` 禁止派子任务。 |
| `spawn.maxTree` | `int` | `20` | `SHEN_SPAWN_MAX_TREE` | 重启 | 整棵任务树累计上限（含根，至少 `1`）。取消或删除任务不会退还额度。 |
| `watchdog.stallMinutes` | `int`（分钟） | `20` | `SHEN_WATCHDOG_STALL_MINUTES` | 重启 | `running` 任务多久无事件才算疑似停滞；调小更早提示，也更易把正常长等待算进去。 |
| `watchdog.scanIntervalMs` | `ms` | `60000` | `SHEN_WATCHDOG_SCAN_INTERVAL_MS` | 重启 | 看门狗扫描周期；越短越快发现异常，扫描更频繁。 |
| `triggers.scanIntervalMs` | `ms` | `1000` | `SHEN_TRIGGERS_SCAN_INTERVAL_MS` | 重启 | 定时触发器扫描周期；越小越快发现到期计划，扫描更频繁。 |
| `triggers.eventDedupeMs` | `ms` | `60000` | `SHEN_TRIGGERS_EVENT_DEDUPE_MS` | 重启 | 相同事件触发的去重窗口；越长越能抑制重复，也可能合并间隔较短的合法事件。 |
| `workspacesRoot` | `directory` | `""` | `SHEN_WORKSPACES_ROOT` | 重启 | 普通模式新建工作区未指定路径时的父目录；空用数据目录下的 `workspaces`。不搬迁旧工作区；访客模式使用受限的工作区根目录。 |

`spawn.*` 仅适用于非访客的内置后端 `spawn_task`，不限制前端的普通派单。原有的三个 `SHEN_SPAWN_*` 环境变量仍优先；允许首尾空白和前导零，纯空白视为未设置。JSON 值必须是数字整数。

## 随包插件的注册键

这些设置不负责启用插件。除 `config.json` 和环境变量外，可在 `plugins.json` 的 `plugins.<id>.config` 内使用不带插件名前缀的键，例如 `port`；进程插件也可在那里设置自己的 `readyTimeoutMs` / `callTimeoutMs`。本节改文件后均可重载对应插件；不需要改启用状态。

### `web-search`

| 键 | 类型 | 默认 | 环境变量 | 生效 | 用途与调节影响 |
|---|---|---:|---|---|---|
| `web-search.batchConcurrency` | `int`（1–4） | `1` | `SHEN_WEB_SEARCH_BATCH_CONCURRENCY` | 插件重载 | 同一批的查询并发数；`1` 串行，增大可提速但更容易触发上游限流。 |
| `web-search.batchTimeoutMs` | `ms`（≥0） | `0` | `SHEN_WEB_SEARCH_BATCH_TIMEOUT_MS` | 插件重载 | 整批截止时间；`0` 不设此限。正值越小，超时未完成的子查询越多。 |
| `web-search.requestTimeoutMs` | `ms` | `20000` | `SHEN_WEB_SEARCH_REQUEST_TIMEOUT_MS` | 插件重载 | 普通模式单个上游搜索请求的等待时限；越小越早放弃慢请求。访客走受限公网 GET，使用 `webFetchFollow` 的单跳空闲/整次总时限，而不是本项。 |
| `web-search.batchMaxQueries` | `int` | `12` | `SHEN_WEB_SEARCH_BATCH_MAX_QUERIES` | 插件重载 | 一批最多可提交的查询数；调大允许更大批次，会上升请求总量。 |
| `web-search.defaultLimit` | `int` | `8` | `SHEN_WEB_SEARCH_DEFAULT_LIMIT` | 插件重载 | 单次搜索默认结果数，受 `maxLimit` 限制；调大会要求更多结果。 |
| `web-search.maxLimit` | `int` | `20` | `SHEN_WEB_SEARCH_MAX_LIMIT` | 插件重载 | 单次搜索结果数上限；调小更省上下文。 |
| `web-search.batchDefaultPerQuery` | `int` | `5` | `SHEN_WEB_SEARCH_BATCH_DEFAULT_PER_QUERY` | 插件重载 | 批量搜索每查询默认结果数，受 `batchMaxPerQuery` 限制；大则每条查询尝试返回更多。 |
| `web-search.batchMaxPerQuery` | `int` | `10` | `SHEN_WEB_SEARCH_BATCH_MAX_PER_QUERY` | 插件重载 | 批量搜索每查询的结果数上限；调大可让整批返回更多内容。 |

### `ui-web`

| 键 | 类型 | 默认 | 环境变量 | 生效 | 用途与调节影响 |
|---|---|---:|---|---|---|
| `ui-web.port` | `int`（1–65535） | `7788`（访客 `7793`） | `SHEN_UI_WEB_PORT` | 插件重载 | 本机 Web UI 的监听端口，仅绑定 `127.0.0.1`。普通模式重载后用新端口；访客模式重启访客实例。`config list` 显示普通模式的默认值 `7788`。 |
| `ui-web.maxBodyBytes` | `int` | `65536` | `SHEN_UI_WEB_MAX_BODY_BYTES` | 插件重载 | API 请求正文的字节上限；越小越早拒绝大请求。 |
| `ui-web.sseHeartbeatMs` | `ms` | `15000` | `SHEN_UI_WEB_SSE_HEARTBEAT_MS` | 插件重载 | SSE 心跳间隔；缩短增加流量，放宽则连接空闲时间更长。 |

### `connector-wechat`

| 键 | 类型 | 默认 | 环境变量 | 生效 | 用途与调节影响 |
|---|---|---:|---|---|---|
| `connector-wechat.outboundMediaMaxBytes` | `int` | `20971520` | `SHEN_CONNECTOR_WECHAT_OUTBOUND_MEDIA_MAX_BYTES` | 插件重载 | 插件允许发送的单个本地媒体大小上限；调大不代表上游也接受，调小更早拒绝大文件。 |
| `connector-wechat.pollTimeoutMs` | `ms` | `36000` | `SHEN_CONNECTOR_WECHAT_POLL_TIMEOUT_MS` | 插件重载 | 收更新长轮询的 HTTP 超时；过小会频繁中断长轮询，调大能等更久。 |
| `connector-wechat.apiTimeoutMs` | `ms` | `15000` | `SHEN_CONNECTOR_WECHAT_API_TIMEOUT_MS` | 插件重载 | 发送和媒体上传准备等普通 API 的超时；越小越快判失败，慢接口可能来不及回应。 |
| `connector-wechat.mediaTimeoutMs` | `ms` | `120000` | `SHEN_CONNECTOR_WECHAT_MEDIA_TIMEOUT_MS` | 插件重载 | 通道媒体下载/上传的传输超时；越大越能容忍慢传输。不是文件大小上限。 |
| `connector-wechat.loginTimeoutMs` | `ms` | `480000` | `SHEN_CONNECTOR_WECHAT_LOGIN_TIMEOUT_MS` | 插件重载 | 扫码登录最多等待多久；调小更早要求重新发起登录。 |
| `connector-wechat.sendMaxAttempts` | `int` | `3` | `SHEN_CONNECTOR_WECHAT_SEND_MAX_ATTEMPTS` | 插件重载 | 在线发送失败时的总尝试次数（含首发）；`1` 不再试，调大增加恢复机会及等待。 |
| `connector-wechat.sendRetryBaseMs` | `ms` | `500` | `SHEN_CONNECTOR_WECHAT_SEND_RETRY_BASE_MS` | 插件重载 | 在线发送的重试间隔基数（乘以失败尝试序号）；调大更晚重试。 |
| `connector-wechat.outboxMaxAttempts` | `int` | `3` | `SHEN_CONNECTOR_WECHAT_OUTBOX_MAX_ATTEMPTS` | 插件重载 | 出站队列单条投递最多尝试次数；越小越早停止重试并标记失败。 |
| `connector-wechat.outboxRetryMaxMs` | `ms` | `60000` | `SHEN_CONNECTOR_WECHAT_OUTBOX_RETRY_MAX_MS` | 插件重载 | 出站队列失败后的重试间隔上限；越小，持续失败时重试越密。 |
| `connector-wechat.readEscalateAfter` | `int` | `3` | `SHEN_CONNECTOR_WECHAT_READ_ESCALATE_AFTER` | 插件重载 | 连续读取失败几次后上报通道级错误；调小更敏感。 |
| `connector-wechat.readDeadAfterMs` | `ms` | `86400000` | `SHEN_CONNECTOR_WECHAT_READ_DEAD_AFTER_MS` | 插件重载 | 连续多久没成功读取才把通道视为失效；调小更快判定，也更容易受临时断线影响。 |

## 旧配置键（未注册）与凭据

| 键 | 类型 | 默认 | 环境变量 | 生效 | 用途与调节影响 |
|---|---|---|---|---|---|
| `baseURL` | 字符串（URL） | `https://api.deepseek.com/v1` | 无 | 重启/下次初始化模型登记表 | 旧模型入口/初始化默认地址；注册模型已存在时请改 `models.json` 对应项，改此处不会改现有模型端点。 |
| `model` | 字符串 | `deepseek-flash` | 无 | 重启/下次初始化模型登记表 | 初始化时的旧默认模型名；已有模型登记时使用登记表。 |
| `sessionId` | 字符串 | `shen-main` | 无 | 重启 | 前端会话 ID；改名会载入不同会话，不是重命名已有记录。访客未配置时用 `shen-friend-main`。 |
| `language` | 字符串 | `zh-CN`（仅旧配置默认） | `SHEN_LANG`（实际界面语言入口，不是此 JSON 字段的覆盖） | 环境变量重启；JSON 不接线 | `config list` 仍显示旧字段，但当前 i18n 不读它；用 `SHEN_LANG=zh-CN` 或 `SHEN_LANG=en`，未设时按系统/环境语言探测。 |
| `modelTimeouts.streamIdleTimeoutMs` | 毫秒数（正数） | `120000` | 无 | 重启/重建模型提供器 | 正常模型流的首块/块间空闲上限；太小会误杀有效慢流，调大则断流要等更久。`models.json` 的单模型设置可覆盖。 |
| `modelTimeouts.timeoutMs` | 毫秒数（正数） | `600000` | 无 | 重启/重建模型提供器 | 正常模型单次请求的超时；缩短会更早结束慢请求，调大让请求可等待更久。`models.json` 的单模型设置可覆盖。 |
| `outputViaTool` | 布尔 | `true` | 无 | 立即（下次判定；已组装的提示不保证刷新） | 仅 `false` 关闭要求结构化发送的提示规则，并恢复正文自动转发路径；已发消息不受影响。 |
| `workspaceConcurrency` | 整数 | `1` | 无 | 重启 | 单个工作区允许的并行任务数；`1` 保持串行，调大允许同时跑多个任务，应确认不会争用同一工作区文件。 |
| `tailGraceMs` | 毫秒数（非负） | `600` | 无 | 重启 | 后端轮次结束后，等工具/会话连续安静多久才放行同工作区的下一任务；调小更快放行，调大防止尾轮交叠。 |
| `tailMaxWaitMs` | 毫秒数（正数） | `120000` | 无 | 重启 | 放行下一任务前等待尾轮的最大时间（实际不低于 `tailGraceMs`）；调小可更早释放排队，调大给尾轮更多收尾时间。 |

未列为注册项的访客专用 `modelKeys` 是 `config.json` 对应 `models.json` 的 `SHEN_FRIEND_KEY_*` 凭据映射，无默认凭据；不要公开此文件。

`writeLockTimeoutMs` 同时在旧默认和注册表中出现，实际按上表的注册键处理。`SHEN_API_KEY` 是默认密钥变量名，不是 `config.json` 键；凭据保存在 `credentials.json`，模型也可指定自己的 `apiKeyEnv`。不要把密钥写进配置示例。插件启用、模型和 MCP 的管理入口见 [使用指南](USAGE.md) 和 [插件规范](PLUGIN.md)。
