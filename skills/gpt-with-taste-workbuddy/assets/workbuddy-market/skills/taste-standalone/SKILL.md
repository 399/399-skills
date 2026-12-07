---
name: taste-standalone
description: 独立代理需要 GPT with Taste 原则且没有主代理统筹时使用；不用于普通 Main 会话或受委派子代理。
---

读取 `${CODEBUDDY_PLUGIN_ROOT}/upstream/dist/codex/independent.md` 全文并在本次独立任务中遵循。若已有 Main 常驻规则或上级子代理任务契约，停止加载，避免角色叠加。此 Skill 不写入持久规则。
