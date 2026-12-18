# Prompt Optimizer for Antigravity

![version](https://img.shields.io/badge/version-0.1.0-blue)
![license](https://img.shields.io/badge/license-MIT-green)
![Antigravity](https://img.shields.io/badge/Google%20Antigravity-extension-orange)

**当前版本：v0.1.0**（2026-12-18，更新记录见 [CHANGELOG.md](CHANGELOG.md)）

给 Google Antigravity IDE 用的小插件：选好文件、写完一句话粗糙需求，停顿一下就自动优化成结构化的任务 prompt，再复制粘贴到 Antigravity 的 Agent 输入框。

> 说明：Antigravity 没有开放「改写原生 Agent 输入框」的插件接口，所以这个插件做的是它自己的侧边栏面板，优化完一键复制。VS Code / Cursor 里也能装。dsh（DeepSeek Harness）用户看姊妹项目 [dsh-prompt-optimizer](https://github.com/buff-up/dsh-prompt-optimizer)，那边能发送即自动改写。

## 功能

- **停顿自动优化**：写完需求停顿约 1.8 秒，自动优化成「任务 / 上下文文件 / 要求 / 输出格式 / 验收标准」结构（可关自动、手动触发）
- **文件上下文**：加当前文件、多选文件，或文件树右键加文件/文件夹（自动展开，跳过 node_modules/.git，最多 20 个）；本地分析路径、语言、行数、关键函数/类、TODO/FIXME
- **DeepSeek Flash 引擎**：默认蚂蚁数科 DTMaaS + `deepseek-v4.1-flash-1214`，Key 存编辑器安全存储；没填 Key 或调用失败自动回退本地规则模板
- **不编造**：优化指令要求缺失信息标「待确认」，不虚构文件、参数和业务规则
- **任务选项**：编程 / 修 Bug / 重构 / 解释代码 / 写文档 / 通用，简洁/标准/详细，中文/English
- **一键使用**：复制优化结果、打开为文档、插入当前编辑器；编辑器选中文字也可右键优化
- **快捷键**：`Ctrl+Alt+O` 打开面板

## 安装

先到 [Releases](https://github.com/buff-up/prompt-optimizer-for-antigravity/releases) 下载 `prompt-optimizer-for-antigravity-0.1.0.vsix`，然后：

1. 打开 Antigravity IDE → 左侧扩展图标（或 `Ctrl+Shift+X`）
2. 扩展面板右上角 `...` → **Install from VSIX...**
3. 选择下载的 `.vsix` 文件
4. 如提示，点 Reload / 重启窗口
5. 左侧活动栏会出现一个星星图标，就是这个插件（快捷键 `Ctrl+Alt+O`）

## 第一次使用：填 DeepSeek Key

1. 点面板里的「设置 API Key」
2. 填蚂蚁数科 DTMaaS 的 API Key（就是你接入 DeepSeek 用的那个平台）
   - 不要用曾经发在聊天里的旧 Key，建议在平台控制台新建一个再填
   - Key 只存在你电脑的系统安全存储里，不写进任何文件、不上传
3. 默认模型锁定 `deepseek-v4.1-flash-1214`（DeepSeek 新的 Flash），接口 `https://maas-api.antdigital.com/v1`

没填 Key 也能用：会自动回退到本地规则模板优化，离线免费，质量差一些。

## 用法

1. **加文件**：点「+ 当前文件」/「+ 选择文件」，或在文件树上右键 →「Prompt Optimizer: 选择文件加入上下文」（选文件夹会展开，跳过 node_modules/.git，最多 20 个）
2. **写需求**：一句话就行，比如「把这个登录页的报错修好，顺便加上记住我」
3. **自动优化**：停顿约 1.8 秒自动调用 DeepSeek 优化（可关掉自动，改手动点「优化」）
4. **复制使用**：点「复制」，粘贴到 Antigravity Agent 输入框发送；结果框里可以直接改

选项：任务类型（编程/修 Bug/重构/解释/文档/通用）、详细程度、引擎（DeepSeek/本地规则）、输出语言（中文/English）。

## 设置（Antigravity 设置里搜 Prompt Optimizer）

| 设置 | 默认 | 说明 |
|---|---|---|
| engine | deepseek | deepseek 或 local（本地规则） |
| baseUrl | https://maas-api.antdigital.com/v1 | OpenAI 兼容接口地址 |
| model | deepseek-v4.1-flash-1214 | 模型名 |
| autoOptimize | true | 停顿后自动优化（DeepSeek 每次调用都花余额） |
| autoOptimizeDelayMs | 1800 | 停顿多久触发 |
| maxFileChars | 12000 | 每文件最多分析/发送的字符数 |
| sendFileContent | true | 关掉则只发路径和结构摘要，更省更私密 |
| outputLanguage | zh | zh 或 en |

## 隐私与费用

- 用 DeepSeek 时，prompt + 文件内容节选（每文件最多 12000 字）会发到 DTMaaS 接口。敏感项目请关掉 `sendFileContent`，或切本地规则引擎。
- 自动优化每次停顿触发一次调用。介意余额就关掉自动，手动点「优化」。

## 开发

```bash
npm test        # 跑本地逻辑测试
npm run package # 打包 .vsix（需要联网拉 @vscode/vsce）
```
