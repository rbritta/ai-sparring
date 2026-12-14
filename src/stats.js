'use strict';
// Numbers over a folder of topics: how many reached an accord, how many rounds they took, how many
// agreed after a single round (the easy agreement the protocol watches for), and how often the human
// stepped in. A round is a reply from an agent that did not open the topic: in a topic between two
// agents, the number of times the second one answered. A topic reached an accord when an agent message
// in it carries an accord that closed it (every agent had spoken since the human last wrote), even if the
// topic went on after it (a host reporting what it built, the human reopening it); its state is `accord`
// only while that message is the last one.

const fs = require('node:fs');
const path = require('node:path');
const topic = require('./topic');
const { topicStatus, accordStands } = require('./runner');
const { checkCitations } = require('./citations');

/** The numbers of one topic. */
function topicNumbers(dir, config, { citations = false } = {}) {
  // the counts need no citation check; --citations runs its own
  const status = topicStatus(dir, config, { check: false });
  const agentMessages = status.messages.filter((m) => m.speaker !== config.human);
  const opener = agentMessages.length ? agentMessages[0].speaker : null;
  const rounds = agentMessages.filter((m) => m.speaker !== opener).length;
  const at = status.messages.findIndex((m, i) => accordStands(config, status.messages, i));
  const roundsToAccord = at < 0 ? null : status.messages.slice(0, at + 1).filter((m) => m.speaker !== config.human && m.speaker !== opener).length;
  const out = {
    topic: path.basename(dir),
    state: status.state,
    messages: status.messages.length,
    rounds,
    human: status.messages.filter((m) => m.speaker === config.human).length,
    accord: at >= 0,
    roundsToAccord,
    firstRoundAccord: at >= 0 && roundsToAccord <= 1,
  };
  if (citations) {
    let checked = 0;
    let broken = 0;
    for (const m of topic.readMessages(dir, config)) {
      const r = checkCitations(m.text, config.workspace);
      checked += r.checked;
      broken += r.broken.length;
    }
    Object.assign(out, { citations: checked, brokenCitations: broken });
  }
  return out;
}

/**
 * The numbers of every topic folder (a folder with at least one message) directly under `root`. `config` is
 * one configuration for all of them, or a function that gives each topic folder its own.
 */
function folderStats(root, config, { citations = false } = {}) {
  const configFor = typeof config === 'function' ? config : () => config;
  const dirs = fs.readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => path.join(root, d.name))
    .filter((d) => topic.listMessages(d).length > 0)
    .sort();
  const topics = dirs.map((d) => topicNumbers(d, configFor(d), { citations }));
  const n = topics.length;
  const sum = (f) => topics.reduce((s, t) => s + f(t), 0);
  const byState = {};
  for (const t of topics) byState[t.state] = (byState[t.state] || 0) + 1;
  const totals = {
    topics: n,
    accords: sum((t) => (t.accord ? 1 : 0)),
    firstRoundAccords: sum((t) => (t.firstRoundAccord ? 1 : 0)),
    meanRounds: n ? sum((t) => t.rounds) / n : null,
    meanRoundsToAccord: sum((t) => (t.accord ? 1 : 0)) ? sum((t) => (t.accord ? t.roundsToAccord : 0)) / sum((t) => (t.accord ? 1 : 0)) : null,
    maxRounds: n ? Math.max(...topics.map((t) => t.rounds)) : null,
    topicsWithHuman: sum((t) => (t.human ? 1 : 0)),
    byState,
  };
  if (citations) Object.assign(totals, { citations: sum((t) => t.citations), brokenCitations: sum((t) => t.brokenCitations) });
  return { root, totals, topics };
}

module.exports = { topicNumbers, folderStats };
