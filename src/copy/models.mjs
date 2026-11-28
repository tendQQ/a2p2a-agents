export default {
  "zh-CN": {
    "models.require-valid.invalid-model-id-arg1": "模型 id 不合法：「{{arg1}}」，只能字母数字下划线横线且不超过 32 字",
    "models.require-valid.endpoint-url-required": "缺少接口地址",
    "models.require-valid.endpoint-url-must-start": "接口地址必须以 http:// 或 https:// 开头",
    "models.require-valid.model-name-required": "缺少模型名称",
    "models.add-model.model-id-already-exists": "模型 id 已存在：{{arg1}}（要改就用 model_update）",
    "models.add-model.api-key-environment-variable": "密钥环境变量名冲突：{{arg1}}（已有模型在用）。给这个模型显式指定 apiKeyEnv，或换一个 id",
    "models.update-model.unknown-model-id": "没有这个模型：{{id}}",
    "models.remove-model.least-one-model-must": "至少要留一个模型，不能删到空",
    "models.use-model.role-must-frontend-backend": "role 只能是 frontend / backend（也接受「前端」「后端」），收到：{{role}}",
    "models.load-keys.credential-migration-failed-file": "凭据迁移失败：{{file}} 还是旧格式（{apiKey}），升级成 {version,keys} 时写盘失败（{{arg2}}）。原文件没有改动，密钥还在里面；修好这个目录的写权限后重跑即可。",
    "models.save-key.api-key-cannot-empty": "密钥不能为空"
  },
  "en": {
    "models.require-valid.invalid-model-id-arg1": "Invalid model ID: \"{{arg1}}\". Use at most 32 letters, digits, underscores, or hyphens.",
    "models.require-valid.endpoint-url-required": "An endpoint URL is required.",
    "models.require-valid.endpoint-url-must-start": "The endpoint URL must start with http:// or https://.",
    "models.require-valid.model-name-required": "A model name is required.",
    "models.add-model.model-id-already-exists": "Model ID already exists: {{arg1}} (use model_update to change it).",
    "models.add-model.api-key-environment-variable": "API key environment variable conflicts: {{arg1}} is already used by another model. Set apiKeyEnv explicitly or choose another ID.",
    "models.update-model.unknown-model-id": "Unknown model: {{id}}",
    "models.remove-model.least-one-model-must": "At least one model must remain.",
    "models.use-model.role-must-frontend-backend": "Role must be frontend or backend (aliases \"前端\" and \"后端\" are also accepted); received: {{role}}",
    "models.load-keys.credential-migration-failed-file": "Credential migration failed: {{file}} still uses the old {apiKey} format. Saving it as {version,keys} failed ({{arg2}}). The original file and key were not changed. Fix directory permissions and retry.",
    "models.save-key.api-key-cannot-empty": "The API key cannot be empty."
  }
};
