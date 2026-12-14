'use strict';
// The end of a message: a line that says the reply is finished (DONE), and, just before it, an optional
// line that accepts the proposal on the table (ACCORD). Both may have aliases, so a team that runs the
// protocol in another language keeps its own words. A section of questions for the human is found by
// its title line.

const { fencedLines } = require('./util');

const DEFAULT_MARKERS = Object.freeze({ done: ['DONE'], accord: ['ACCORD'] });

/** A line as a marker would read: bold, backticks and closing punctuation stripped. A struck-out marker stays struck out. */
function bare(line) {
  return String(line)
    .trim()
    .replace(/^[*_`>\s]+|[*_`\s.!:;]+$/g, '');
}

const nonEmptyFromEnd = (lines) => {
  const out = [];
  for (let i = lines.length - 1; i >= 0 && out.length < 2; i--) if (lines[i].trim()) out.push(i);
  return out;
};

/**
 * Reads the end of a message. `done` is true when the last non-empty line is a done marker; `accord` when
 * the line before it (or the last line, when the done marker is missing) is an accord marker. Markers
 * match whole lines, in capitals as written in the configuration: "Accord reached" in a sentence is not one.
 */
function readEnding(text, markers = DEFAULT_MARKERS) {
  const done = new Set(markers.done);
  const accord = new Set(markers.accord);
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const [last, before] = nonEmptyFromEnd(lines);
  if (last === undefined) return { done: false, accord: false };
  const lastBare = bare(lines[last]);
  if (done.has(lastBare)) return { done: true, accord: before !== undefined && accord.has(bare(lines[before])) };
  return { done: false, accord: accord.has(lastBare) };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether the message has a section of questions for the human: a line that holds one of `headings`
 * ("Questions for Dana") and nothing else but a heading mark, bold, a colon or a count in parentheses.
 * "Questions for Dana: none." is a sentence, not a section, and a line inside a code block is a quote.
 * Matching ignores case.
 */
function hasQuestions(text, headings) {
  if (!headings.length) return false;
  const any = headings.map(escape).join('|');
  const title = new RegExp(`^\\s{0,3}(?:#{1,6}\\s+)?(?:\\*\\*|__)?\\s*(?:${any})(?:[\\s:*_#]|\\([^)]*\\))*$`, 'iu');
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const fenced = fencedLines(lines);
  return lines.some((line, i) => !fenced[i] && title.test(line));
}

module.exports = { DEFAULT_MARKERS, readEnding, hasQuestions, bare };
