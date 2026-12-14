# Agent Handoff Lab

A task agent can produce a draft and still be wrong about whether work is ready. Agent Handoff Lab runs synthetic requests through scoped intake, Support or Builder routing, worker leases, draft creation, read-back, preview checks, and a reviewer handoff.

**[Download the standalone HTML](https://github.com/hadihans202-debug/agent-handoff-lab/releases/latest/download/Agent-Handoff-Lab.html)** and open it in a recent browser. The HTML runs offline and includes four scenarios, the policy and tool runner. [Download the source ZIP](https://github.com/hadihans202-debug/agent-handoff-lab/releases/latest/download/Agent-Handoff-Lab.zip).

![Ready handoff, verified work, and tool timeline](preview.png)

## Try the workflow

| Scenario | What to do |
| --- | --- |
| A follow-up expands the job | Apply the follow-up, start revision 2, claim with a Builder, run the worker, and prepare the ready handoff. The timeline shows the original Support route and the revised scope. |
| One of two accounts is blocked | Start and run the Builder, then prepare a partial handoff. Clear the fixture blocker and claim the run again to finish the other account. |
| A saved page fails visual QA | Start and run Support. The draft stops at the simulated preview check even after its read-back passes. Clear the preview fault and resume. |
| A worker stops after saving a draft | Start and claim with Builder A. Step twice, export the run, reset, then open the export. Advance five minutes and let Builder B finish the read-back. Look for one draft in the final handoff. |

The **Export run JSON** button saves the command history and a reviewer-readable snapshot. **Open saved run** replays the commands from the original fixture and derives the state again. You can also inspect the same export in the CLI.

## Run from source

Use Node.js 22 or newer. There are no runtime packages to install.

```sh
npm test
npm run evaluate
npm run build
node lab.mjs run resume --checkpoint agent-handoff-run.json
node lab.mjs replay agent-handoff-run.json
```

The evaluator runs 14 fixed scenarios and checks accept/reject behavior, account scope, lease expiry, non-duplicated drafts, and the boundary between partial and ready. It exits with code 1 if a case fails. The browser and CLI share the same engine.

### Optional model-driven tool selection

A deterministic worker is the default. Use a new path with `--checkpoint` to save completed tool steps even if the model stops. Open the checkpoint in the browser to inspect or continue the simulated run. To exercise model-driven selection, set `OPENAI_API_KEY` and `HANDOFF_MODEL` to an OpenAI model that supports function calling and run `node lab.mjs run follow-up --model`. This makes billed API requests. The request carries the available checkpoint types and their local indexes. The engine resolves the chosen index locally and checks the scope, lease, and tool order before running it. The adapter has a mocked transport test. [Function calling reference](https://developers.openai.com/api/docs/guides/function-calling)

## Design and limits

Use the [design notes](docs/DESIGN.md) for the state transitions, evidence contract, and failure experiments. The lab runs in one process or tab with a controllable clock. Its provider, read-back, and preview checks are simulated. Handoffs are local records for review.
