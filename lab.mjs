#!/usr/bin/env node
import { open, writeFile } from 'node:fs/promises';
import { exportRun, importRun } from './src/replay.mjs';
import { parseArgs } from 'node:util';
import { availableWorkers, createLab, handoff, runWorker, transition } from './src/engine.mjs';
import { evaluate } from './src/evaluation.mjs';
import { openModelChooser } from './src/model.mjs';
import { scenarios } from './src/scenarios.mjs';

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true, options: { model: { type: 'boolean' }, checkpoint: { type: 'string' }, help: { type: 'boolean' } },
  });
  const [command, id, extra] = positionals;
  if (values.help || command === 'help' || !command) {
    console.log('node lab.mjs evaluate\nnode lab.mjs run follow-up|access|preview|resume [--model] [--checkpoint NEW_FILE]\nnode lab.mjs replay SAVED_RUN.json');
    return;
  }
  if (command === 'evaluate' && !id && !values.model) {
    const report = await evaluate();
    console.log(JSON.stringify(report, null, 2));
    if (report.passed !== report.total) process.exitCode = 1;
    return;
  }
  if (command === 'replay' && id && !extra && !values.model) {
    const input = Buffer.alloc(200001);
    const file = await open(id);
    let size = 0;
    try {
      if (!(await file.stat()).isFile()) throw new Error('Use a regular run export file.');
      while (size < input.length) {
        const { bytesRead } = await file.read(input, size, input.length - size, null);
        if (!bytesRead) break;
        size += bytesRead;
      }
    } finally { await file.close(); }
    if (size > 200000) throw new Error('Use a lab run under 200 KB.');
    const { state } = importRun(JSON.parse(input.subarray(0, size).toString('utf8')));
    console.log(JSON.stringify({ handoff: handoff(state), timeline: state.timeline }, null, 2));
    return;
  }
  const scenario = scenarios.find(item => item.id === id);
  if (command !== 'run' || !scenario || extra) throw new Error('Use --help for valid commands.');
  const choose = values.model ? openModelChooser({
    apiKey: process.env.OPENAI_API_KEY, model: process.env.HANDOFF_MODEL,
  }) : undefined;
  let state = createLab(scenario);
  const apply = command => {
    const result = transition(state, command);
    if (!result.ok) throw new Error(result.error);
    state = result.state;
  };
  if (scenario.revision) apply({ op: 'amend', work: scenario.revision });
  apply({ op: 'start', revision: state.revision });
  apply({ op: 'claim', worker: availableWorkers(state)[0] });
  const checkpoint = async () => {
    if (values.checkpoint) await writeFile(values.checkpoint, JSON.stringify(exportRun(id, state), null, 2) + '\n', { flag: 'wx' });
  };
  const advance = async budget => {
    const result = await runWorker(state, { choose, budget });
    state = result.state;
    if (!result.ok) {
      await checkpoint();
      throw new Error(result.error);
    }
  };
  if (id === 'resume') {
    await advance(2);
    apply({ op: 'tick', minutes: 5 });
    apply({ op: 'claim', worker: availableWorkers(state)[1] });
  }
  await advance();
  if (handoff(state).ready.length) apply({ op: 'handoff' });
  await checkpoint();
  console.log(JSON.stringify({ handoff: handoff(state), preparedHandoffs: state.handoffs, timeline: state.timeline }, null, 2));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});
