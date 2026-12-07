# 399 的 Skills

个人 Skills 集合，用于在多个设备和 Agent 之间统一管理、安装和更新自定义 Skill。

仓库按使用场景分为两个区域：

- `skills/`：日常与通用 Skill，例如个人知识整理、生活内容处理和通用工具能力。
- `work-skills/`：工作 Skill，面向办公文档、会议、周报、项目进展和企业协作场景，和日常 Skill 分开维护。

## 日常与通用 Skill

| Skill | 用途 |
|---|---|
| [`mail-organizer`](skills/mail-organizer/)（邮箱整理） | 按用途分类邮件，用星标管理重要待办；重点关注账户删除、闲置账户和域名续费，疑似垃圾逐项确认后处理 |
| [`distill-content`](skills/distill-content/) | 深度获取、理解和蒸馏长内容，生成可验证、可追溯且包含适用边界的高价值成果 |
| [`article-to-obsidian`](skills/article-to-obsidian/)（文章收藏整理） | 读取正文、静态配图和网页可见评论，筛选必要图片，分开作者观点与疑点，生成 Obsidian 收藏笔记；采集目录须由用户指定 |
| [`neo-xhs-complete-read`](skills/neo-xhs-complete-read/) | 使用 BrowserOS neo 读取小红书正文、逐张视觉读静态配图并展开评论回复，检查约定范围 |
| [`normalize-recipe`](skills/normalize-recipe/) | 将视频总结、图文教程、转录稿或零散烹饪笔记整理为规范的 Obsidian 食谱 |
| [`scrapling`](skills/scrapling/) | 基于 Scrapling 框架的网页抓取能力——支持静态页面、隐身模式（绕过 Cloudflare）、动态 JS 渲染、多页爬虫 |
| [`gpt-with-taste-zcode`](skills/gpt-with-taste-zcode/) | 完整 Taste Main/Sub 指导、首次配置和显式委派；附完整 ZCode 插件资源，自动提醒需额外安装原生插件 |
| [`gpt-with-taste-workbuddy`](skills/gpt-with-taste-workbuddy/) | WorkBuddy 版 Taste：主代理用户输入自动提醒，子代理与协作者显式传递完整 Steer；附可安装插件资源 |

`article-to-obsidian` 和 `neo-xhs-complete-read` 需要已连接的 BrowserOS neo 及其 `browseros-neo` Skill。建议一起安装这两个 Skill：前者负责整理与入库，后者提供小红书完整读取流程。图片辅助脚本使用 Pillow 完整解码校验，并使用 macOS 的 `sips` 生成预览；其他系统需使用可用的本地图像处理工具。采集目录由用户提供，最终只同步笔记和必要配图。当前范围为正文、静态配图及网页可见评论；Live Photo 等仅阅读静态画面，动态流和声音暂不分析。单篇采集通过不代表未触发的失败重试等路径已在线验证。

## 工作 Skill

| Skill | 用途 |
|---|---|
| [`daily-work-assistant`](work-skills/daily-work-assistant/) | 日常办公辅助：以飞书文档为主要事实源，完成文档整理、会议纪要与待办、周报和项目进展汇总、资料检索与来源追溯 |

`daily-work-assistant` 只保存通用工作流、输出规则和文档模板，不保存个人办公文档链接、公司内部资料或账号凭据。具体办公入口和动态事实继续在各自工作目录或飞书中维护，避免把私有资料提交到 Skill 仓库。

## 仓库结构

```text
399-skills/
├── .claude-plugin/marketplace.json # 可选的 ZCode 原生插件市场
├── skills/                       # 日常与通用 Skill
│   └── <skill-name>/
└── work-skills/                  # 工作 Skill
    └── <skill-name>/
        ├── SKILL.md
        ├── agents/               # 可选，Agent 配置
        ├── assets/               # 可选，输出模板和静态资源
        ├── scripts/              # 可选，可执行脚本
        └── references/           # 可选，详细规则与参考文档
```

每个 `<分类>/<skill-name>/` 都是可以独立安装的完整 Skill。仓库根目录的本文件负责提供总目录和使用说明；各 Skill 不额外维护 README，其用途、触发场景和运行规则记录在 `SKILL.md` 及其配套资源中。

