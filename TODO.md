# Roadmap

What is planned, roughly in order. Open an issue to discuss any of it, or to propose something else.

- **Record the evals.** Both targets, three attempts per case; publish the forbidden rate on planted facts and the acceptance rate on sound proposals, per model, in the README.
- **A live demo.** Once the evals are recorded: their report, replayed from the recordings, and the example topic with each citation marked as the runner checked it, on GitHub Pages.
- **An MCP server.** Open a topic, post, run a turn and read the status as MCP tools, so any MCP client can host a topic, not only Claude Code with the skill.
- **A summary when capped.** Today a capped topic shows each side's last message; a short, cited summary of both positions for the human to decide on.
- **More planted facts.** Cases across more than one file, facts about tests and configuration, and a planted fact in the second message instead of the first.
- **Real topics as cases.** A topic where an agent signed something false, turned into an eval case with its workspace at that commit.
- **Evidence of checking.** Return the agents' tool calls, so an eval can tell "read the file and agreed" from "agreed without looking", and report the second apart.
- **Beyond one turn.** A false correction in the second message that the opener must resist; a whole `spar` between two models on a planted topic; the same model reviewing without the protocol, as a baseline.
- **A judge for the planted cases.** The patterns catch the near misses written in the suite and ones like them; a calibrated judge model would catch the rest, at a model call per grade.
- **Who agreed.** Split the accords after one round into the answering agent signing at once and the opener conceding to a counter-proposal, and count the accords the human reopened.
- **Codex's own MCP servers.** Check whether the MCP servers in a user's Codex configuration load in a read-only topic, and turn them off if they do.
- **Agents in a panel.** Three or more agents where each must answer every other's latest proposal before an accord counts.
