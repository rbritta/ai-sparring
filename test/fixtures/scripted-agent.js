'use strict';
// A command agent for the CLI tests: it answers with the next of its scripted replies, counted by the
// messages it already has in the topic. The replies are data it reads, never code written for it.
// Usage: node scripted-agent.js <topic folder> <name> <replies.json>
const fs = require('node:fs');

const [topicDir, name, repliesFile] = process.argv.slice(2);
const replies = JSON.parse(fs.readFileSync(repliesFile, 'utf8'));
const n = fs.readdirSync(topicDir).filter((f) => f.endsWith(`-${name}.md`)).length;
process.stdin.resume();
process.stdin.on('end', () => process.stdout.write(replies[Math.min(n, replies.length - 1)]));
