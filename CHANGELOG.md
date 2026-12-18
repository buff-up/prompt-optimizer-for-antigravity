# 更新记录

## v0.1.0 — 2026-12-18

首个版本。

- Antigravity 侧边栏面板（`Ctrl+Alt+O`）：选文件 + 写一句话需求，停顿约 1.8 秒自动优化成结构化任务 prompt，一键复制到 Agent 输入框
- 加文件方式：当前文件、多选、文件树右键文件/文件夹（展开、跳过 node_modules/.git、最多 20 个）；编辑器选中文字右键优化
- 引擎：DeepSeek Flash（蚂蚁数科 DTMaaS，`deepseek-v4.1-flash-1214`，Key 存编辑器安全存储）/ 本地规则模板，没填 Key 或调用失败自动回退
- 任务类型（编程/修 Bug/重构/解释/文档/通用）、详细程度、输出语言（中文/English）可选
- 本地模板分析文件路径、语言、行数、关键函数/类、TODO/FIXME；优化指令要求缺失信息标「待确认」、不编造
- 已用真实 DeepSeek 调用验证优化质量，本地测试通过
- 注：Antigravity 未开放改写原生 Agent 输入框的插件接口，需复制粘贴；VS Code / Cursor 也可安装
