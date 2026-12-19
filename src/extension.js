'use strict';

const vscode = require('vscode');
const path = require('path');
const { optimizeLocally, buildLlmMessages, extractChatContent } = require('./optimizer');

const SECRET_KEY = 'promptOptimizer.deepseekApiKey';
const MAX_FILE_BYTES = 1024 * 1024;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', '.next', '__pycache__']);

function cfg() {
  return vscode.workspace.getConfiguration('promptOptimizer');
}

class PromptOptimizerView {
  constructor(context) {
    this.context = context;
    this.view = null;
    this.fileUris = []; // string[]
    this.pendingPrompt = '';
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage((msg) => this.onMessage(msg));
    view.onDidChangeVisibility(() => { if (view.visible) this.pushState(); });
  }

  async focus() {
    await vscode.commands.executeCommand('promptOptimizer.view.focus');
  }

  async pushState(extra = {}) {
    if (!this.view) return;
    const hasKey = Boolean(await this.context.secrets.get(SECRET_KEY));
    this.view.webview.postMessage({
      type: 'state',
      files: this.fileUris.map((u) => ({ uri: u, name: path.basename(vscode.Uri.parse(u).fsPath), rel: vscode.workspace.asRelativePath(vscode.Uri.parse(u)) })),
      hasKey,
      engine: cfg().get('engine', 'deepseek'),
      model: cfg().get('model', 'deepseek-v4.1-flash-1214'),
      autoOptimize: cfg().get('autoOptimize', true),
      autoDelayMs: cfg().get('autoOptimizeDelayMs', 1800),
      language: cfg().get('outputLanguage', 'zh'),
      pendingPrompt: this.pendingPrompt,
      ...extra,
    });
    this.pendingPrompt = '';
  }

  async addUris(uris) {
    for (const uri of uris) {
      const expanded = await expandUri(uri);
      for (const u of expanded) {
        const s = u.toString();
        if (!this.fileUris.includes(s)) this.fileUris.push(s);
      }
    }
    await this.focus();
    await this.pushState({ status: `已加入 ${this.fileUris.length} 个文件。写完 prompt 后会自动优化，也可以点「优化」。` });
  }

  async readFiles() {
    const maxChars = cfg().get('maxFileChars', 12000);
    const files = [];
    for (const s of this.fileUris) {
      const uri = vscode.Uri.parse(s);
      const rel = vscode.workspace.asRelativePath(uri);
      try {
        const stat = await vscode.workspace.fs.stat(uri);
        if (stat.size > MAX_FILE_BYTES) {
          files.push({ path: rel, content: '', truncated: true });
          continue;
        }
        const bytes = await vscode.workspace.fs.readFile(uri);
        const text = Buffer.from(bytes).toString('utf8');
        if (text.includes('\u0000')) {
          files.push({ path: rel, content: '', truncated: true });
          continue;
        }
        files.push({ path: rel, content: text.slice(0, maxChars), truncated: text.length > maxChars });
      } catch {
        files.push({ path: rel, content: '', truncated: true });
      }
    }
    return files;
  }

