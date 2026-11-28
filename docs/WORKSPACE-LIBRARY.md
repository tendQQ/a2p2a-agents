# a2p2a-agents 核心必读与工作区资料库

核心必读沿用现有 .shen/must-remember.md（需求中的 note.md）：所有后端必须读，2000 UTF-8 字节硬上限，动态提示段 order 400；note_read / note_write 行为不变。

资料放在工作区根目录 library/，支持子目录，只索引 .md 文件（扩展名不区分大小写），不跟随目录或文件符号链接。例如：

	library/design/游戏设计.md
	library/history/2026-01.md

每份资料首行必须写一句说明：

	<!-- summary: 世界观、关卡结构、美术方向 -->

第二行起写正文。沿用现有 write 工具写 library/xxx.md 即可，不新增工具或 API；直接编辑文件也生效。summary 是写入约定，通用 write 工具不改变语义、不额外拦截；旧资料没有 summary 时，以首个非空、非 HTML 注释起始行兜底（去掉 Markdown 标题标记），仍没有就显示“（无说明）”。说明统一截至 40 个 Unicode 码点；文件头最多读 8192 字节，summary 应保持简短。

索引紧跟核心必读，仍在动态段 order 400 中，显示 library/ 相对工作区路径，按完整相对文件名字典序排序。需要正文时用 read 按路径读取，不要全读。资料正文不自动注入；无 summary 时仅第一行正文用于说明。

索引预算包含标题、换行和“N 条未列出”：最多 1200 UTF-8 字节、最多 40 条，任何一个限制先到就停止，并标明剩余条数。library/ 不存在、为空、没有 Markdown 文件时，严格无新增输出。目录或文件读取失败会报错，不伪装成空资料库。

常量位于 src/knowledge.mjs：LIBRARY_DIR、LIBRARY_INDEX_LIMIT、LIBRARY_INDEX_MAX_ENTRIES、LIBRARY_HEADER_BYTES、LIBRARY_DESCRIPTION_CHARS。索引每轮动态生成，不改现有核心必读，不写索引缓存。

一个工作区的资料数量和正文总大小没有新增硬上限（受磁盘及扫描耗时限制）；自动注入的资料索引始终不超过 1200 字节，最多 40 条，其余按需读取。

验收：node tools/library-index-test.mjs。使用临时 SHEN_HOME 并打印 db 路径，本地模拟模型捕获真实 CLI 的后端请求，原请求和 CLI 日志保存在打印的临时目录；改前基线由 r13-baseline-loader.mjs 只在测试子进程内读取 knowledge.mjs.orig-r13。
