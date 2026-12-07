---
name: gpt-with-taste-workbuddy
description: >-
  Use when the user wants GPT with Taste behavior in WorkBuddy, complete Main/Sub
  prompts, explicit Taste delegation, or setup and verification of the WorkBuddy
  plugin. Load the original prompts rather than rewriting them. UserPromptSubmit
  is automated by the bundled plugin; child-agent and collaborator steering uses
  explicit delegation because those event routes are not guaranteed.
---

# GPT with Taste · WorkBuddy 适配

使用完整上游原文改善判断、执行、表达与交接；需要自动用户输入提醒时，安装本 Skill 附带的 WorkBuddy 插件。技能被加载不等于允许写全局规则、安装插件或扩大代理权限。

## 资源位置

所有路径相对本 Skill 所在目录。完整 WorkBuddy 插件发行包在 `assets/workbuddy-market/`，插件根为该目录本身；其中包含 `.codebuddy-plugin/plugin.json`、`hooks/`、`skills/`、`scripts/` 和 `upstream/`。

先确认用户要的是当前任务指导、全局 Main 配置、子任务委派、自动用户提醒，还是只读检查。按所需模式读取原文，不一开始把全部长提示和工具堆入上下文。

- 仅当前任务使用 Taste：读取并使用 `assets/workbuddy-market/upstream/dist/codex/main.md`，不写全局文件。
- 首次配置或检查全局 Main：走 `assets/workbuddy-market/skills/taste-setup/SKILL.md`。
- 存在值得独立推进的子任务：走 `assets/workbuddy-market/skills/taste-delegate/SKILL.md`。
- 没有 Main 统筹、需要独立代理规则：读取 `assets/workbuddy-market/upstream/dist/codex/independent.md`。
- 处理协作者或子代理返回：读取 `assets/workbuddy-market/upstream/dist/codex/agent-steer.md`，不要假定 Hook 自动注入。
- 要求每次用户输入自动提醒：安装并启用附带插件，再用新会话做实际验收。

## 当前任务指导

1. 读取 `assets/workbuddy-market/upstream/source.json`，确认 bundled 版本和固定 commit。
2. 完整读取 `assets/workbuddy-market/upstream/dist/codex/main.md`，在当前任务和现有权限范围内使用；不能用本 Skill 摘要替代正文，不翻译改写后冒充原文。
3. 用户要求哪一阶段就完成哪一阶段；保留具体角色、语言、工具和安全边界。不得因一般性的主动执行建议扩大授权。

此模式不依赖插件 Hook，也不会令宿主自动向未来输入添加提醒。安装 Skill 本身不会自动安装插件、写全局规则或创建子代理。

## 持久 Main 配置

限明确要配置 WorkBuddy 用户规则的场景。先完整读取 `assets/workbuddy-market/skills/taste-setup/SKILL.md`，按其中的状态与授权流程执行；不要把完整 Main 放进本 Skill frontmatter 或 Hook 每次注入。

已有同版本完整 Main 时不重复追加。完成持久配置后用新会话验证规则是否实际进入模型上下文；文件存在不等于桌面会话已加载。

## 显式委派与协作者处理

先完整读取 `assets/workbuddy-market/upstream/dist/codex/sub.md` 与 `sub-steer.md`，按 `taste-delegate` 流程把完整内容放入子代理任务输入。保留选定代理的实际角色、模型、工具、读写范围、leaf 和禁止继续委派限制。不要只给 child 一个文件路径，也不因加载本 Skill 自动创建代理。

子代理或协作者返回时读取 `agent-steer.md` 并由主代理显式消费。`UserPromptSubmit` 自动 Hook 只覆盖主代理收到用户输入的路径；当前不能据此保证任意协作模式、多 Bot 入口或后台子代理自动收到 Steer。不要把启动回执当完成，也不要把普通工具结果当作子任务完成。

## WorkBuddy 插件安装与验收

插件根是包含 `.codebuddy-plugin/plugin.json` 的 `assets/workbuddy-market/` 目录。使用 WorkBuddy Code CLI 时，可将该目录作为本地市场源安装；安装后在新会话检查插件是否启用。

验收需分别确认：

1. 插件包与清单可校验。
2. `UserPromptSubmit` Hook 已注册，并输出完整 `user-steer.md`。
3. 同一真实模型请求实际收到该提醒，不能以本地脚本输出或回答风格替代。
4. 子代理委派时，`sub.md` 与 `sub-steer.md` 由主代理显式传入。
5. 协作者结果处理时，`agent-steer.md` 由主代理显式读取和消费。

插件已验证的边界：主代理用户输入提醒可自动注入；子代理、协作者和后台完成提醒不应宣称由原生 Hook 自动覆盖。若未来宿主公开并验证对应事件的 consumer 语义，再单独扩展 Hook；不要根据事件名猜测投递对象。

## 维护与来源

完整插件源码、原文、许可与 NOTICE 均保留在 `assets/workbuddy-market/`。上游 GPT with Taste 版本和固定 commit 以 `upstream/source.json` 为准；更新时不要用精简版替换原文。WorkBuddy 适配插件版本以 `.codebuddy-plugin/plugin.json` 为准。
