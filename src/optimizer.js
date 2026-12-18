'use strict';

// 纯逻辑模块：不依赖 vscode，可单独测试。

const MODE_GUIDE = {
coding: {
label: '编程任务',
requirements: [
'先阅读相关文件，理解现有实现和项目约定，再动手修改',
'优先做最小改动，不要顺手重构无关代码',
'保持现有代码风格、命名和目录结构',
],
output: ['简短说明你的理解和修改计划', '列出实际修改的文件和每处改动的原因', '给出验证方式（测试/运行命令）和验证结果'],
},
bugfix: {
label: '修 Bug',
requirements: [
'先复现或定位问题根源，不要只改表面症状',
'说明根因后再修复，修复范围尽量小',
'检查同类代码路径是否也有同样的问题',
],
output: ['问题根因', '修复内容（文件 + 改动说明）', '复现步骤在修复前后的对比，以及回归验证结果'],
},
refactor: {
label: '重构',
requirements: [
'重构前后行为必须保持一致，不要改变对外接口（除非任务明确要求）',
'分小步进行，每一步都可验证',
'不要引入新的依赖，除非确有必要并说明理由',
],
output: ['重构目标和范围', '每一步改动及原因', '行为不变的验证方式和结果'],
},
explain: {
label: '解释代码',
requirements: [
'只解释，不要修改任何文件',
'结合具体文件和函数说明，不要泛泛而谈',
'指出关键数据流、边界情况和容易踩的坑',
],
output: ['一句话结论', '按执行顺序分步讲解', '关键文件/函数清单和各自职责'],
},
docs: {
label: '写文档',
requirements: [
'内容必须与代码现状一致，不要编造不存在的功能或参数',
'面向第一次接触这个项目的人写，先讲怎么用，再讲细节',
'示例要能直接复制运行',
],
output: ['文档大纲', '完整文档内容', '标注哪些结论来自代码、哪些需要我确认'],
},
general: {
label: '通用任务',
requirements: [
'先确认目标和边界，再开始执行',
'遇到信息不足时，只问真正阻塞执行的问题，其余按合理默认推进并说明假设',
],
output: ['执行计划', '完成结果', '遗留问题和下一步建议'],
},
};

function extOf(name) {
const m = String(name || '').match(/\.([A-Za-z0-9]+)$/);
return m? m[1].toLowerCase(): '';
}

const LANG_BY_EXT = {
js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript/React',
jsx: 'JavaScript/React', py: 'Python', java: 'Java', kt: 'Kotlin', go: 'Go', rs: 'Rust',
c: 'C', h: 'C/C++ 头文件', cpp: 'C++', cs: 'C#', rb: 'Ruby', php: 'PHP', swift: 'Swift',
html: 'HTML', css: 'CSS', scss: 'SCSS', json: 'JSON', md: 'Markdown', yml: 'YAML', yaml: 'YAML',
toml: 'TOML', sh: 'Shell', sql: 'SQL', vue: 'Vue', dart: 'Dart', lua: 'Lua',
};

function summarizeFile(file) {
const content = String(file.content || '');
const lines = content? content.split(/\r?\n/).length: 0;
const symbols = [];
const patterns = [
/^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm,
/^\s*(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/gm,
/^\s*def\s+([A-Za-z_][\w]*)/gm,
/^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_][\w]*)/gm,
/^\s*(?:pub\s+)?fn\s+([A-Za-z_][\w]*)/gm,
/^\s*const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/gm,
];
for (const re of patterns) {
let m;
while ((m = re.exec(content))!== null && symbols.length < 12) {
if (!symbols.includes(m[1])) symbols.push(m[1]);
}
}
const todos = (content.match(/\b(TODO|FIXME|XXX)\b[^\n]*/g) || []).slice(0, 5);
return {
path: file.path,
language: LANG_BY_EXT[extOf(file.path)] || extOf(file.path) || '文本',
lines,
chars: content.length,
truncated: Boolean(file.truncated),
symbols,
todos,
};
}

function cleanPrompt(prompt) {
return String(prompt || '').replace(/\r\n/g, '\n').trim();
}

