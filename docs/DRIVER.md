# 外部智能体驱动接口（Driver API v1）

当一个工作区的任务应该交给另一个智能体（例如本机外部 CLI），而不是交给 a2p2a 的 DSH 模型后端时，写一个 **driver** 插件。宿主负责排队、任务台账、取消信号、交付路径核验和完成通知。适配器负责启动外部智能体、解释预设、传入任务上下文、处理附件与 MCP、等待退出，以及将外部结果转换为下面的返回值。本项目不提供 Codex 适配，不定义 Codex 的预设选择规则，也不会替适配器上传任何东西。

## 安装与选择

把 `shen-plugin.json` 和 `index.mjs` 放到数据目录的 `plugins/<插件目录>/`（数据目录由 `A2P2A_HOME` / `SHEN_HOME` 选择）；随包示例在 `plugins/driver-echo/`。清单最小示例：

```json
{
  "id": "driver-example",
  "name": "Example adapter",
  "version": "1.0.0",
  "apiVersion": "1",
  "runtime": "node",
  "entry": "index.mjs",
  "kinds": ["driver"],
  "scope": "backend",
  "defaultEnabled": false
}
```

- 安装后启动 a2p2a，用 `/plugins enable driver-example` 启用。`/plugins` 列出注册的驱动 ID，`/plugins show driver-example` 列出名称和能力。插件清单的 ID 用于启用；入口默认导出的 **driver ID** 用于派发，两者可以不同（示例是 `driver-echo` / `echo`）。`ready` 表示已注册，不代表 `probe()` 已通过。
- 只支持 `runtime: "node"`，`scope` 为 `backend` 或 `both`。入口直接 `export default` 导出 driver 对象，不需要 `setup()`。重复 driver ID、非法字段或缺少 `run()` 会导致插件装配失败，可在 `/plugins` 查看具体错误。禁用/重载后，未开跑的任务到队首时重新查找原 ID，不会静默改派 DSH；已经进入 `run()` 的调用不会因插件禁用自动取消；若 `probe()` 期间驱动被禁用或替换，任务会在 `run()` 之前停为 `blocked`。
- 正常派发工具：`task_dispatch({workspace:"demo", goal:"制作报告", driver:"echo", preset:"my-preset", attachments:["materials/input.md"]})`。`driver` 不传取工作区默认；未设外部默认时沿用原来的 DSH 模型/预设选择。`driver:"dsh"` 可强制本次用原路径。外部驱动中 `model` 不参与路由，`preset` 不查 DSH 预设表，直接传名称。`attachments` 非空只用于外部驱动；相对路径以工作区为准。
- 新工作区用 `workspace_add({id:"demo", driver:"echo"})`；已有工作区用 `workspace_set_driver({workspace:"demo", driver:"echo"})`。将 `driver` 设为 `dsh` 清除外部默认。不指定、未知或已关闭不是同一件事：显式指定未加载的 ID 会报错，不自动降级。
- 例：`/plugins enable driver-echo` 后派 `task_dispatch({workspace:"demo", goal:"验证驱动链路", driver:"echo", preset:"demo"})`。Echo 发进度，在工作区 `deliverables/` 写一份收据并报告绝对路径；不调用外部服务。

## 入口对象

| 字段 | 类型 / 必填 | 说明 |
|---|---|---|
| `id` | `string`，是 | 主机内唯一，匹配 `[a-z][a-z0-9-]{0,40}`，`dsh` 保留。 |
| `name` | 非空 `string`，是 | 给人看的名称。 |
| `capabilities` | 对象，可省略 | 属性均可省略；只支持 `stream`（发中间进度）、`cancel`（配合取消）、`mcp`（接入 MCP）、`presets`（支持适配器自己的预设），值均为 `boolean`。未声明等于不承诺。控制参数中，只有 `mcp: true` 会打开配置传递；其余为能力说明，回调、取消信号和预设字符串仍会传入。 |
| `probe` | `() => Promise<{ok:boolean, version?:string, reason?:string}>`，可省略 | 每次开跑前检查可执行文件/版本/配置；不做任务。缺前置条件用 `{ok:false, reason:"具体缺项"}`，不调用 `run()`，任务为 `blocked`。应快速返回；`probe()` 没有取消参数。如果检查抛错或形状错误，任务为 `failed`。 |
| `run` | `(input) => Promise<Result>`，是 | 一个任务一次调用；等实际结束后返回，只有返回值会结账。也可同步返回，但耗时操作不得阻塞宿主事件循环。 |

`run(input)` 的字段（宿主总会提供）：

| 字段 | 类型 | 含义 |
|---|---|---|
| `goal` | `string` | 目标全文，含在排队时收到的补充指令。 |
| `workspacePath` | `string` | 本机工作区绝对路径。作为外部工具的工作目录；不要改宿主进程的全局 `cwd`。 |
| `note` | `string` | `.shen/must-remember.md` 的内容；读不到时为空。 |
| `preset` | `string` | 用户选的名字；省略时为空字符串，默认行为由适配器解释。 |
| `mcpConfig` | `McpServer[]` | `mcp:true` 时按服务器名合并：插件注册 < 数据目录的 `mcp.json` < 此工作区 `.shen/mcp.json`；未启用能力或没配置时是 `[]`。传服务器配置，不传内核进程、会话或 MCP 客户端。 |
| `attachments` | `string[]` | `task_dispatch.attachments` 提供的本机绝对路径，无附件则 `[]`。宿主不复制、不上传、不核验存在性；适配器读取前应自行验证。前端通道收到的附件不会自动透传，需在派单时显式传路径。 |
| `onEvent` | `(event: DriverEvent) => void` | 进度/日志出口，不写任务终态。见下。 |
| `signal` | `AbortSignal` | 此次运行的取消信号；不论是否声明 `cancel` 都会传入。 |

