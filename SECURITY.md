# Security policy

## Supported versions

Fixes go into the latest release only ([releases](https://github.com/rbritta/ai-sparring/releases)). Before reporting, check that the problem is still there in it.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub instead: on the repository's **Security** tab, choose **Report a vulnerability** ([direct link](https://github.com/rbritta/ai-sparring/security/advisories/new)).

Say which version or commit you used, what an attacker can do, and the smallest example that shows it. You will get an answer as soon as possible; once a fix is released, the advisory is published with credit to you, unless you would rather stay anonymous.

## What counts

ai-sparring runs agents on your code and saves what they answer. These are in scope:

- an agent adapter that lets an agent change a file, run a command that writes, or reach the network, against what the documentation says;
- a citation check that reads a file outside the workspace folders, through a path or a link;
- a message that makes the next agent's prompt show text as another speaker's, the human's above all;
- a path in a topic, a message or `sparring.json` that makes the runner write outside the topic folder;
- a message that rewrites or replaces another message;
- the publication guard (`scripts/check-public.mjs`) passing a file it documents that it rejects.

A `command` agent runs the program you configured, with your permissions, and a `host` agent is whoever runs it: what they do is not a vulnerability in ai-sparring. Topics hold what the agents read and answered; keep secrets out of the workspace you give them, or keep the topics private.
