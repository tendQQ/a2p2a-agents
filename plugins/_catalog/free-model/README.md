# Kilo Auto Free for a2p2a-agents 0.2.0

模型列表中的 `free-model` 接入 Kilo 公共网关的 `kilo-auto/free`。网关动态挑选上游模型。支持纯文本对话和逐块输出。当前匿名调用无需 API Key、Cookie 或登录。

## 安装和启用

1. 在目标 a2p2a 里运行 `/home` 确认数据目录。将本插件的四个文件直接放到 `<数据目录>/plugins/free-model/`。若该处已装同名插件，先检查现有版本。源码中的 `_catalog` 不会被宿主自动装载。
2. 首次复制后，重开一次**目标 a2p2a 实例**，让 `/plugins` 发现插件。插件默认关闭。尚未配置任何模型时，可先从终端运行 `a2p2a plugins enable free-model`，再启动 `a2p2a`。从 A 源码运行时用 `node bin/shen.mjs` 代替 `a2p2a`。
3. 在会话里运行 `/plugins enable free-model`，再运行 `/model use free-model`。已被发现的插件可以在当前实例内完成启用与切换。用 `/model` 查看选择，再用 `/new` 开一个只含可公开内容的对话。
4. 运行 `/plugins disable free-model` 关闭。插件撤掉自己的模型与流监听，已有的用户模型保留。如果当前选中了免费模型，则回到启用前仍在列表中的对应模型，找不到时选第一个现有模型。若没有其他模型，下一次对话需先配置一个。

`/model test` 直连登记表，因此会访问本插件的本地占位地址 `127.0.0.1:0`。通过实际文本对话验证可用性。不要编辑插件管理的模型条目。同 ID 的用户条目优先，插件会拒绝覆盖。宿主的模型列表可能显示未配置 Key，实际 Kilo 请求是匿名的。

## 渠道与数据

免费额度、可用地区、匿名门槛和实际模型均由 Kilo 控制。HTTP 401/403 表示拒绝匿名访问，404 表示接口或模型不可用，429 表示限流。插件把状态传回宿主。不要把免费渠道用于需要稳定可用性的任务。

系统提示、当前文本和对话历史会发送到第三方网关。网关及模型提供方可能留存提示并用于改进服务。请从新会话开始，只提交可以交给第三方的内容。MVP 不发送工具定义，不支持执行工具、已有工具调用历史、图片或附件。模型输出的思考字段不显示或追加到对话。 [Kilo Auto Model](https://kilo.ai/docs/code-with-ai/agents/auto-model)

## 上游和许可

Kilo 接入方案来自 Ebony-Vinyl 的 `dsh-our-free-model` v2.9.2（MIT），commit `6ae1306da663a7fae25157b6d2aa70115cead06f`。这里为 a2p2a 重写了匿名请求、SSE 映射、模型登记和插件启停，采用 Cordis `llm/stream` 包裹宿主的现有路由。只保留一个 Kilo 模型，无额外依赖。LICENSE 保留 Ebony-Vinyl 的 MIT 正文与署名。 [上游 v2.9.2](https://github.com/Ebony-Vinyl/dsh-our-free-model/tree/6ae1306da663a7fae25157b6d2aa70115cead06f)
