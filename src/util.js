'use strict';
// Small shared pieces: the configuration error, atomic writes that never replace a message, the
// closest-name suggestion behind every "unknown option" error, and where fenced code blocks are.

const fs = require('node:fs');
const path = require('node:path');

/** A misconfiguration: unknown keys, a bad value, a file that does not parse. The CLI exits 2. */
class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

let tmpCount = 0;
const tmpName = (file) => path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${++tmpCount}.tmp`);

/** Writes `text` to `file` through a temp file and a rename, so a reader never sees half of it. */
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = tmpName(file);
  fs.writeFileSync(tmp, text);
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/**
 * Writes `text` to `file` only if `file` does not exist yet, atomically: the content is written to a temp
 * file and linked to its final name, and a link never replaces an existing file. Throws an error with
 * `code: 'EEXIST'` when the name is taken. A message is never overwritten, even by two writers at once.
 */
function writeNew(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = tmpName(file);
  fs.writeFileSync(tmp, text, { flag: 'wx' });
  try {
    try {
      fs.linkSync(tmp, file);
    } catch (err) {
      // a file system without hard links: the existence check and the rename are not one step, but close
      if (err.code !== 'EPERM' && err.code !== 'ENOTSUP' && err.code !== 'EXDEV') throw err;
      if (fs.existsSync(file)) throw Object.assign(new Error(`EEXIST: ${file} exists`), { code: 'EEXIST' });
      fs.renameSync(tmp, file);
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new ConfigError(`${file} is not valid JSON: ${err.message}`);
  }
}

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

/** The closest of `names` to `name`, when it is close enough to be a typo; otherwise null. */
function closest(name, names) {
  let best = null;
  let bestScore = Infinity;
  for (const n of names) {
    const d = distance(String(name).toLowerCase(), String(n).toLowerCase());
    if (d < bestScore) {
      best = n;
      bestScore = d;
    }
  }
  return best !== null && bestScore <= Math.max(2, Math.floor(String(name).length / 3)) ? best : null;
}

/** Throws a ConfigError for any key of `obj` not in `allowed`, naming `where` and the closest valid key. */
function refuseUnknownKeys(obj, allowed, where) {
  for (const key of Object.keys(obj)) {
    if (allowed.includes(key)) continue;
    const near = closest(key, allowed);
    throw new ConfigError(`${where}: unknown key "${key}"${near ? ` (did you mean "${near}"?)` : ''}; valid keys: ${allowed.join(', ')}`);
  }
}

// a fence opens with three or more backticks or tildes, indented as deep as a list item needs
const FENCE = /^\s*(`{3,}|~{3,})/;

/** The fence that opens on `line`, or null. */
function fenceAt(line) {
  const m = FENCE.exec(line);
  return m ? m[1] : null;
}

/** Whether `line` closes a block opened by `fence`: the same character, at least as many, nothing after. */
function closes(line, fence) {
  const m = FENCE.exec(line);
  return Boolean(m && m[1][0] === fence[0] && m[1].length >= fence.length && !line.trim().slice(m[1].length).trim());
}

/** For each line, whether it is a fence or inside a fenced code block. A block never closed runs to the end. */
function fencedLines(lines) {
  const out = [];
  let fence = null;
  for (const line of lines) {
    if (fence) {
      out.push(true);
      if (closes(line, fence)) fence = null;
      continue;
    }
    fence = fenceAt(line);
    out.push(Boolean(fence));
  }
  return out;
}

module.exports = { ConfigError, writeAtomic, writeNew, readJson, closest, refuseUnknownKeys, fenceAt, closes, fencedLines };
