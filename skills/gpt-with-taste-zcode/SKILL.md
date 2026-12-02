---
name: gpt-with-taste-zcode
description: >-
  Use when the user wants GPT with Taste behavior, clearer judgment and delivery,
  complete Main/Sub prompts, explicit Taste delegation, or first-time setup,
  migration and verification of the ZCode Taste integration. Load the original
  prompts rather than rewriting them. The skill can guide the current task;
  automatic event reminders additionally require the bundled ZCode plugin.
---

# GPT with Taste · 通用入口与 ZCode 增强

使用完整上游原文改善判断、执行、表达与交接；需要持久配置或自动提醒时，再进入明确授权的 ZCode 配置流程。技能被加载不等于允许写全局规则、安装软件或扩大代理权限。

## 先定位资源并选择模式

所有路径相对本 Skill 所在目录。完整发行包在 `assets/zcode-market/`，插件根为：

```text
assets/zcode-market/plugins/gpt-with-taste-zcode/
```

下文称该路径为“插件根”。主 Agent 应把它解析成当前安装位置的实际路径，不假定某台设备的用户目录或缓存版本。`assets/zcode-market/README.md` 是完整发行包说明，其中源码命令以**该资源目录**为工作目录，不是本集合仓库的根目录。

先确认用户要的是当前任务指导、全局 Main 配置、子任务委派、自动 Hooks，还是只读检查。按所需模式读取原文，不一开始把全部长提示、工具和检查都堆入上下文。

- 仅当前任务使用 Taste：走“当前任务指导”，不写任何全局文件。
- 首次配置、迁移或全局 Main：走“持久 Main 配置”。
- 存在值得独立推进的子任务：走“显式委派”。
- 要求每次用户输入自动提醒：先说明这是原生插件能力，走“ZCode 自动提醒安装”。
- 只询问或评审：只给结论和依据，不因未来可能安装就开始写入。

## 当前任务指导：完整 Main，不做全局写入

1. 读取插件根 `upstream/source.json`，确认 bundled 版本和固定 commit。
2. 完整读取 `upstream/dist/codex/main.md`，在当前任务和现有权限范围内使用它；不能拿本 Skill 的摘要替代正文，不翻译改写后冒充原文。
3. 用户要求哪一阶段就完成哪一阶段；保留具体角色、语言、工具和安全边界。不得因一般性的主动执行建议扩大授权。

此模式不依赖 ZCode Hooks，也不会令宿主自动向未来输入添加提醒。其他 Agent 客户端可以使用完整指导，但不能把 ZCode 的插件配置当作它们的原生配置。

## 持久 Main 配置：先检查，再明确授权

限明确要配置 ZCode 用户规则的场景。先完整读取插件根 `skills/taste-setup/SKILL.md`，按其中的状态与授权流程执行；不要假定该内部技能已单独注册成当前工具可调用的名称。

先验证 `node --version` 和运行范围。CLI 默认只读：

```sh
node "实际插件根/scripts/main-rules.mjs" status
node "实际插件根/scripts/main-rules.mjs" install
```

这里的“实际插件根”必须替换为已定位路径，不能把示例文字直接交给 shell。路径作为独立参数传递并正确引用，不能把用户资料拼成命令。

- `absent`：解释将修改当前用户主目录下的 `.zcode/AGENTS.md`；已有文件会先备份。用户明确授权备份并合并后才使用 `install --apply`。
- `managed` 或 `legacy`：相同完整 Main 已存在，不重复追加；legacy 不自动包装或删除。
- `conflict`：保留原内容，说明实际冲突，不通过删除其他规则让检查通过。

用户仅要求检查、加载 Skill 或安装插件都不等于授权全局写入。没有 Node 时准确报告障碍；经明确授权也可使用现有文件工具按完整原文字节备份合并，不擅自安装运行时或修改 PATH。完成持久配置后用新会话验证。

## 显式委派：传入完整 Sub 与必要提醒

完整读取插件根 `skills/taste-delegate/SKILL.md`，按其流程传递完整 `upstream/dist/codex/sub.md` 和 `sub-steer.md`。不要只给 child 一个文件路径，不假定 child 能访问本 Skill 的安装目录。