/** 本地规则优化：把粗糙 prompt 套成结构化任务说明。 */
function optimizeLocally({ prompt, files = [], mode = 'coding', language = 'zh', detail = 'standard'}) {
const task = cleanPrompt(prompt);
if (!task) throw new Error('先写一句你想让 Antigravity 做什么。');
const guide = MODE_GUIDE[mode] || MODE_GUIDE.coding;
const summaries = files.map(summarizeFile);
const en = language === 'en';

const lines = [];
if (en) {
lines.push('# Task', task, '');
if (summaries.length) {
lines.push('# Context files (read these first)');
for (const s of summaries) {
lines.push(`- \`${s.path}\` (${s.language}, ${s.lines} lines${s.truncated? ', truncated': ''})${s.symbols.length? ` — key symbols: ${s.symbols.join(', ')}`: ''}`);
}
lines.push('');
}
lines.push('# Requirements');
guide.requirements.forEach((r) => lines.push(`- ${r}`));
lines.push('- If something is ambiguous, state your assumption and continue; only stop to ask when truly blocked.', '');
lines.push('# Output format');
guide.output.forEach((o, i) => lines.push(`${i + 1}. ${o}`));
lines.push('', '# Acceptance criteria', '- The task above is fully done, not partially.', '- Existing behavior outside the task scope is unchanged.', '- You state how you verified the result.');
return lines.join('\n');
}

lines.push('# 任务', task, '');
if (summaries.length) {
lines.push('# 上下文文件（先读这些再动手）');
for (const s of summaries) {
let line = `- \`${s.path}\`（${s.language}，${s.lines} 行${s.truncated? '，内容较长已截断': ''}）`;
if (s.symbols.length) line += `，关键符号：${s.symbols.join('、')}`;
lines.push(line);
for (const t of s.todos) lines.push(` - 文件里的待办标记：${t.trim()}`);
}
lines.push('');
}
lines.push(`# 要求（${guide.label}）`);
guide.requirements.forEach((r) => lines.push(`- ${r}`));
lines.push('- 信息不足时先写明你的假设再继续，只有真正阻塞时才停下来问我。');
if (detail === 'detailed') {
lines.push('- 动手前先列出你打算改的文件和理由，等我确认后再改。');
lines.push('- 每完成一步就说明当前进度，不要攒到最后一起说。');
}
if (detail === 'concise') {
lines.push('- 回答尽量简洁，只说结论、改动和验证结果。');
}
lines.push('', '# 输出格式');
guide.output.forEach((o, i) => lines.push(`${i + 1}. ${o}`));
lines.push('', '# 验收标准', '- 上面的任务完整做完，不是只做一部分。', '- 任务范围外的现有行为不被破坏。', '- 说明你是怎么验证结果的（测试、运行或手动检查）。');
return lines.join('\n');
}

/** 给 DeepSeek 的系统提示：只改写 prompt，不执行任务。 */
function buildLlmMessages({ prompt, files = [], mode = 'coding', language = 'zh', detail = 'standard', sendFileContent = true}) {
const task = cleanPrompt(prompt);
if (!task) throw new Error('先写一句你想让 Antigravity 做什么。');
const guide = MODE_GUIDE[mode] || MODE_GUIDE.coding;
const langName = language === 'en'? 'English': '中文';
const detailName = { concise: '简洁', standard: '标准', detailed: '详细'}[detail] || '标准';

const system = [
'你是一个 prompt 优化器，专门把用户粗糙的一句话需求，改写成给 AI 编程 Agent（Google Antigravity）执行的结构化任务 prompt。',
'铁律：',
'1. 只输出优化后的 prompt 本身，不要执行任务，不要解释你改了什么，不要加开场白或结尾。',
'2. 保留用户原意，不编造用户没提的功能、文件、参数或业务规则；缺失但关键的信息写成「待确认」或让 Agent 写明假设。',
`3. 用${langName}输出，详细程度：${detailName}。任务类型：${guide.label}。`,
'4. 结构固定为：# 任务 / # 上下文文件 / # 要求 / # 输出格式 / # 验收标准。没有文件时省略上下文一节。',
'5. 结合给出的文件路径、语言和关键符号，把要求写具体（点名文件和函数），但不要把文件内容大段抄进 prompt。',
'6. 要求里必须包含：先读相关文件再动手、最小改动、保持现有风格、信息不足时写明假设、完成后说明验证方式。解释类任务则要求只解释不改文件。',
].join('\n');

const parts = [`\n${task}`];
if (files.length) {
parts.push('');
for (const f of files) {
const s = summarizeFile(f);
parts.push(`- 路径：${s.path}（${s.language}，${s.lines} 行${s.truncated? '，已截断': ''}）${s.symbols.length? `\n 关键符号：${s.symbols.join('、')}`: ''}`);
if (sendFileContent && f.content) {
parts.push(` 内容节选：\n\`\`\`\n${String(f.content).slice(0, 12000)}\n\`\`\``);
}
}
} else {
parts.push('无');
}
return [
{ role: 'system', content: system},
{ role: 'user', content: parts.join('\n')},
];
}

function extractChatContent(json) {
const content = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
if (!content ||!String(content).trim()) throw new Error('DeepSeek 返回了空内容。');
return String(content).trim();
}

module.exports = { MODE_GUIDE, summarizeFile, optimizeLocally, buildLlmMessages, extractChatContent, cleanPrompt};
