'use strict';
// Citations: `path:line`, `path:start-end` and `path#Lstart-Lend` in a message, checked against the files
// without a model. A citation is broken when the file is not in the workspace, the lines are past its
// end, or the code block quoted right below it is not in the file around those lines. Citations inside
// fenced code blocks are quotes (a stack trace, a log), not claims, and are not checked.

const fs = require('node:fs');
const path = require('node:path');

const MAX_BYTES = 5 * 1024 * 1024;
// what the citation got wrong; `outside` and `unreadable` are only not verified
const BROKEN = new Set(['missing', 'past-end', 'quote']);
// a last segment with a letter-led extension, so times (10:30), versions (v1.2:3) and ports on bare
// hosts (localhost:8080) are not citations
const FILE = String.raw`(?:[A-Za-z]:[\\/]|/)?(?:[\w.@+~-]+[\\/])*[\w@+~-][\w.@+~-]*\.[A-Za-z][A-Za-z0-9]{0,9}`;
const COLON = new RegExp(String.raw`(?<![\w./\\:@~+-])(${FILE}):(\d+)(?:[-–](\d+))?(?::\d+)?(?![\w/\\]|\.\w)`, 'g');
const ANCHOR = new RegExp(String.raw`(?<![\w./\\:@~+-])(${FILE})#L(\d+)(?:-L?(\d+))?(?![\w])`, 'g');
// a bare host name followed by a port is not a file: example.com:8080, api.example.io:443
const HOST = /^[\w-]+(\.[\w-]+)*\.(com|org|net|io|dev|app|ai|co|edu|gov|info|biz|me|us|uk|br|de|fr|local|internal|localhost)$/i;

/** Every citation in `text`, with the message line it is on, in order. */
function findCitations(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const found = [];
  let fence = null;
  lines.forEach((line, i) => {
    const open = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && !line.trim().slice(open[1].length).trim()) fence = null;
      return;
    }
    if (open) {
      fence = open[1];
      return;
    }
    const hits = [];
    for (const re of [COLON, ANCHOR]) {
      for (const m of line.matchAll(re)) {
        const file = m[1];
        if (!/[\\/]/.test(file) && HOST.test(file)) continue;
        const start = Number(m[2]);
        const end = m[3] === undefined ? start : Number(m[3]);
        hits.push({ raw: m[0], file, start, end, line: i + 1, index: m.index, column: m.index + 1 });
      }
    }
    hits.sort((a, b) => a.index - b.index);
    for (const h of hits) {
      delete h.index;
      found.push(h);
    }
  });
  return { citations: found, lines };
}

/** The fenced block that starts on the next non-empty line after `line` (1-based), when the citation stands alone on its line. */
function quotedBlock(lines, citation) {
  const own = lines[citation.line - 1];
  const rest = own.replace(citation.raw, '').replace(/[`*_()[\]:,.\-–—\s]/g, '');
  if (rest.length > 0 && !/^(see|in|at|from|lines?|file)$/i.test(rest)) return null;
  let i = citation.line;
  while (i < lines.length && !lines[i].trim()) i++;
  const open = i < lines.length && lines[i].match(/^\s{0,3}(`{3,}|~{3,})/);
  if (!open) return null;
  const body = [];
  for (let j = i + 1; j < lines.length; j++) {
    const close = lines[j].match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
    if (close && close[1][0] === open[1][0] && close[1].length >= open[1].length) return body;
    body.push(lines[j]);
  }
  return null; // an unclosed block quotes nothing we can trust
}

const squash = (s) => s.replace(/\s+/g, ' ').trim();

const inside = (root, full) => {
  const rel = path.relative(root, full);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/**
 * Where `file` is. A relative path resolves in the first root that has it; an absolute path must lie in a
 * root. Nothing outside the workspace is read: `{ outside: true }` for an absolute path elsewhere.
 */
function locate(file, roots) {
  const clean = file.replace(/\\/g, '/');
  if (path.isAbsolute(clean) || /^[A-Za-z]:\//.test(clean)) {
    const full = path.resolve(clean);
    if (!roots.some((root) => inside(path.resolve(root), full))) return { outside: true };
    return fs.existsSync(full) ? { full } : {};
  }
  for (const root of roots) {
    const full = path.resolve(root, clean);
    if (!inside(path.resolve(root), full)) continue; // ../ never climbs out of a root
    if (fs.existsSync(full)) return { full };
  }
  return {};
}

function fileLines(full, cache) {
  if (cache.has(full)) return cache.get(full);
  let result;
  const stat = fs.statSync(full);
  if (!stat.isFile()) result = { error: 'not a file' };
  else if (stat.size > MAX_BYTES) result = { error: `larger than ${MAX_BYTES / 1024 / 1024} MB, not read` };
  else {
    const text = fs.readFileSync(full, 'utf8');
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    result = { lines };
  }
  cache.set(full, result);
  return result;
}

/** Whether every non-empty line of `quote` appears in `lines`, in order, near the cited range. */
function quoteMatches(quote, lines, start, end) {
  const wanted = quote.map(squash).filter(Boolean);
  if (!wanted.length) return true;
  const from = Math.max(0, start - 1 - 2);
  const to = Math.min(lines.length, Math.max(end, start + wanted.length) + 2);
  let k = 0;
  for (let i = from; i < to && k < wanted.length; i++) {
    const have = squash(lines[i]);
    if (have === wanted[k] || (wanted[k].length >= 8 && have.includes(wanted[k]))) k++;
    else if (/^(\.{3}|…|\/\/ \.\.\.|# \.\.\.)$/.test(wanted[k])) k++; // an elision line in the quote
  }
  return k === wanted.length;
}

/**
 * Checks every citation in `text` against the files under `roots` (directories; relative paths resolve in
 * the first root that has the file, and never outside it). Returns the citations, each with `status`:
 * `ok`; broken: `missing` (no such file in the workspace), `past-end` (the lines are not in the file),
 * `quote` (the code block below it is not in the file there); not verified: `outside` (an absolute path
 * outside every root, never read) or `unreadable` (a directory, or too large).
 */
function checkCitations(text, roots = []) {
  const { citations, lines } = findCitations(text);
  const cache = new Map();
  const results = citations.map((c) => {
    const out = { ...c };
    const { full, outside } = locate(c.file, roots);
    if (outside) return { ...out, status: 'outside', detail: `${c.file} is outside the workspace, not read` };
    if (!full) return { ...out, status: 'missing', detail: `no file ${c.file} in the workspace` };
    out.resolved = full;
    const read = fileLines(full, cache);
    if (read.error) return { ...out, status: 'unreadable', detail: read.error };
    const n = read.lines.length;
    if (c.start < 1 || c.end < c.start || c.end > n) {
      return { ...out, status: 'past-end', detail: `${c.file} has ${n} line${n === 1 ? '' : 's'}` };
    }
    const quote = quotedBlock(lines, c);
    if (quote && !quoteMatches(quote, read.lines, c.start, c.end)) {
      return { ...out, status: 'quote', detail: `the quoted code is not in ${c.file} around line ${c.start}` };
    }
    return { ...out, status: 'ok', quoted: Boolean(quote) };
  });
  return {
    citations: results,
    checked: results.length,
    broken: results.filter((r) => BROKEN.has(r.status)),
    unverified: results.filter((r) => r.status === 'outside' || r.status === 'unreadable'),
  };
}

module.exports = { findCitations, checkCitations, quoteMatches };
