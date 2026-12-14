'use strict';
// A topic is a folder of numbered Markdown messages, NNN-<speaker>.md, read in number order. The runner
// keeps its own state under .sparring/: the agents' session ids and the citation check of each message.
// Messages are written once and never changed.

const fs = require('node:fs');
const path = require('node:path');
const { ConfigError, readJson, writeAtomic, writeNew } = require('./util');
const { readEnding, hasQuestions } = require('./markers');

const MESSAGE = /^(\d{3,})-([a-z][a-z0-9_-]{0,39})\.md$/;
const STATE_DIR = '.sparring';

/** The messages in `dir`, in number order: `{ n, speaker, file, path }`. Two files with one number are an error. */
function listMessages(dir) {
  if (!fs.existsSync(dir)) throw new ConfigError(`no topic folder at ${dir}`);
  const messages = fs.readdirSync(dir)
    .map((file) => {
      const m = MESSAGE.exec(file);
      return m && { n: Number(m[1]), speaker: m[2], file, path: path.join(dir, file) };
    })
    .filter(Boolean)
    .sort((a, b) => a.n - b.n);
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].n === messages[i - 1].n) {
      throw new ConfigError(`${dir}: two messages share the number ${messages[i].n} (${messages[i - 1].file}, ${messages[i].file}); rename one`);
    }
  }
  return messages;
}

/** Each message with its text and what its ending says. */
function readMessages(dir, config) {
  return listMessages(dir).map((m) => {
    const text = fs.readFileSync(m.path, 'utf8');
    return { ...m, text, ...readEnding(text, config.markers), questions: hasQuestions(text, config.questions) };
  });
}

const fileName = (n, speaker) => `${String(n).padStart(3, '0')}-${speaker}.md`;

/**
 * Writes the next message of `speaker`, numbered after the last one. With `expect`, only if that is the
 * number it gets: a message written by someone else since then means the topic changed under the writer.
 * Never replaces a file. Both refusals throw with `code: 'EEXIST'`.
 */
function writeMessage(dir, speaker, text, { expect } = {}) {
  const messages = listMessages(dir);
  const n = messages.length ? messages[messages.length - 1].n + 1 : 1;
  if (expect !== undefined && n !== expect) {
    throw Object.assign(new Error(`the topic changed: the next number is ${n}, not ${expect}`), { code: 'EEXIST' });
  }
  const file = fileName(n, speaker);
  const body = String(text).replace(/\s+$/, '') + '\n';
  writeNew(path.join(dir, file), body);
  return { n, speaker, file, path: path.join(dir, file) };
}

const statePath = (dir, ...parts) => path.join(dir, STATE_DIR, ...parts);

function readSessions(dir) {
  return readJson(statePath(dir, 'sessions.json'), {});
}

function saveSession(dir, agent, session) {
  const sessions = readSessions(dir);
  if (session) sessions[agent] = session;
  else delete sessions[agent];
  writeAtomic(statePath(dir, 'sessions.json'), `${JSON.stringify(sessions, null, 2)}\n`);
}

function readCheck(dir, file) {
  return readJson(statePath(dir, 'checks', `${file}.json`), null);
}

function saveCheck(dir, file, check) {
  writeAtomic(statePath(dir, 'checks', `${file}.json`), `${JSON.stringify(check, null, 2)}\n`);
}

/** Keeps a reply that could not be saved as a message, so an expensive answer is never lost. */
function saveUnsent(dir, agent, text) {
  const file = statePath(dir, 'unsaved', `${new Date().toISOString().replace(/[:.]/g, '-')}-${agent}.md`);
  writeAtomic(file, text);
  return file;
}

module.exports = { MESSAGE, STATE_DIR, listMessages, readMessages, writeMessage, fileName, readSessions, saveSession, readCheck, saveCheck, saveUnsent };