保留选定代理的实际角色、模型、工具、读写范围、leaf 和禁止继续委派限制。初始 prompt 第一行是 `<!-- taste-zcode:sub-steer-included:v1 -->`，随后完整 Sub、完整初始提醒、具体任务；后续必要提醒只附完整 sub-steer 和增量任务，不重复整份 Sub。

先判断独立工作是否值得协调成本；不因加载本 Skill 自动创建代理。父任务等待真实结果并整合，`launched` 或启动回执不能当完成。Independent 仅适用于无 parent 且明确选择的独立调用，不作普通 child 默认值。

当前 Explore child 的实机测试没有执行插件 Hooks，可靠路径是显式传递原文。不要把没有重复提示解释成 Hook 的去重分支已执行，也不要声称此流程提供权限或上下文隔离。

## ZCode 自动提醒安装：原生插件是额外的一层

本集合提供根市场入口，用户在 ZCode 中操作：

1. **插件市场 → 添加 → 添加插件市场**，填写 `399/399-skills` 或 `https://github.com/399/399-skills`。
2. 核对市场 **`taste-zcode`**，在 **个人 / Personal** 中安装 **`gpt-with-taste-zcode`**，完整 ID 为 `gpt-with-taste-zcode@taste-zcode`。
3. 新建任务，按 `taste-setup` 完成 Main 检查与授权配置，然后再新建任务做真实 Hook 验收。

这与通过 Skill 安装器指定 `skills/gpt-with-taste-zcode` 是两种入口；安装 Skill 不会自动注册插件 Hooks，安装插件也不会自动写 Main。插件安装、启用、市场刷新和更新由用户在 UI 操作，不直接修改安装缓存或宿主登记。

**Node.js 22+ 必须在 ZCode 实际 Hook 环境的 PATH 中可见。** 零 npm 依赖不等于零运行时依赖；终端探测成功也不证明桌面 Hook 能找到 Node。不硬编码应用位置，不使用未经确认的宿主私有 fallback 目录。

已安装旧 `gpt-with-taste-zcode@dev-taste-zcode` 时，先禁用旧插件，再安装 GitHub 市场版；相同完整 Main 不重复添加。不要同时启用两个 ID，不自动迁移状态。

在 PR 尚未合并时，默认 main 分支不一定包含新入口；测试应使用安装器支持的实际 ref，或下载该分支后选择其仓库根目录。不要把 GitHub `/tree/分支/目录` 网页当作市场源。

## 只读自检与证据

定位正确插件根后，按任务需要执行：

```sh
node "实际插件根/scripts/doctor.mjs" --package-only
node "实际插件根/scripts/doctor.mjs"
```

`--package-only` 只检查包，不读取用户全局规则、安装登记或会话状态。完整模式是只读检查；不要手动执行 `hook.mjs` 伪造真实触发。

分别报告：包与技能发现、Main 状态、安装登记、同次会话的自动 Hook、模型请求是否包含完整提醒。`installation=registry_verified` 不是激活证明；本地 `emitted=true` 也不是模型接收证明。没有同次请求证据就说明缺口，不以回答风格或自我确认替代。

## 支持边界与维护

- Main 用户提醒和显式完整 Sub 传递已有 ZCode 实机证据；新设备仍需验证自己的运行时和上下文。
- child 自动登记/提醒依赖宿主事件，当前 Explore child 未触发；同步 `completed` 分支有协议测试，不冒充所有客户端已实机覆盖。
- 后台完成自动提醒无原生结束事件支持。普通 Read/Bash/MCP 返回不当作子任务完成。
- Windows/macOS/Linux 配有 CI，未实际跑过的平台和 GUI 不标为已验收。
- 卸载插件不自动移除全局 Main；移除仅在明确授权下处理可确认的受管区块，保留其他规则和后来新增内容。
- 不记录或提交账号规则、凭据、用户 prompt、工具结果正文和会话状态。状态清理是独立授权操作。

完整配套包的测试、源码、许可和原文均在 `assets/zcode-market/`，适配代码许可见其 `LICENSE`，上游版权见插件根 `upstream/LICENSE` 与 `upstream/NOTICE`。以本集合内此条目为维护来源，原文固定版本不代表个人配置；更新不得用精简版替换原文。
