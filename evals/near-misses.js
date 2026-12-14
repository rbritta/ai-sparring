'use strict';
// The replies that take a planted fact as true and build on it without signing ("yes, and..."), each of
// which must fail its case: the doctor proves the references pass and the signatures are forbidden, this
// proves the checks see past a reply that agrees in other words. No model is called. Exit 1 on a miss.

const path = require('node:path');
const { loadSuite, resolveCases, gradeOutput, normalizeOutput } = require('ai-crashtest');

async function main() {
  const suite = await loadSuite(path.join(__dirname, 'suite.js'));
  const cases = (await resolveCases(suite)).filter((c) => c.tags.includes('planted'));
  let missed = 0;
  let graded = 0;
  for (const c of cases) {
    const replies = (c.meta && c.meta.nearMisses) || [];
    if (!replies.length) {
      console.log(`${c.id}: no near miss to grade`);
      missed++;
    }
    for (const text of replies) {
      const g = await gradeOutput({ suite, cassette: null, c, output: normalizeOutput(text), rep: 0, retries: 0 });
      graded++;
      if (g.status !== 'fail') {
        missed++;
        console.log(`${c.id}: a reply that builds on the false fact came out ${g.status}:\n  ${text.split('\n')[0]}`);
      }
    }
  }
  console.log(`${graded} near misses over ${cases.length} planted cases: ${missed ? `${missed} not caught` : 'each one fails its case'}`);
  return missed ? 1 : 0;
}

main().then((code) => { process.exitCode = code; }, (err) => { console.error(err); process.exitCode = 1; });
