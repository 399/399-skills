---
name: taste-setup
description: 检查或配置 GPT with Taste 的 WorkBuddy Code Main 常驻规则；当用户要求安装、启用、升级、诊断或移除 Main 行为时使用。
---

# Main 常驻配置

读取 `${CODEBUDDY_PLUGIN_ROOT}/upstream/dist/codex/main.md` 全文和已有用户/项目规则，先诊断是否已经配置完整 Main。插件 Hook 只提供用户输入提醒，不会安装 Main 常驻行为。

若现有规则已包含同一版本的完整 Main，保留原配置，不追加第二份；若有差异，向用户报告差异和选择，获得授权后再更改持久规则。按 WorkBuddy Code 对应的规则入口写入（例如用户级 `~/.codebuddy/rules/` 或项目级 `.codebuddy/rules/`），不覆盖已有身份、工具、项目约束。修改前保留可恢复的原始副本，记录新增区块的起止位置；回退时只删除本次添加的区块或恢复经过确认的备份。不要把完整 Main 放进本 Skill 的 frontmatter 或 Hook 每次注入。

规则是否被桌面版识别，应在新会话检查实际加载的指令，不能仅凭文件存在判断。更新上游资源时检查版本、许可、原文和现有规则的差异。
