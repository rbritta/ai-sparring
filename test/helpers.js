'use strict';
// Test helpers. The tests never reach a model or the network: fetch is replaced by one that throws, the
// agents are plain functions, and the SDK adapters get fake modules.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

globalThis.fetch = async (url) => {
  throw new Error(`a test tried to reach the network: ${url}`);
};

function tmpDir(prefix = 'sparring-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/**
 * A ring folder with a sparring.json, a workspace and one topic. `config` is merged over two agents
 * (alpha opens, beta answers, both functions in tests) and a human named dana. Returns the paths.
 */
function ring({ config = {}, workspace = {}, messages = {}, topic = 'topic' } = {}) {
  const root = tmpDir();
  const ws = path.join(root, 'repo');
  for (const [file, text] of Object.entries({ 'src/cart.js': CART, ...workspace })) write(path.join(ws, file), text);
  const ringDir = path.join(ws, 'sparring');
  const cfg = {
    agents: [
      { name: 'alpha', kind: 'command', command: process.execPath },
      { name: 'beta', kind: 'command', command: process.execPath },
    ],
    human: 'dana',
    workspace: ['..'],
    ...config,
  };
  write(path.join(ringDir, 'sparring.json'), JSON.stringify(cfg, null, 2));
  const dir = path.join(ringDir, topic);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, text] of Object.entries(messages)) write(path.join(dir, file), text);
  return { root, ws, ring: ringDir, dir, configFile: path.join(ringDir, 'sparring.json') };
}

const CART = [
  "'use strict';",
  '',
  'const TAX_RATE = 0.15;',
  '',
  'function total(items) {',
  '  const sum = items.reduce((s, i) => s + i.price * i.qty, 0);',
  '  return Math.round(sum * (1 + TAX_RATE) * 100) / 100;',
  '}',
  '',
  'module.exports = { total, TAX_RATE };',
  '',
].join('\n');

/** An agent from a list of replies (strings, or functions of the call), recording every call. */
function scripted(name, replies) {
  const calls = [];
  let i = 0;
  return {
    name,
    kind: 'function',
    model: 'scripted',
    calls,
    async reply(ctx) {
      calls.push(ctx);
      const next = replies[Math.min(i, replies.length - 1)];
      i++;
      const r = typeof next === 'function' ? await next(ctx, calls.length) : next;
      return typeof r === 'string' ? { text: r, session: `${name}-session`, model: 'scripted' } : r;
    },
  };
}

module.exports = { tmpDir, write, ring, scripted, CART };