  async optimize(payload) {
    const { prompt, mode, detail, language } = payload;
    const engine = payload.engine || cfg().get('engine', 'deepseek');
    const files = await this.readFiles();
    const local = () => optimizeLocally({ prompt, files, mode, language, detail });

    if (engine === 'local') {
      return { result: local(), status: '已用本地规则优化（免 Key）。复制后粘贴到 Antigravity 的 Agent 输入框即可。' };
    }

    const apiKey = await this.context.secrets.get(SECRET_KEY);
    if (!apiKey) {
      return {
        result: local(),
        status: '还没有填 DeepSeek API Key，先用本地规则优化了。点下方「设置 API Key」填一次，之后自动走 DeepSeek。',
        needKey: true,
      };
    }

    const baseUrl = String(cfg().get('baseUrl', 'https://maas-api.antdigital.com/v1')).replace(/\/+$/, '');
    const model = cfg().get('model', 'deepseek-v4.1-flash-1214');
    const messages = buildLlmMessages({
      prompt, files, mode, language, detail,
      sendFileContent: cfg().get('sendFileContent', true),
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, temperature: 0.3 }),
        signal: controller.signal,
      });
      const text = await resp.text();
      if (!resp.ok) throw new Error(`接口返回 ${resp.status}：${text.slice(0, 200)}`);
      const result = extractChatContent(JSON.parse(text));
      return { result, status: `已用 DeepSeek（${model}）优化。复制后粘贴到 Antigravity 的 Agent 输入框即可。` };
    } catch (err) {
      return {
        result: local(),
        status: `DeepSeek 调用失败，已回退本地规则优化。原因：${err && err.message ? err.message : err}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async onMessage(msg) {
    try {
      switch (msg.type) {
        case 'ready':
          await this.pushState();
          break;
        case 'addCurrent': {
          const editor = vscode.window.activeTextEditor;
          if (!editor) { await this.pushState({ status: '没有打开的文件。先打开一个文件，或点「选择文件」。' }); break; }
          await this.addUris([editor.document.uri]);
          break;
        }
        case 'addFiles': {
          const picked = await vscode.window.showOpenDialog({ canSelectMany: true, openLabel: '加入上下文' });
          if (picked && picked.length) await this.addUris(picked);
          break;
        }
        case 'removeFile':
          this.fileUris = this.fileUris.filter((u) => u !== msg.uri);
          await this.pushState();
          break;
        case 'clearFiles':
          this.fileUris = [];
          await this.pushState({ status: '已清空文件。' });
          break;
        case 'optimize': {
          await this.pushState({ status: '正在优化…', busy: true });
          const out = await this.optimize(msg);
          await this.pushState({ ...out, busy: false });
          break;
        }
        case 'copy':
          await vscode.env.clipboard.writeText(msg.text || '');
          await this.pushState({ status: '已复制，去 Antigravity Agent 输入框粘贴吧。' });
          break;
        case 'openDoc': {
          const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: msg.text || '' });
          await vscode.window.showTextDocument(doc, { preview: false });
          break;
        }
        case 'insert': {
          const editor = vscode.window.activeTextEditor;
          if (!editor) { await this.pushState({ status: '没有打开的编辑器，无法插入。可以先复制。' }); break; }
          await editor.edit((b) => b.replace(editor.selection, msg.text || ''));
          break;
        }
        case 'setApiKey':
          await setApiKey(this.context);
          if (this.onKeyChanged) await this.onKeyChanged();
          await this.pushState();
          break;
      }
    } catch (err) {
      await this.pushState({ status: `出错了：${err && err.message ? err.message : err}`, busy: false });
    }
  }

  html(webview) {
    const nonce = String(Date.now()) + Math.random().toString(36).slice(2);
    return `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);padding:10px;font-size:13px}
  h3{margin:4px 0 8px;font-size:13px}
  label{display:block;margin:10px 0 4px;color:var(--vscode-descriptionForeground)}
  textarea{width:100%;box-sizing:border-box;background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border);border-radius:4px;padding:6px;resize:vertical}
  select{background:var(--vscode-dropdown-background);color:var(--vscode-dropdown-foreground);border:1px solid var(--vscode-dropdown-border);border-radius:4px;padding:3px}
  button{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:none;border-radius:4px;padding:5px 10px;cursor:pointer;margin:2px 2px 2px 0}
  button.secondary{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
  button:disabled{opacity:.5;cursor:default}
  .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
  .file{display:flex;justify-content:space-between;gap:6px;padding:3px 6px;background:var(--vscode-editorWidget-background);border-radius:4px;margin:3px 0;word-break:break-all}
  .file button{padding:0 6px}
  #status{margin:8px 0;color:var(--vscode-descriptionForeground);white-space:pre-wrap}
  .hint{color:var(--vscode-descriptionForeground);font-size:12px;line-height:1.5}
</style>
</head>
<body>
<h3>优化 Prompt</h3>
<div class="hint">选好文件、写完一句话需求，停顿一下就会自动优化。优化结果复制后粘贴到 Antigravity 的 Agent 输入框（插件没法直接改原生输入框）。</div>

<label>1. 上下文文件</label>
<div id="files"><div class="hint">还没加文件（也可以不加，只优化 prompt 本身）。</div></div>
<div class="row">
  <button id="addCurrent" class="secondary">+ 当前文件</button>
  <button id="addFiles" class="secondary">+ 选择文件</button>
  <button id="clearFiles" class="secondary">清空</button>
</div>

<label>2. 你想让它做什么（一句话就行）</label>
<textarea id="prompt" rows="4" placeholder="例：把这个登录页的报错修好，顺便加上记住我"></textarea>

<label>3. 选项</label>
<div class="row">
  <select id="mode">
    <option value="coding">编程任务</option><option value="bugfix">修 Bug</option>
    <option value="refactor">重构</option><option value="explain">解释代码</option>
    <option value="docs">写文档</option><option value="general">通用任务</option>
  </select>
  <select id="detail"><option value="concise">简洁</option><option value="standard" selected>标准</option><option value="detailed">详细</option></select>
  <select id="engine"><option value="deepseek">DeepSeek</option><option value="local">本地规则</option></select>
  <select id="language"><option value="zh">中文</option><option value="en">English</option></select>
</div>
<label class="row" style="color:var(--vscode-foreground)"><input type="checkbox" id="auto" checked> 输入停顿后自动优化</label>
<div class="hint" id="engineHint"></div>

<div class="row" style="margin-top:8px">
  <button id="optimize">优化</button>
  <button id="setKey" class="secondary">设置 API Key</button>
</div>
<div id="status"></div>

<label>优化结果</label>
<textarea id="result" rows="16" placeholder="优化后的 prompt 会出现在这里，可以直接改"></textarea>
<div class="row" style="margin-top:6px">
  <button id="copy">复制</button>
  <button id="openDoc" class="secondary">打开为文档</button>
  <button id="insert" class="secondary">插入当前编辑器</button>
</div>

<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
let autoDelayMs = 1800, lastSignature = '', timer = null, busy = false;

function payload(){
  return { type:'optimize', prompt:$('prompt').value, mode:$('mode').value,
    detail:$('detail').value, engine:$('engine').value, language:$('language').value };
}
function maybeAuto(){
  if (!$('auto').checked || busy) return;
  const p = payload();
  if (p.prompt.trim().length < 4) return;
  const sig = JSON.stringify(p) + '|' + document.querySelectorAll('.file').length;
  if (sig === lastSignature) return;
  clearTimeout(timer);
  timer = setTimeout(() => { lastSignature = sig; vscode.postMessage(p); }, autoDelayMs);
}
['prompt','mode','detail','engine','language'].forEach(id => {
  $(id).addEventListener('input', maybeAuto);
  $(id).addEventListener('change', maybeAuto);
});
$('optimize').onclick = () => { const p = payload(); lastSignature = JSON.stringify(p); vscode.postMessage(p); };
$('addCurrent').onclick = () => vscode.postMessage({type:'addCurrent'});
$('addFiles').onclick = () => vscode.postMessage({type:'addFiles'});
$('clearFiles').onclick = () => vscode.postMessage({type:'clearFiles'});
$('setKey').onclick = () => vscode.postMessage({type:'setApiKey'});
$('copy').onclick = () => vscode.postMessage({type:'copy', text:$('result').value});
$('openDoc').onclick = () => vscode.postMessage({type:'openDoc', text:$('result').value});
$('insert').onclick = () => vscode.postMessage({type:'insert', text:$('result').value});

window.addEventListener('message', (e) => {
  const m = e.data;
  if (m.type !== 'state') return;
  autoDelayMs = m.autoDelayMs || 1800;
  if (m.engine) $('engine').value = m.engine;
  if (m.language) $('language').value = m.language;
  if (typeof m.autoOptimize === 'boolean') $('auto').checked = m.autoOptimize;
  if (m.pendingPrompt) { $('prompt').value = m.pendingPrompt; maybeAuto(); }
  $('engineHint').textContent = m.hasKey
    ? 'DeepSeek 已填 Key，模型：' + m.model + '。自动优化每次都会调用一次 API。'
    : '还没填 DeepSeek API Key：现在会先用本地规则优化。点「设置 API Key」填一次即可，Key 只存在本机安全存储里。';
  const box = $('files');
  box.innerHTML = '';
  if (!m.files.length) box.innerHTML = '<div class="hint">还没加文件（也可以不加，只优化 prompt 本身）。</div>';
  m.files.forEach(f => {
    const div = document.createElement('div'); div.className = 'file';
    const span = document.createElement('span'); span.textContent = f.rel;
    const btn = document.createElement('button'); btn.className = 'secondary'; btn.textContent = '×';
    btn.onclick = () => vscode.postMessage({type:'removeFile', uri:f.uri});
    div.append(span, btn); box.appendChild(div);
  });
  if (typeof m.result === 'string') $('result').value = m.result;
  if (m.status) $('status').textContent = m.status;
  busy = Boolean(m.busy);
  $('optimize').disabled = busy;
  $('optimize').textContent = busy ? '优化中…' : '优化';
});
vscode.postMessage({type:'ready'});
</script>
</body>
</html>`;
  }
}

async function expandUri(uri, depth = 0, acc = []) {
  if (acc.length >= 20) return acc;
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type === vscode.FileType.Directory) {
      if (depth >= 2 || SKIP_DIRS.has(path.basename(uri.fsPath))) return acc;
      const entries = await vscode.workspace.fs.readDirectory(uri);
      for (const [name, type] of entries) {
        if (acc.length >= 20) break;
        if (type === vscode.FileType.Directory && SKIP_DIRS.has(name)) continue;
        await expandUri(vscode.Uri.joinPath(uri, name), depth + 1, acc);
      }
    } else {
      acc.push(uri);
    }
  } catch { /* 忽略读不了的路径 */ }
  return acc;
}

async function setApiKey(context) {
  const key = await vscode.window.showInputBox({
    title: '设置 DeepSeek API Key',
    prompt: '填蚂蚁数科 DTMaaS 的 API Key。只保存在本机安全存储，不写进任何文件。不要用曾经发在聊天里的旧 Key，建议在平台新建一个。',
    password: true,
    ignoreFocusOut: true,
  });
  if (key && key.trim()) {
    await context.secrets.store(SECRET_KEY, key.trim());
    vscode.window.showInformationMessage('Prompt Optimizer：API Key 已保存到本机安全存储。');
    return true;
  }
  return false;
}

function activate(context) {
  const provider = new PromptOptimizerView(context);

  // 状态栏常驻显示插件在不在、用的哪个引擎，避免「装了却看不见」。
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  statusBar.command = 'promptOptimizer.open';
  const refreshStatusBar = async () => {
    const engine = cfg().get('engine', 'deepseek');
    const hasKey = Boolean(await context.secrets.get(SECRET_KEY));
    if (engine === 'local') {
      statusBar.text = '$(sparkle) Prompt优化: 本地';
      statusBar.tooltip = 'Prompt Optimizer 已加载，当前用本地规则。点这里打开面板，在面板里输入才会优化（原生 Agent 输入框不会变）。';
      statusBar.backgroundColor = undefined;
    } else if (hasKey) {
      statusBar.text = '$(sparkle) Prompt优化: DeepSeek';
      statusBar.tooltip = `Prompt Optimizer 已加载，DeepSeek Key 已填（${cfg().get('model', 'deepseek-v4.1-flash-1214')}）。点这里打开面板，在面板里输入才会优化。`;
      statusBar.backgroundColor = undefined;
    } else {
      statusBar.text = '$(warning) Prompt优化: 未填 Key';
      statusBar.tooltip = 'Prompt Optimizer 已加载，但还没填 DeepSeek API Key，现在只走本地规则。点这里打开面板，点「设置 API Key」填一次。';
      statusBar.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    }
    statusBar.show();
  };
  refreshStatusBar();
  provider.onKeyChanged = refreshStatusBar;

  // 首次激活（或升级到带状态栏的版本）弹一次说明，之后不再打扰。
  if (!context.globalState.get('promptOptimizer.welcomedV011')) {
    context.globalState.update('promptOptimizer.welcomedV011', true);
    vscode.window.showInformationMessage(
      'Prompt Optimizer 已加载：它不会出现在模型列表里，右下角状态栏能看到它。在插件面板里输入才会自动优化，原生 Agent 输入框不会变。',
      '打开面板', '设置 API Key',
    ).then(async (choice) => {
      if (choice === '打开面板') await provider.focus();
      else if (choice === '设置 API Key') { await setApiKey(context); await refreshStatusBar(); await provider.pushState(); }
    });
  }

  context.subscriptions.push(
    statusBar,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('promptOptimizer')) { refreshStatusBar(); provider.pushState(); }
    }),
    vscode.window.registerWebviewViewProvider('promptOptimizer.view', provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('promptOptimizer.open', () => provider.focus()),
    vscode.commands.registerCommand('promptOptimizer.addCurrentFile', async () => {
      const editor = vscode.window.activeTextEditor;
      if (editor) await provider.addUris([editor.document.uri]);
    }),
    vscode.commands.registerCommand('promptOptimizer.addFiles', async (uri, selected) => {
      const uris = (selected && selected.length) ? selected : (uri ? [uri] : null);
      if (uris) { await provider.addUris(uris); return; }
      const picked = await vscode.window.showOpenDialog({ canSelectMany: true, openLabel: '加入上下文' });
      if (picked && picked.length) await provider.addUris(picked);
    }),
    vscode.commands.registerCommand('promptOptimizer.optimizeSelection', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const text = editor.document.getText(editor.selection).trim();
      if (text) provider.pendingPrompt = text;
      await provider.addUris([editor.document.uri]);
    }),
    vscode.commands.registerCommand('promptOptimizer.setApiKey', async () => {
      await setApiKey(context);
      await refreshStatusBar();
      await provider.pushState();
    }),
    vscode.commands.registerCommand('promptOptimizer.clearApiKey', async () => {
      await context.secrets.delete(SECRET_KEY);
      vscode.window.showInformationMessage('Prompt Optimizer：API Key 已清除。');
      await refreshStatusBar();
      await provider.pushState();
    }),
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
