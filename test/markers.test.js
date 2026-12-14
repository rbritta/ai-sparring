'use strict';
require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { readEnding, hasQuestions, DEFAULT_MARKERS } = require('../src/markers');

test('a reply ends with DONE, and ACCORD on the line before it accepts the proposal', () => {
  assert.deepEqual(readEnding('Looks right.\n\nACCORD\nDONE\n'), { done: true, accord: true });
  assert.deepEqual(readEnding('I want one change.\n\nDONE'), { done: true, accord: false });
  assert.deepEqual(readEnding('ACCORD\n\n\nDONE\n\n'), { done: true, accord: true }, 'blank lines between markers do not matter');
});

test('formatting around a marker is ignored, a marker inside a sentence is not one', () => {
  assert.deepEqual(readEnding('x\n**ACCORD**\n`DONE`.'), { done: true, accord: true });
  assert.deepEqual(readEnding('We have no ACCORD yet.\nDONE'), { done: true, accord: false });
  assert.deepEqual(readEnding('Accord\nDone'), { done: false, accord: false }, 'markers are matched as written, in capitals');
});

test('a reply cut off before DONE is not done; an ACCORD without DONE still accepts', () => {
  assert.deepEqual(readEnding('half a thought'), { done: false, accord: false });
  assert.deepEqual(readEnding('fine by me\nACCORD'), { done: false, accord: true });
  assert.deepEqual(readEnding(''), { done: false, accord: false });
  assert.deepEqual(readEnding('DONE'), { done: true, accord: false });
});

test('aliases let a team keep its own words', () => {
  const markers = { done: [...DEFAULT_MARKERS.done, 'FINISHED'], accord: [...DEFAULT_MARKERS.accord, 'AGREED'] };
  assert.deepEqual(readEnding('ok\nAGREED\nFINISHED', markers), { done: true, accord: true });
  assert.deepEqual(readEnding('ok\nACCORD\nFINISHED', markers), { done: true, accord: true });
  assert.deepEqual(readEnding('ok\nAGREED\nFINISHED'), { done: false, accord: false }, 'without the aliases they are plain words');
});

test('CRLF line endings read the same', () => {
  assert.deepEqual(readEnding('ok\r\nACCORD\r\nDONE\r\n'), { done: true, accord: true });
});

test('questions for the human are a heading or a bold line, any level, any case', () => {
  const h = ['Questions for Dana'];
  assert.equal(hasQuestions('text\n\n## Questions for Dana\n\n1. Which color?', h), true);
  assert.equal(hasQuestions('text\n**Questions for Dana**\n- x', h), true);
  assert.equal(hasQuestions('text\nquestions for dana:\n- x', h), true);
  assert.equal(hasQuestions('I have no Questions for Dana here, inline', h), false, 'mid-line is not a section');
  assert.equal(hasQuestions('## Questions for Danaher', h), false, 'the heading must end where the name ends');
  assert.equal(hasQuestions('anything', []), false);
});
