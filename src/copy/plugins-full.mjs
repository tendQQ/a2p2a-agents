export default {
  "zh-CN": {
    "plugins.full.need-knowledge.knowledge-base-available-until": "脑库还没打开（内核起来之后才有；这会儿拿不到就如实报错，不假装有）",
    "plugins.full.read.file-too-large-size": "文件太大（{{size}} 字节 > {{FILE_LIMIT_BYTES}}）：{{target}}",
    "plugins.full.all.configuration-access-unavailable-host": "配置读写没接上（宿主启动时没注入 configProvider）",
    "plugins.full.set.configuration-merge-writes-unavailable": "配置合并写没接上",
    "plugins.full.unset.full-configuration-writes-unavailable": "配置整份写没接上",
    "plugins.full.list.host-does-provide-plugin": "插件管理没接上（这个宿主没织进来）"
  },
  "en": {
    "plugins.full.need-knowledge.knowledge-base-available-until": "The knowledge base is not available until the kernel starts. This request failed rather than returning a placeholder.",
    "plugins.full.read.file-too-large-size": "File is too large ({{size}} bytes > {{FILE_LIMIT_BYTES}}): {{target}}",
    "plugins.full.all.configuration-access-unavailable-host": "Configuration access is unavailable: the host has no configProvider.",
    "plugins.full.set.configuration-merge-writes-unavailable": "Configuration merge writes are unavailable.",
    "plugins.full.unset.full-configuration-writes-unavailable": "Full configuration writes are unavailable.",
    "plugins.full.list.host-does-provide-plugin": "This host does not provide plugin management."
  }
};
