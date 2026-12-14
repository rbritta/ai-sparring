'use strict';
// The rules the agents read are the ones in PROTOCOL.md, between its two markers: one text for people and
// for agents, so the documentation cannot drift from what the agents are told.

const fs = require('node:fs');
const path = require('node:path');

const PROTOCOL_FILE = path.join(__dirname, '..', 'PROTOCOL.md');
const START = '<!-- rules:start -->';
const END = '<!-- rules:end -->';
let cached = null;

/** The rules section of PROTOCOL.md, with its {{placeholders}} unfilled. */
function rulesTemplate() {
  if (cached === null) {
    const text = fs.readFileSync(PROTOCOL_FILE, 'utf8').replace(/\r\n?/g, '\n');
    const from = text.indexOf(START);
    const to = text.indexOf(END);
    if (from < 0 || to < from) throw new Error(`${PROTOCOL_FILE} has no ${START} ... ${END} section`);
    cached = text.slice(from + START.length, to).trim();
  }
  return cached;
}

/** The rules as the agents of a topic with `config` read them, house rules included. */
function renderProtocol(config) {
  const values = {
    human: config.humanLabel,
    language: config.language,
    maxRounds: String(config.maxRounds),
    done: config.markers.done[0],
    accord: config.markers.accord[0],
    questions: config.questions[0],
  };
  const text = rulesTemplate().replace(/\{\{(\w+)\}\}/g, (whole, key) => {
    if (!(key in values)) throw new Error(`PROTOCOL.md uses an unknown placeholder ${whole}`);
    return values[key];
  });
  if (!config.rules) return text;
  return `${text}\n\n## House rules\n\nThese come from the people who run this topic. Where they differ from the rules above, they win.\n\n${config.rules.text}`;
}

module.exports = { PROTOCOL_FILE, rulesTemplate, renderProtocol };
