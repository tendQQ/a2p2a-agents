export default {
  "zh-CN": {
    "plugins.manifest.parse-manifest.manifest-must-json-object": "清单必须是 JSON 对象",
    "plugins.manifest.parse-manifest.invalid-plugin-id-arg1": "id 不合法：{{arg1}}（要求 ^[a-z][a-z0-9-]{1,40}$）",
    "plugins.manifest.parse-manifest.api-version-must-api-version": "apiVersion 需要 \"{{API_VERSION}}\"，收到 {{arg2}}",
    "plugins.manifest.parse-manifest.runtime-must-one-arg1": "runtime 只能是 {{arg1}}，收到 {{runtime}}",
    "plugins.manifest.parse-manifest.unknown-plugin-capability-kinds": "kinds 里有未知能力：{{kind}}",
    "plugins.manifest.parse-manifest.kinds-must-list-least": "kinds 不能为空（没有能力的插件不该存在）",
    "plugins.manifest.parse-manifest.scope-must-one-arg1": "scope 只能是 {{arg1}}，收到 {{scope}}",
    "plugins.manifest.parse-manifest.runtime-process-requires-command": "runtime=process 必须给 command",
    "plugins.manifest.parse-manifest.runtime-mcp-requires-command": "runtime=mcp 必须给 command",
    "plugins.manifest.load-manifest-from.dir-does-contain-arg2": "{{dir}} 里没有 {{arg2}}",
    "plugins.manifest.load-manifest-from": " 或 ",
    "plugins.manifest.load-manifest-from.manifest-valid-json-arg1": "清单不是合法 JSON：{{arg1}}"
  },
  "en": {
    "plugins.manifest.parse-manifest.manifest-must-json-object": "The manifest must be a JSON object.",
    "plugins.manifest.parse-manifest.invalid-plugin-id-arg1": "Invalid plugin ID: {{arg1}} (must match ^[a-z][a-z0-9-]{1,40}$)",
    "plugins.manifest.parse-manifest.api-version-must-api-version": "apiVersion must be \"{{API_VERSION}}\"; got {{arg2}}",
    "plugins.manifest.parse-manifest.runtime-must-one-arg1": "runtime must be one of {{arg1}}; got {{runtime}}",
    "plugins.manifest.parse-manifest.unknown-plugin-capability-kinds": "Unknown plugin capability in kinds: {{kind}}",
    "plugins.manifest.parse-manifest.kinds-must-list-least": "kinds must list at least one capability.",
    "plugins.manifest.parse-manifest.scope-must-one-arg1": "scope must be one of {{arg1}}; got {{scope}}",
    "plugins.manifest.parse-manifest.runtime-process-requires-command": "runtime=process requires command.",
    "plugins.manifest.parse-manifest.runtime-mcp-requires-command": "runtime=mcp requires command.",
    "plugins.manifest.load-manifest-from.dir-does-contain-arg2": "{{dir}} does not contain {{arg2}}",
    "plugins.manifest.load-manifest-from": " or ",
    "plugins.manifest.load-manifest-from.manifest-valid-json-arg1": "The manifest is not valid JSON: {{arg1}}"
  }
};
