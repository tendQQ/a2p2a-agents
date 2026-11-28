# browser-cdp

前端只注册 `browser_cdp`，补 B 的磁盘上传、下载目录/完成状态与关闭浏览器。B 的 9 个工具照常使用；不注册 A，不启动浏览器，不提供截图。

先用 B `browser_open` 启动自己的独立浏览器，传 `launch.userDataDir` 和 `port`，`killExisting:false`。在此插件的配置中填同一 `port` 与绝对路径 `userDataDir`，然后 reload 插件。默认端口为 9222；profile 默认空，未配置时拒绝操作。

```json
"browser-cdp": {
  "enabled": true,
  "config": {
    "port": 9222,
    "userDataDir": "C:\\your-a2p2a-home\\browser-profile"
  }
}
```

连接固定为 `127.0.0.1` 和配置端口，无 host/URL/任意 CDP 方法参数。每次操作先核对浏览器的 `--remote-debugging-port`、`--user-data-dir`；优先 `Browser.getBrowserCommandLine`。B 未带 `--enable-automation` 时，在 Windows 上只读查询浏览器进程命令行核对，不更改/停止进程。其它平台需要浏览器支持 `Browser.getBrowserCommandLine`，否则拒绝操作。

调用示例：

```js
browser_cdp({action:'upload', selector:'input[type=file]', path:'C:\\data\\example.txt', tabId:'B 返回的标签 ID'})
browser_cdp({action:'download', path:'C:\\data\\downloads', selector:'a.download', tabId:'同一标签 ID'})
browser_cdp({action:'close'})
```

- `upload`：`path` 为真实磁盘文件；相对路径按调用时 cwd 解析。用 `DOM.setFileInputFiles`，返回磁盘 name/size，页面业务结果仍由 B 回读。
- `download` 带目录和 selector：设置 `Browser.setDownloadBehavior`，点击目标，保持临时连接直至完成/失败，最多 60 秒；完成须收到 CDP completed 并核对磁盘文件大小。返回精确落盘路径、目录、大小与 suggestedFilename。
- `download` 只带目录：先返回 armed，连接继续保留；用 B 点击/导航触发下载，然后 `browser_cdp({action:'download'})` 轮询状态。这样适用于必须由 B 发起的交互。60 秒未完成会 timeout 并释放连接，同一时间只管理一份下载；超时后需重新准备。
- 下载用 `allowAndName`，实际文件名为 CDP guid，网页建议的文件名单独返回。这避免同名文件覆盖与平台重名后缀歧义；不自动重命名或删除文件。页面/标签按 tabId 匹配；省略时选该实例的第一个 page。CDP 下载目录行为作用于该浏览器默认上下文，所以下载窗口内应只触发预期的一份下载。
- 临时下载结束、取消、断连、reload/dispose 时恢复 default 并关闭连接；不把目录配置永久留给浏览器。任务返回 armed 后可轮询；armed 不等于 completed。
- `close` 调用 `Browser.close`，成功必须确认 CDP HTTP 端点消失；关闭整个已核验的独立实例。插件 reload/dispose 只释放自身连接，不关闭浏览器。

`node plugins/browser-cdp/test.mjs` 是真实浏览器验收，临时 SHEN_HOME、独立 profile、本地 HTTP 页；同时抓模型 HTTP 请求校验 schema。已接入 `npm test`，不需要下载依赖，使用本机 Chrome/Edge。测试只会关闭自己启动的实例；profile 与日志留作证据。
