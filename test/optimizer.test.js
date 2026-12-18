'use strict';
const assert = require('assert');
const { optimizeLocally, buildLlmMessages, extractChatContent, summarizeFile } = require('../src/optimizer');

const files = [{ path: 'src/login.js', content: 'export function login(u){ /* TODO: 记住我 */ }\nclass Session {}', truncated: false }];

const out = optimizeLocally({ prompt: '把登录报错修好', files, mode: 'bugfix' });
assert(out.includes('# 任务') && out.includes('把登录报错修好'));
assert(out.includes('src/login.js') && out.includes('login'));
assert(out.includes('# 验收标准'));

const en = optimizeLocally({ prompt: 'fix login', files, language: 'en' });
assert(en.includes('# Task') && en.includes('# Acceptance criteria'));

assert.throws(() => optimizeLocally({ prompt: '  ' }), /先写一句/);

const msgs = buildLlmMessages({ prompt: '修登录', files, mode: 'bugfix' });
assert.strictEqual(msgs.length, 2);
assert(msgs[0].content.includes('只输出优化后的 prompt'));
assert(msgs[1].content.includes('src/login.js'));

const noContent = buildLlmMessages({ prompt: '修登录', files, sendFileContent: false });
assert(!noContent[1].content.includes('export function login'));

assert.strictEqual(extractChatContent({ choices: [{ message: { content: ' hi ' } }] }), 'hi');
assert.throws(() => extractChatContent({ choices: [] }), /空内容/);

const s = summarizeFile(files[0]);
assert.strictEqual(s.language, 'JavaScript');
assert(s.symbols.includes('login') && s.symbols.includes('Session'));

console.log('all tests passed');
