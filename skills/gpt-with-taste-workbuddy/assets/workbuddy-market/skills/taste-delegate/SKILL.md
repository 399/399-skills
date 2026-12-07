---
name: taste-delegate
description: 在 WorkBuddy Code 中按 GPT with Taste 规则显式委派子代理任务；当需要启动 Agent、Task 或协作子代理时使用。
---

# 显式委派

先读取 `${CODEBUDDY_PLUGIN_ROOT}/upstream/dist/codex/sub.md` 与 `${CODEBUDDY_PLUGIN_ROOT}/upstream/dist/codex/sub-steer.md` 的完整内容。只在确实需要委派时执行，不要启动空任务来加载本技能。

将完整 `sub.md` 放在子代理任务输入的开头；保留该子代理既有角色、工具、模型、只读/写入权限和任务范围。将 `sub-steer.md` 完整内容放在子代理收到的任务说明中；后续发给子代理的新指令也包含它。子代理初始任务若已包含提醒，不再另加一次。不要向 Main 加载 `sub.md` 作为 Main 的常驻规则。

子代理返回时按实际完成状态检查结果；如主代理需要处理协作者结果，读取 `${CODEBUDDY_PLUGIN_ROOT}/upstream/dist/codex/agent-steer.md` 并据其处理，不假定任一工具 Hook 已自动将其注入。不得将后台启动回执视为最终完成。