## 安装

通过支持 GitHub 路径安装的 Skill 安装器，指定仓库和 Skill 路径。

日常 Skill 示例：

```text
仓库：399/399-skills
路径：skills/normalize-recipe
```

工作 Skill 示例：

```text
仓库：399/399-skills
路径：work-skills/daily-work-assistant
```

安装多个 Skill 时，可以一次提供多个独立路径。安装后，工作 Skill 可根据用户当前工作目录中的入口文档定位飞书等动态资料，但不应要求仓库内包含这些私人入口。

### GPT with Taste 的两种入口

ZCode 版普通 Skill 安装器使用：

```text
仓库：399/399-skills
路径：skills/gpt-with-taste-zcode
```

WorkBuddy 版普通 Skill 安装器使用：

```text
仓库：399/399-skills
路径：skills/gpt-with-taste-workbuddy
```

选择 `gpt-with-taste-zcode` 后，可以在当前任务中加载完整 Main、按明确授权配置持久 Main，或显式传入完整 Sub 委派；加载 Skill 本身不自动写全局规则、创建子 Agent 或安装 Hooks。首次使用、权限边界和检查步骤直接记录在该条目的 `SKILL.md`，没有另外维护 Skill README。

需要 ZCode 每次用户输入自动提醒时，再在 **插件市场 → 添加 → 添加插件市场** 输入 `399/399-skills` 或仓库根地址，核对市场名 `taste-zcode`，在 **个人 / Personal** 安装 `gpt-with-taste-zcode@taste-zcode`。新建任务选择 `taste-setup`，先只读检查，再按授权备份合并完整 Main，最后用新的任务验收实际 Hook 与模型请求。自动 Hooks 要求 ZCode 实际进程可找到 Node.js 22+，无需 npm 安装，但不是零运行时依赖。

完整 0.2.1 ZCode 发行源码、72 项配套测试、文档与许可保留在 `skills/gpt-with-taste-zcode/assets/zcode-market/`；WorkBuddy 版 1.0.0 发行包保留在 `skills/gpt-with-taste-workbuddy/assets/workbuddy-market/`。WorkBuddy 已验证主代理 `UserPromptSubmit` 自动提醒；子代理、协作者和后台完成提醒走显式技能路径，不能把 Skill 入口等同于任意多 Bot 入口都自动覆盖。

早期 dev 市场用户先禁用 `gpt-with-taste-zcode@dev-taste-zcode` 再安装此市场版，避免双重提醒；相同 Main 不重复追加。插件卸载与 Main 移除是独立操作。若条目仍在 PR 中，应指定安装器支持的实际分支 ref，或下载该分支并添加本地仓库根；默认 main 入口在合并后生效，不使用 `/tree/...` 网页作为市场源。

## 工作 Skill 维护方式

1. 工作相关 Skill 统一放在 `work-skills/`，不与 `skills/` 下的日常和通用 Skill 混放。
2. 工作 Skill 只沉淀可复用的方法、规则和模板，不提交真实会议内容、工单数据、客户信息、企业文档链接或凭据。
3. 具体项目的文档入口、人员分工和内部约定保留在项目本地目录或企业协作平台中。
4. 修改工作 Skill 后，先做静态安全检查和结构验证，再提交到仓库并同步到本地安装目录。
5. `daily-work-assistant` 的后续实际使用反馈，优先修改 `work-skills/daily-work-assistant/`，再同步已安装版本。

## 通用管理约定

1. 把本仓库作为 Skill 的版本来源；本地安装副本用于运行，不作为长期维护源。
2. 一个 Skill 使用一个独立目录，目录名与 `SKILL.md` 中的 `name` 一致。
3. 新增、删除或移动 Skill 后同步更新本 README 的对应目录表。
4. 不在 Skill 目录中添加与运行无关的 README、更新日志或安装指南。
5. 使用 Git 提交记录变更；需要固定版本时使用 Git 标签。
6. 更新仓库后，将相应 Skill 重新同步或安装到各设备。
