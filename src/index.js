'use strict';

const { loadConfig, template, CONFIG_FILE } = require('./config');
const { agents, createAgents, importInstalled } = require('./agents');
const { runTurn, spar, post, topicStatus, nextAgent } = require('./runner');
const { checkCitations, findCitations } = require('./citations');
const { readEnding, hasQuestions } = require('./markers');
const { renderProtocol } = require('./protocol');
const { buildPrompt } = require('./prompt');
const { listMessages, readMessages } = require('./topic');
const { folderStats, topicNumbers } = require('./stats');
const { ConfigError } = require('./util');

module.exports = {
  loadConfig,
  configTemplate: template,
  CONFIG_FILE,
  agents,
  createAgents,
  importInstalled,
  runTurn,
  spar,
  topicStatus,
  nextAgent,
  checkCitations,
  findCitations,
  readEnding,
  hasQuestions,
  renderProtocol,
  buildPrompt,
  listMessages,
  readMessages,
  post,
  folderStats,
  topicNumbers,
  ConfigError,
};
