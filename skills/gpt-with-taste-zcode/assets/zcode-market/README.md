# GPT with Taste for ZCode

把完整的 [GPT with Taste](https://github.com/NB-Corp/gpt-with-taste) 行为指令接入 ZCode，并提供首次配置、主 Agent 事件提醒和显式子 Agent 委派。

**版本：0.2.0。** 插件名 `gpt-with-taste-zcode`，GitHub 市场名 `taste-zcode`，完整插件 ID 为 **`gpt-with-taste-zcode@taste-zcode`**。

## 安装前需要知道

- 需要支持插件市场、技能和进程型 Hooks 的 ZCode。兼容性取证基线为 ZCode CLI 0.18.0，并非对所有历史版本的支持声明。
- **Node.js 22+ 必须能被 ZCode 实际 Hook 环境通过 `node` 找到。** 零 npm 依赖，不需要 `npm install`、编译器或构建步骤，但不是“无需运行时”。
- 从终端运行 `node --version` 成功，不代表从桌面启动的 ZCode 也能找到它。doctor 检查自己的执行环境；最终以新任务的 Hook 日志和模型请求为准。
- 使用 Node 内置 API 和参数向量，代码不绑定用户目录、Mac 应用位置或某一台机器。Windows、macOS、Linux 配有 CI 测试矩阵，**工作流文件存在不等于三平台已全部跑过或 GUI 已实机验收**。
- 首次添加市场和安装/更新会联网；插件 Hook、Main 配置及委派提示的读取本身离线，不下载或执行上游脚本。

## 第一次安装：按这五步操作

### 1. 添加 GitHub 市场

在 GitHub 本仓库页面复制**仓库根地址**。在 ZCode 打开：

**插件市场 → 添加 → 添加插件市场**，粘贴仓库根地址，也可填写 GitHub 的“账号名/仓库名”简写。

核对市场名为 **`taste-zcode`**。不要使用 `/tree/分支/目录` 页面地址，不要仅添加 raw JSON 链接；市场需要同时取得清单和插件文件。

如果你下载了源代码 ZIP，也可以先解压，在上述界面选择**本仓库根目录**。根目录包含 `.claude-plugin/marketplace.json`；不要选择单独的插件子目录。

> 此源码可以在任意 GitHub 账号下建立仓库，不预设维护者账号或虚构发布地址。尚未上传的本地代码不会自动拥有 GitHub 下载链接。

### 2. 安装插件

在 **个人 / Personal → taste-zcode** 找到 **GPT with Taste for ZCode**，确认插件名和版本后点击安装。随后可在 **设置 → 插件** 检查启用状态。

安装的是插件副本。**这个动作不会修改你的全局 `AGENTS.md`，也不会自动安装完整 Main。**

### 3. 新建任务，完成 Main 首次配置

在输入框的技能选择器中选择此插件的 **`taste-setup`**，先发：

> 请使用 taste-setup 做首次配置检查。确认 Node 环境、完整 Main 状态和将要修改的文件，先只读，不修改配置、不安装其他软件，也不要手动调用 hook.mjs 制造记录。

它应检查当前设备的用户级规则，说明路径和状态。常见结果：

| Main 状态 | 含义与下一步 |
| --- | --- |
| `absent` | 尚未安装；确认备份和合并方案后，再授权写入 |
| `managed` | 受管区块与本包完整 Main 一致，无需重复添加 |
| `legacy` | 已有完整但未标记的相同 Main，保留原样，不重复追加 |
| `conflict` | 存在编辑、重复、残缺标记或版本差异，先审阅，不自动覆盖 |

确认需要首次安装后，再发：

> 我授权 taste-setup 先备份当前用户级 AGENTS.md，再合并本插件自带的完整 Main 原文。保留已有规则，不精简或改写原文；遇到冲突停止，不覆盖冲突内容。

工具默认使用当前用户主目录下的 `.zcode/AGENTS.md`，不包含任何其他设备的账号规则。首次写入和移除都需要显式 apply；每次实际修改前生成独立备份。已有 Main 不会因为重复执行而再次添加。

**完成后再新建一个任务**，让新会话读取更新后的规则。

### 4. 做一次真实生效检查

可以把下面的提示发给新任务：

> 请只读运行已安装插件的 doctor，报告插件版本、Main 状态、市场和安装登记，以及本次会话的自动 Hook 证据。不要手动执行 hook.mjs 或模拟事件，不修改配置。区分“脚本输出”“客户端采用”和“提醒进入模型请求”；缺少哪层证据就说明，不能用回答风格代替。

判断标准：

- doctor 对包结构、运行时、Main 和市场检查通过。
- 本次用户输入对应 `UserPromptSubmit`、`role=main`、`reminder=user-steer.md`、`emitted=true`。
- 客户端日志与同一会话、同一输入对应；模型请求实际包含完整提醒，才证明进入模型上下文。

`installation=registry_verified` 只验证安装登记。doctor 的 `activation=not_verified` 是刻意保留的边界，不是自动提醒一定失败；它不会靠读取旧记录或运行自测冒充本次客户端验收。

### 5. 日常使用

Main 规则和主 Agent 的用户输入提醒不需要每次手动调用技能。需要有独立价值的多 Agent 工作时，选择 **`taste-delegate`**，例如：

> 使用 taste-delegate，将这个项目中两个互不依赖的调查交给只读子任务，保留每个角色的工具、权限和禁止继续委派限制。等待真实结果后由主任务整合，不把启动回执当完成。

技能由主 Agent 把完整 Sub 和必要提醒实际插入 child prompt，不只发送文件路径，也不会因加载就自动创建代理。

## 哪些能力已经验证，哪些没有

| 能力 | 范围 |
| --- | --- |
| 完整 Main 与主 Agent 用户提醒 | 已有 ZCode 实机验证；新设备仍需自行验证 Hook 的运行时与上下文 |
| 显式完整 Sub、初始提醒、后续提醒传递 | 已核对真实 child 模型请求，原文完整，每个对应输入只有一份提醒 |
| 后台启动与结果区分 | `launched` 不触发完成提醒，等待真实完成通知后才消费结果 |
| child 自动 Hooks | 当前实测 Explore child 没有执行插件 Hooks，不能宣称自动登记、自动 Sub 提醒或自动去重已实机通过 |
| 同步 Agent 结果提醒 | 路由与模拟协议测试覆盖；此前实机工具只提供后台方式，该分支不冒充已实机验收 |
| 后台完成自动提醒 | 没有原生结束 Hook，不支持 |
| 权限或上下文隔离 | 不是本插件能力；追加 Sub 不会赋予或收回宿主权限 |

未知角色不根据正文或目标工具猜测；普通 Read/Bash/MCP 结果不会被当作子任务完成。插件不注册 Stop 自动续跑，不修改工具参数、权限决策或安装状态。

## 从本地 dev 市场迁移

早期本地版本的完整 ID 是 `gpt-with-taste-zcode@dev-taste-zcode`。GitHub 版本属于另一个市场 ID，**不是给旧市场换一个 URL**。

1. 在插件管理中禁用旧 dev 插件。
2. 添加本仓库市场，安装并启用 `gpt-with-taste-zcode@taste-zcode`。
3. 使用 `taste-setup` 检查 Main；相同完整原文会识别为已存在，不重复追加。
4. 新建任务验证后，再按需卸载旧 dev 插件。

不要同时启用两个 ID，以免重复提醒。不自动迁移旧的会话登记、去重状态或启停选项，也不修改宿主安装登记。

## 更新、卸载与数据

- 更新：插件市场齿轮 → **市场源** → 刷新 `taste-zcode`，然后在 **个人** 插件详情点击更新；源码变化或市场刷新本身都不是已安装副本的热更新。
- 上游 Main 变化需要另行检查和授权。当前工具对不同或被编辑的正文报告冲突，不盲目替换。
- 禁用/卸载插件不会自动删除全局 Main。明确希望移除时，使用 `taste-setup` 审阅可确认的受管区块，再授权 remove；未标记 Main 不自动删除。
- 运行数据使用宿主提供的 `ZCODE_PLUGIN_DATA` / `CLAUDE_PLUGIN_DATA`，或按当前用户主目录计算备用目录。doctor 在已核验安装中也会定位宿主管理的数据目录。
- 数据仅用于角色登记、去重和诊断，含会话/turn/tool 标识、事件、时间和角色等，不记录 prompt、工具结果正文或凭据。状态不自动清理；清理前停止相关任务、确认目录并取得授权。
- 去重 pending 租期为 30 秒。协议输出后提交记录，输出失败可释放，过期后同事件重新投递可恢复；不会主动补发，也不保证端到端 exactly-once。

## 故障排查

**`node` 找不到或版本过低**：自动 Hooks 的前置条件不满足。请由环境维护者确认 ZCode 实际进程可用的 Node 运行时；本插件不自动安装运行时、不修改 PATH、不遍历私有缓存来猜宿主二进制。不要反复重装插件把运行时问题当包损坏。

**Main 缺失**：安装插件不等于安装 Main，按上面的 `taste-setup` 流程处理。

**Main 冲突**：保留原文件与备份，审阅后决定；不要删除其他规则以使自检通过。安装/移除时避免让其他编辑器或工具同时写同一文件：本工具使用协作锁与发布前的身份/字节复查，但不声称对任意外部写者提供无窗口的条件式原子替换。Windows 沿用目录的访问控制，不把 POSIX mode 位解释成 Windows ACL。

**看见旧事件记录**：旧记录不能证明新任务激活。检查会话和输入对应关系。

**安装后找不到技能**：确认插件启用，在新任务中查看技能选择器；旧任务可能保留旧能力清单。

## 开发与离线检查

从源码仓库根目录运行，零 npm 安装：

```sh
cd plugins/gpt-with-taste-zcode
node --test
node scripts/doctor.mjs --package-only
cd ../..
node scripts/release.mjs check
```

Main CLI 默认只读，下面的相对路径命令用于源码目录，不是假定安装缓存路径：

```sh
node plugins/gpt-with-taste-zcode/scripts/main-rules.mjs status
node plugins/gpt-with-taste-zcode/scripts/main-rules.mjs install
# 明确确认后才实际写入：
node plugins/gpt-with-taste-zcode/scripts/main-rules.mjs install --apply
```

`--file` 可指定临时目标用于测试。doctor 的 `--package-only` 不读取用户全局规则、安装登记或事件状态；完整自检默认包含这些只读检查。源码和安装目录的市场识别使用同一逻辑。

GitHub Actions 为 Windows/macOS/Linux、Node 22/24 配置矩阵，真正的结果以仓库 Actions 为准。发布检查按明确的文件白名单导出，并检查私有路径、状态、秘密模式、上游资产清单与市场版本；不是直接压缩整个工作目录。

## 原文、来源与许可

- 上游：GPT with Taste **2.1.0**，固定 commit `f4b569274a16cbf0268e802620dd863f44efcefd`。
- Main、Sub、Independent 和三份 Steer 保留完整原文，不翻译、不精简；ZCode 适配与提示正文分开。
- 适配代码采用根目录 MIT License；上游的版权与许可保留在插件 `upstream/LICENSE`、`upstream/NOTICE`、`upstream/source.json`。
- 原文固定版本用于可复现性，不是某个用户的私有配置。代码不包含维护者账号、全局私人规则、凭据或会话数据。
