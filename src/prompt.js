'use strict';
// The prompt of one turn. An agent without a session gets the protocol and the whole topic; a resumed one
// gets only what was written since its last reply. Both get the runner's citation check of those
// messages, so a broken citation is seen by the side that has to answer it.

const path = require('node:path');
const { renderProtocol } = require('./protocol');
const { fileName } = require('./topic');

// any tag that could open or close a message, however it is spaced: a message cannot end itself early
// and pass off what follows as another speaker's, the human's above all. The spaces after the slash belong
// to the slash: with `\s*\/?\s*` a "<" before a long run of spaces took time quadratic in the run
const TAG = /<(\s*(?:\/\s*)?message\b)/gi;

const wrap = (m, config) => {
  const who = m.speaker === config.human ? `${m.speaker}, the human` : m.speaker;
  const body = m.text.replace(TAG, '&lt;$1').trimEnd();
  return `<message file="${m.file}" from="${who}">\n${body}\n</message>`;
};

function brokenLines(check) {
  return check.broken.map((b) => `- \`${b.raw}\` (line ${b.line}): ${b.status}, ${b.detail}`);
}

/**
 * The prompt for `agent`'s turn. `messages` are the topic's messages (with text), `fresh` says the agent
 * has no session to resume, `checks` maps a message file to its citation check, `number` is the number
 * its reply will get and `round` which of its `maxRounds` this is.
 */
function buildPrompt({ config, dir, agent, messages, fresh, checks = {}, number, round }) {
  const own = messages.filter((m) => m.speaker === agent.name);
  const lastOwn = own.length ? own[own.length - 1] : null;
  const shown = fresh || !lastOwn ? messages : messages.filter((m) => m.n > lastOwn.n);
  const others = config.agents.filter((a) => a.name !== agent.name).map((a) => a.name);
  const parts = [];

  if (fresh) parts.push(renderProtocol(config), '## This topic');
  else parts.push('## New in this topic');
  parts.push([
    `Topic: ${path.basename(dir)}`,
    `Topic folder: ${dir}`,
    `Workspace, read-only: ${config.workspace.join(', ')}`,
    `You are ${agent.name}. The other agent${others.length === 1 ? ' is' : 's are'} ${others.join(', ')}; the human is ${config.human}.`,
  ].join('\n'));

  parts.push(shown.length ? shown.map((m) => wrap(m, config)).join('\n\n') : '(no messages yet: you open the topic)');

  const report = [];
  if (!fresh && lastOwn && checks[lastOwn.file] && checks[lastOwn.file].broken.length) {
    report.push(`Your last message, ${lastOwn.file}:`, ...brokenLines(checks[lastOwn.file]));
  }
  for (const m of shown) {
    const check = checks[m.file];
    if (check && check.broken.length) report.push(`${m.file}:`, ...brokenLines(check));
  }
  if (report.length) parts.push(`## Broken citations\n\nThe runner checked the citations against the workspace. These do not hold:\n\n${report.join('\n')}`);

  const last = messages[messages.length - 1];
  const fromHuman = last && last.speaker === config.human
    ? `The last message is from ${config.human}, the human: it outranks every agent. `
    : '';
  parts.push([
    `## Your turn`,
    '',
    `${fromHuman}Write your reply now: it is reply ${round} of ${config.maxRounds} for you, and it will be saved as ${fileName(number, agent.name)}. Do not write any file.`,
    `Write in ${config.language}. End with a line that says ${config.markers.done[0]}; put ${config.markers.accord[0]} on the line before it only if you accept the latest proposal as it stands.`,
  ].join('\n'));

  return parts.join('\n\n');
}

module.exports = { buildPrompt };