`McpServer` 是包含 `serverName:string`、`transport:"stdio"|"streamable-http"` 的服务器描述。按 transport 附带 `stdio` 的 `command:string`、`args?:string[]`、`env?:object`、`cwd?:string`，或 HTTP 的 `url:string`、`headers?:object`。可含 `toolCallTimeoutMs?:number`、`failOnStartupError?:boolean`；插件提供的描述可能含来源字段。工作区 `.shen/mcp.json` 顶层是数组，`stdio` 若不指定 `cwd` 则以工作区为默认；若指定相对 `cwd` 也以工作区为基准。适配器自行转换成目标智能体认识的格式。不要把 `headers` / `env` 里的凭据写到日志、交付物或远端提示词中。

## 返回值与台账

| 字段 | 类型 / 必填 | 含义 |
|---|---|---|
| `status` | `"done" \| "blocked" \| "failed"`，是 | `done` = 已交付；`blocked` = 真缺前置条件或输入；`failed` = 执行出错。非法返回或抛错会记录 `failed`。 |
| `resultPath` | `string`，可省略，默认 `""` | 已产生的文件或目录。相对路径按工作区解析；绝对路径保持绝对。与 `finish_task` 同样核验存在性；不存在不算完成。无文件交付可留空。 |
| `note` | `string`，可省略，默认 `""` | 给人看的交付说明或失败诊断，不要填到 `missing`。可以是唯一的交付（例如只需报告检查结论）。 |
| `missing` | `string`，可省略，默认 `""` | 只写真实缺项，如「缺少 input.csv」。不要写「无」或放个人说明。和 `finish_task` 一样识别空值/占位符；有真实缺项或路径不存在时，`done` 会落为 `blocked`；声称 `blocked` 却没报真实缺项且没有无效路径的，记作契约错误 `failed`。显式 `failed` 保持失败。 |
| `usage` | JSON 对象，可省略 | 适配器的计量信息，例如 `{ "inputTokens": 120 }`，在原始台账 `driver_usage` 列保存为 JSON；不计入 DSH 模型用量。 |

台账和 DSH 共用，正常轨迹 `pending → running → done/blocked/failed`，照常发终态事件和通知。路径与缺项沿用 `finish_task` 规则，驱动不调用 `finish_task`。v1 只做单次运行，没有 DSH 会话；不支持 `finish_task.ask` 后接 `task_answer`，或在运行中 `task_steer`。排队中的 `task_steer` 仍会把补充拼进目标。驱动应在能继续之前一次性收齐输入，或用 `blocked` 说明真实缺项，不要用 `missing` 提问。

## 事件和取消

`DriverEvent` 为 `{type:"log"|"progress"|"result", message:string, percent?:number}`。`message` 必须是非空文本；`percent` 仅 `progress` 可带，范围 0–100。

- `log`：过程摘要；`progress`：阶段进度或百分比；`result`：提示产物已生成，**不等于交付**，仍须 `return`。
- 终端即时显示 `#任务编号 [驱动/类别 百分比] 消息`，不会单独唤醒前端或发微信。启用 `ui-web` 时，已鉴权的 `/events` SSE 订阅者收到 `event: bus`，数据形状为 `{type:"driver-event", kind, taskId, workspace, driver, message, percent?}`，静态页不主动渲染。最终结果仍按普通任务通知。不要流式上报密钥、完整环境或敏感的附件内容。
- `task_cancel` 和 `/stop` 会将台账置为 `cancelled`，并触发正在执行的驱动的 `signal` 上的 `abort` 事件。排队取消不会启动驱动；已取消或已完成的调用不能再发事件或覆盖终态。请在开跑前调用 `signal.throwIfAborted()`，将信号传给 I/O，监听 `abort` 并终止外部进程及其子进程；在 `finally` 清理监听、临时文件及其他资源。取消不会撤销已写文件。宿主不能强杀未配合的插件；同工作区的串行队列要等旧调用真正退出才继续。

**信任边界**：驱动在宿主 Node 进程内运行，具有本机用户权限，不是沙箱；访客模式不支持。只安装可信代码，避免共享 `process.cwd()` 或修改全局 `process.env`；不要默认写其他工作区或转发秘密/文件。权限和外部上传由适配器承担，必须先取得用户同意。各工作区的任务可能并发调用同一个驱动实例；每次调用的状态应独立保存。

## 最小可运行示例

配合上面的清单保存为 `index.mjs`。仅用 Node 标准库，不需要装依赖，不会联网。完整多字段参考见 [driver-echo/index.mjs](../plugins/driver-echo/index.mjs)。

```js
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

export default {
  id: 'example', name: 'Example adapter',
  capabilities: {stream: true, cancel: true},
  async probe() { return {ok: true}; },
  async run({goal, workspacePath, preset, onEvent, signal}) {
    signal.throwIfAborted();
    onEvent({type: 'progress', message: '正在写收据', percent: 25});
    const dir = join(workspacePath, 'deliverables');
    await mkdir(dir, {recursive: true});
    const resultPath = join(dir, `${new Date().toISOString().slice(0, 10)}-${randomUUID()}.md`);
    await writeFile(resultPath, `# 收据\n\n${goal}\n\n预设: ${preset}\n`,
      {encoding: 'utf8', flag: 'wx', signal});
    onEvent({type: 'result', message: '收据文件已生成'});
    return {status: 'done', resultPath, note: '已生成收据'};
  },
};
```
