# GPT with Taste for ZCode · 0.2.0

本插件保留完整上游提示词，提供 Main 首次配置、主 Agent 事件提醒与显式 Sub 委派。GitHub 市场名为 `taste-zcode`，插件完整 ID 为 `gpt-with-taste-zcode@taste-zcode`。

## 首次安装与使用

1. 在 ZCode **插件市场 → 添加 → 添加插件市场** 中添加本仓库的 GitHub 根地址或账号/仓库简写；不要使用 `/tree/...` 页面地址或仅有 raw JSON 的链接。离线源码包可选择含 `.claude-plugin/marketplace.json` 的仓库根目录。
2. 在 **个人 / Personal → taste-zcode** 安装本插件，确认版本和启用状态。安装插件不会自动改写用户规则。
3. 新建任务，在技能选择器中选择 **taste-setup**，先要求只读检查 Node 环境、Main 状态和拟修改的文件。
4. 若缺少 Main，明确授权后再让 taste-setup 备份并合并完整原文；`managed` / `legacy` 不重复添加，`conflict` 必须先审阅。默认规则位置按当前用户主目录计算为 `.zcode/AGENTS.md`。
5. 再新建任务，运行已安装插件的 doctor，并检查本次用户输入真实触发的 Hook 与模型请求。不能以回复风格、旧状态或手动模拟 Hook 代替证据。

首次配置示例：

> 请使用 taste-setup 先只读检查首次安装条件，报告 Main 状态、Node 环境和将要修改的文件，不改配置、不安装软件、不手动制造 Hook 事件。

确认计划后可明确授权：

> 我授权先备份当前用户级规则，再合并本包完整 Main，保留现有内容；遇到冲突停止，不覆盖。

## 运行时前提

**ZCode 实际 Hook 环境必须能通过 `node` 执行 Node.js 22+。** 不需要 npm 安装或编译，但不是零运行时依赖。代码不绑定个人路径，不假定应用安装位置，也不使用私有 node-fallback 缓存作为发行接口。

终端能运行 Node 不代表桌面启动的 ZCode 一定能运行；缺少运行时时应报告实际障碍，由环境维护者处理，不自动安装软件或修改 PATH。当前代码为跨平台 Node 实现，仓库配置了 Windows/macOS/Linux 的 CI 矩阵；未跑过的 CI 或 GUI 不标为已验证。

## 能力与真实边界

- 完整 Main 位于用户规则，插件不再次注入 Main 正文。
- `SessionStart` 仅登记主会话角色；`UserPromptSubmit` 给已识别角色加入对应 Steer。
- `PostToolUse` 仅匹配 Agent/Task，只有原生 `completed` 才加入对应结果提醒，`launched`、超时、错误及普通工具结果不触发完成提醒。
- 工具事件缺角色时只能查同 session 的可靠登记；未知角色不猜测。`config.json` 的字段映射是当前 ZCode 适配，不是所有版本的通用保证。
- **当前 Explore child 实测未执行插件 Hooks**。完整 Sub、初始与后续提醒的可靠入口是 `taste-delegate` 的显式传递，不能把这一结果当作 child 自动登记或 Hook 去重已通过。
- 后台完成自动提醒没有原生结束事件支持；同步完成分支有协议测试，但不冒充所有客户端已实机验证。
- 不注册 Stop 自动续跑，不自动创建 child，不修改工具输入或权限；Sub 不是权限隔离机制。

## 显式委派

选择 **taste-delegate**。主 Agent 实际读取并传入完整 `upstream/dist/codex/sub.md` 和完整 `sub-steer.md`，保留任务角色、模型、工具、读写范围和 leaf 限制。

初始 prompt 首行为 `<!-- taste-zcode:sub-steer-included:v1 -->`，然后是完整 Sub、完整初始提醒、具体任务。仅在宿主确实调用了已识别 sub 的用户 Hook，且首行 marker 和完整提醒都匹配时，才抑制重复注入；marker 不识别角色、不授予权限。后续必要提醒只传完整 sub-steer 和增量任务，不重复整份 Sub。

Main 等待真实完成结果再整合；启动回执不等于完成。Independent 仅供无 parent 且明确选择的独立任务使用，不默认套给 child。

## 自检与 Main CLI

以下命令从插件根运行，不假定任何设备的安装缓存路径：

```sh
node scripts/doctor.mjs --package-only
node scripts/doctor.mjs
node scripts/main-rules.mjs status
node scripts/main-rules.mjs install
```

默认只读。Main 写入或移除必须明确授权，然后才使用 `install --apply` 或 `remove --apply`。每次实际修改前备份（新文件无旧内容可备份）；移除仅处理仍与本包原文匹配的受管区块，不自动删除 legacy 或手动编辑的内容。操作时避免其他程序同时写同一规则文件；协作锁与发布前检查不等于对非协作外部写者提供零窗口的原子条件替换。Windows 沿用目录访问控制，不声称 POSIX mode 可代替 ACL。

- doctor `--package-only` 不读取用户规则、安装登记或事件状态，适合 CI。
- 完整检查会只读检查当前用户 Main 与安装/市场，并定位实际数据目录。
- `--global-rules`、`--data-dir`、`--plugin-root`、`--plugin-store`、`--marketplace` 支持指定检查对象；`--source-dir` 可与本地原始下载比对上游资产。
- `installation=registry_verified` 仅核对安装登记，`activation=not_verified` 刻意保留。模型是否收到提醒，需要同一次新任务的客户端日志和真实请求。
- 包资产的 `presence_only` 不等于远程原文比对成功。

## 更新、卸载与 dev 迁移

刷新已有 `taste-zcode` 市场，再更新插件，并新建任务。编辑源码或刷新市场都不是安装副本热更新；不要直接编辑缓存。

早期 `gpt-with-taste-zcode@dev-taste-zcode` 与 GitHub 版是两个 ID。迁移时先禁用 dev 插件，再安装 GitHub 版，检查 Main 不重复，验证后再按需卸载旧版。不要同时启用两个 ID，也不自动迁移旧会话状态。

禁用或卸载插件不会删除全局 Main。移除 Main 是独立授权操作；不同版本、编辑或标记冲突时工具停止，不盲目回滚整个文件。

## 隐私和状态

宿主注入的 `ZCODE_PLUGIN_DATA` / `CLAUDE_PLUGIN_DATA` 优先，缺省使用当前用户主目录下的 `.zcode/plugin-data/gpt-with-taste-zcode`。doctor 对已核验安装也能定位宿主数据目录。

状态只含角色、事件、时间和必要会话/turn/tool 标识，不保存 prompt、结果正文或凭据。去重 pending 租期 30 秒，输出后提交；中断后可以重试，但没有端到端 exactly-once 保证，也不主动重放。状态不自动清理，停用后旧记录不代表仍激活；清理须先停止相关任务并取得授权。

## 来源和许可

上游 GPT with Taste 2.1.0，固定 commit `f4b569274a16cbf0268e802620dd863f44efcefd`。`upstream/source.json` 列出资产，Main/Sub/Independent/Steer 全部保留原文；适配与原文分离。上游版权保留于 `upstream/LICENSE` 和 `upstream/NOTICE`。适配代码采用仓库根目录 MIT License。
