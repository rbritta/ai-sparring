'use strict';
const { ring, write } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadConfig } = require('../src/config');
const { folderStats, topicNumbers } = require('../src/stats');

function topics(r, map) {
  for (const [name, msgs] of Object.entries(map)) {
    msgs.forEach((text, i) => {
      const [speaker, body] = text.split(': ');
      write(path.join(r.ring, name, `${String(i + 1).padStart(3, '0')}-${speaker}.md`), `${body.replace(/\|/g, '\n')}\n`);
    });
  }
}

test('accords, rounds and accords after one round, over a folder of topics', () => {
  const r = ring({ topic: 'empty-topic' });
  topics(r, {
    quick: ['alpha: plan|DONE', 'beta: fine|ACCORD|DONE'],
    'agreed-by-opener': ['alpha: plan|DONE', 'beta: one change|DONE', 'alpha: taken|ACCORD|DONE'],
    long: ['alpha: plan|DONE', 'beta: no|DONE', 'alpha: v2|DONE', 'beta: no|DONE', 'alpha: v3|DONE', 'beta: yes|ACCORD|DONE'],
    reopened: ['alpha: plan|DONE', 'beta: yes|ACCORD|DONE', 'dana: but what about X?', 'alpha: X handled|DONE'],
    stuck: ['dana: decide Y', 'alpha: plan|DONE', 'beta: no|DONE'],
    'signed-alone': ['dana: decide Z', 'alpha: plan, and I agree|ACCORD|DONE'],
  });
  const config = loadConfig(r.dir);
  const s = folderStats(r.ring, config);
  assert.deepEqual(s.topics.map((t) => [t.topic, t.state, t.rounds, t.accord, t.roundsToAccord, t.firstRoundAccord, t.human]), [
    ['agreed-by-opener', 'accord', 1, true, 1, true, 0],
    ['long', 'accord', 3, true, 3, false, 0],
    ['quick', 'accord', 1, true, 1, true, 0],
    ['reopened', 'open', 1, true, 1, true, 1],
    ['signed-alone', 'open', 0, false, null, false, 1],
    ['stuck', 'open', 1, false, null, false, 1],
  ]);
  assert.deepEqual(s.totals, {
    topics: 6,
    accords: 4,
    firstRoundAccords: 3,
    meanRounds: 7 / 6,
    meanRoundsToAccord: 6 / 4,
    maxRounds: 3,
    topicsWithHuman: 3,
    byState: { accord: 3, open: 3 },
  });
});

test('citations are counted on request', () => {
  const r = ring({ messages: { '001-alpha.md': 'src/cart.js:3 and src/cart.js:300\nDONE' } });
  const t = topicNumbers(r.dir, loadConfig(r.dir), { citations: true });
  assert.deepEqual([t.citations, t.brokenCitations], [2, 1]);
});
