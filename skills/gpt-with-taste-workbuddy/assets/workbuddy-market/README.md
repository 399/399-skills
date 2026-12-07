# GPT with Taste · WorkBuddy 插件

完整上游行为版本：2.1.0（commit `f4b569274a16cbf0268e802620dd863f44efcefd`）。六份指令文本保持原文；插件本身不下载资源，不更改用户配置。

## 使用

1. 在 WorkBuddy Code CLI 执行 `codebuddy plugin marketplace add /path/to/gpt-with-taste-workbuddy`，然后执行 `codebuddy plugin install gpt-with-taste-workbuddy@taste-workbuddy-local`。若 `codebuddy` 不在 PATH，本机 CLI 位于 `/Applications/WorkBuddy.app/Contents/Resources/app.asar.unpacked/cli/bin/codebuddy`。插件根目录是包含 `.codebuddy-plugin/plugin.json` 的目录；校验两份清单分别执行 `codebuddy plugin validate /path/to/gpt-with-taste-workbuddy/.codebuddy-plugin/plugin.json` 与 `codebuddy plugin validate /path/to/gpt-with-taste-workbuddy/.codebuddy-plugin/marketplace.json`；Hook 的真实注册与注入还需新会话测试。
2. 在新会话运行 `/taste-setup` 核对 Main 规则。**本机已有 `~/.workbuddy/rules/gpt-with-taste.md`，去除规则 frontmatter 后的正文与打包 `main.md` 一致，不应再复制一次。** CLI 文档的用户规则入口为 `~/.codebuddy/rules/`；桌面会话是否加载 `~/.workbuddy/rules/` 需在实际接收上下文验收。其他机器也应按当地规则入口配置常驻行为，不能仅安装插件就宣称 Main 已生效。
3. 委派时使用 `/taste-delegate`；只有独立代理、没有 Main 统筹时使用 `/taste-standalone`。插件自动 Hook 仅处理用户消息，子代理和协作者消息走显式技能路径。

## 行为与边界

- `UserPromptSubmit` 通过原生 command Hook 注入原版 `user-steer.md` 的 `additionalContext`。原消息不变，每次用户提交只输出一份提醒。插件故意不接 `SubagentStart`、`TaskCompleted` 等事件；它们的 payload 与提醒进入哪个代理下一次请求的关系尚未完成端到端验证，不能仅凭事件名投递 Main/Sub 提醒。设置 `GPT_WITH_TASTE_VERIFICATION_TOKEN` 时，Hook 会在提醒末尾追加测试令牌；正常使用时不要设置该变量。
- `main.md` 不在 Hook 中重复注入；插件也不会替换 WorkBuddy 的身份、工具权限、项目规则与记忆层。
- `node` 必须在**实际 Hook 进程**的 PATH 中可用。此机受管 Node 路径为 `/Users/a399/.workbuddy/binaries/node/versions/22.22.2-2/bin/node`；如果 CLI Hook 中找不到 `node`，在安装环境为 Hook 提供 Node 22+ 再验证。
- WorkBuddy Code CLI 文档支持插件与 Hook，但未明确承诺 WorkBuddy 桌面版同样加载该插件。因此此包可交付安装，桌面端生效仍须真实会话验收；不要把本地脚本测试算作桌面端验证。

## 验收与回退

在目标环境检查插件是否加载、Hook 是否注册，提交真实用户消息并确认下一次 Main 模型请求只收到一次原版 `user-steer.md`；子代理任务检查 `sub.md` 与 `sub-steer.md` 的完整传递，协作者结果检查 `agent-steer.md` 的显式消费。验证身份与现有常驻规则仍各自只加载一次。

禁用或卸载插件即可停止 Hook 与插件技能。若另行改过 Main 规则，仅按当时记录的变更范围恢复备份，卸载插件不会自动回滚规则文件。

上游来源：[NB-Corp/gpt-with-taste](https://github.com/NB-Corp/gpt-with-taste)；移植原则见其 `docs/harnesses/porting.md`。上游 MIT 许可和 NOTICE 在 `upstream/`，本适配代码同为 MIT。
