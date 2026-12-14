'use strict';
// Citations: `path:line`, `path:start-end` and `path#Lstart-Lend` in a message, checked against the files
// without a model. A citation is broken when the file is not in the workspace, the lines are past its
// end, or the code block quoted right below it is not in the file around those lines. Citations inside
// fenced code blocks are quotes (a stack trace, a log), not claims, and are not checked.

const fs = require('node:fs');
const path = require('node:path');
const { fenceAt, closes, fencedLines } = require('./util');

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

// an inline Markdown link, [text](target "title"): a citation in its text names the target's file
const LINK = /\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const SCHEME = /^[a-z][a-z0-9+.-]+:/i;

function links(line) {
  return [...line.matchAll(LINK)].map((m) => {
    const text = m.index + 1;
    const target = m.index + m[0].indexOf(m[2], m[1].length + 2);
    return { text, textEnd: text + m[1].length, target, targetEnd: target + m[2].length, href: m[2] };
  });
}

/**
 * Every citation in `text`, with the message line it is on, in order. A citation in the text of a link
 * is read against the link's target: `[cart.js:7](src/cart.js#L7)` is one citation, of src/cart.js.
 */
function findCitations(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const fenced = fencedLines(lines);
  const found = [];
  lines.forEach((line, i) => {
    if (fenced[i]) return;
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
    const spans = links(line);
    const kept = [];
    for (const h of hits) {
      const link = spans.find((l) => h.index >= l.text && h.index < l.textEnd);
      if (link) {
        // the target is a citation of its own, and checked as one
        if (hits.some((o) => o.index >= link.target && o.index < link.targetEnd)) continue;
        const href = link.href.replace(/[#?].*$/, '');
        if (href && !SCHEME.test(link.href)) {
          try {
            h.file = decodeURI(href);
          } catch {
            h.file = href;
          }
        }
      }
      kept.push(h);
    }
    kept.sort((a, b) => a.index - b.index);
    for (const h of kept) {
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
  const open = i < lines.length && fenceAt(lines[i]);
  if (!open) return null;
  const body = [];
  for (let j = i + 1; j < lines.length; j++) {
    if (closes(lines[j], open)) return body;
    body.push(lines[j]);
  }
  return null; // an unclosed block quotes nothing we can trust
}

const squash = (s) => s.replace(/\s+/g, ' ').trim();

const inside = (root, full) => {
  const rel = path.relative(root, full);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

const DRIVE = /^[A-Za-z]:\//;

const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

/** Whether the file a path leads to, links followed, is in a root: a link out of the workspace is not read. */
const reallyInside = (roots, full) => {
  const target = real(full);
  return roots.some((root) => inside(real(root), target));
};

/**
 * Where `file` is. A relative path resolves in the first root that has it; an absolute path must lie in a
 * root. Nothing outside the workspace is read: `{ outside: true }` for an absolute path elsewhere, a
 * Windows path read on another system, or a link that leads out of the workspace.
 */
function locate(file, roots, platform = process.platform) {
  const clean = file.replace(/\\/g, '/');
  if (DRIVE.test(clean) && platform !== 'win32') return { outside: true };
  if (path.isAbsolute(clean) || DRIVE.test(clean)) {
    const full = path.resolve(clean);
    if (!roots.some((root) => inside(path.resolve(root), full))) return { outside: true };
    if (!fs.existsSync(full)) return {};
    return reallyInside(roots, full) ? { full } : { outside: true, link: true };
  }
  for (const root of roots) {
    const full = path.resolve(root, clean);
    if (!inside(path.resolve(root), full)) continue; // ../ never climbs out of a root
    if (fs.existsSync(full)) return reallyInside(roots, full) ? { full } : { outside: true, link: true };
  }
  return {};
}

function fileLines(full, cache) {
  if (cache.has(full)) return cache.get(full);
  let result;
  try {
    const stat = fs.statSync(full);
    if (!stat.isFile()) result = { error: 'not a file' };
    else if (stat.size > MAX_BYTES) result = { error: `larger than ${MAX_BYTES / 1024 / 1024} MB, not read` };
    else {
      const text = fs.readFileSync(full, 'utf8');
      const lines = text.replace(/\r\n?/g, '\n').split('\n');
      if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
      result = { lines };
    }
  } catch (err) {
    result = { error: `could not be read (${err.code || err.message})` };
  }
  cache.set(full, result);
  return result;
}

// a line of a quote that stands for lines left out
const ELISION = /^(\.{3}|…|\/\/ ?(\.{3}|…)|# ?(\.{3}|…)|\/\* ?(\.{3}|…) ?\*\/|<!-- ?(\.{3}|…) ?-->)$/;
const TOKEN = /[\w.$]/;

/** Whether the quoted line `want` is the file line `have`, or a part of it that cuts no word or number. */
function lineMatches(have, want) {
  if (have === want) return true;
  if (want.length < 8) return false;
  for (let at = have.indexOf(want); at >= 0; at = have.indexOf(want, at + 1)) {
    const cutsBefore = at > 0 && TOKEN.test(have[at - 1]) && TOKEN.test(want[0]);
    const after = have[at + want.length];
    const cutsAfter = after !== undefined && TOKEN.test(after) && TOKEN.test(want[want.length - 1]);
    if (!cutsBefore && !cutsAfter) return true;
  }
  return false;
}

/**
 * Whether `quote` is in `lines` near the cited range: its lines one after the other, as in the file (blank
 * lines aside), with a gap only where the quote has an elision line (`...`, `// ...`). A line left out
 * without one is a different quote.
 */
function quoteMatches(quote, lines, start, end) {
  const wanted = quote.map(squash).filter(Boolean);
  if (!wanted.length) return true;
  const from = Math.max(0, start - 1 - 2);
  const to = Math.min(lines.length, Math.max(end, start + wanted.length) + 2);
  const have = (i) => squash(lines[i]);
  const matchesFrom = (s) => {
    let i = s;
    let gap = false;
    for (const want of wanted) {
      if (ELISION.test(want)) {
        gap = true;
        continue;
      }
      while (i < to && !have(i)) i++;
      if (gap) while (i < to && !lineMatches(have(i), want)) i++;
      if (i >= to || !lineMatches(have(i), want)) return false;
      gap = false;
      i++;
    }
    return true;
  };
  for (let s = from; s < to; s++) if (matchesFrom(s)) return true;
  return false;
}

/**
 * Checks every citation in `text` against the files under `roots` (directories; relative paths resolve in
 * the first root that has the file, and never outside it). Returns the citations, each with `status`:
 * `ok`; broken: `missing` (no such file in the workspace), `past-end` (the lines are not in the file:
 * past its end, or a range that runs backwards), `quote` (the code block below it is not in the file
 * there); not verified: `outside` (an absolute path outside every root, or a link out of it, never read)
 * or `unreadable` (a directory, too large, or not readable).
 */
function checkCitations(text, roots = []) {
  const { citations, lines } = findCitations(text);
  const cache = new Map();
  const results = citations.map((c) => {
    const out = { ...c };
    const { full, outside, link } = locate(c.file, roots);
    if (outside) return { ...out, status: 'outside', detail: link ? `${c.file} is a link out of the workspace, not read` : `${c.file} is outside the workspace, not read` };
    if (!full) return { ...out, status: 'missing', detail: `no file ${c.file} in the workspace` };
    out.resolved = full;
    const read = fileLines(full, cache);
    if (read.error) return { ...out, status: 'unreadable', detail: read.error };
    const n = read.lines.length;
    if (c.start < 1) return { ...out, status: 'past-end', detail: 'lines are counted from 1' };
    if (c.end < c.start) return { ...out, status: 'past-end', detail: `the range ends before it starts (${c.start} to ${c.end})` };
    if (c.end > n) return { ...out, status: 'past-end', detail: `${c.file} has ${n} line${n === 1 ? '' : 's'}` };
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

module.exports = { findCitations, checkCitations, quoteMatches, locate };
