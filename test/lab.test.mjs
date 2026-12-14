import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate } from '../src/evaluation.mjs';
import { createLab, runWorker, transition } from '../src/engine.mjs';
import { exportRun, importRun } from '../src/replay.mjs';
import { scenarios } from '../src/scenarios.mjs';
import { openModelChooser } from '../src/model.mjs';

test('replays every named operational evaluation', async () => {
  const result = await evaluate();
  assert.equal(result.total, 14);
  assert.deepEqual(result.results.filter(item => !item.pass), []);
});

test('rejected transitions leave the original session intact', () => {
  const state = createLab(scenarios[0]);
  const before = structuredClone(state);
  const rejected = transition(state, { op: 'amend', work: [{account: 'Other', kind: 'workflow', units: 1}] });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.state, state);
  assert.deepEqual(state, before);
});

test('the simulated worker still rejects an invented tool selection from a planner', async () => {
  const start = transition(createLab(scenarios[0]), { op: 'start', revision: 1 }).state;
  const state = transition(start, { op: 'claim', worker: 'Support' }).state;
  const result = await runWorker(state, { choose: choices => ({ ...choices[0], tool: 'publish' }) });
  assert.equal(result.ok, false);
  assert.equal(result.state.items[0].stage, 'inspect');
  assert.deepEqual(result.state.drafts, {});
});

test('the optional model sees checkpoint types and indexes and must return a valid choice', async () => {
  const choices = [
    { index: 0, tool: 'inspect', kind: 'page', account: 'private-fixture', item: 'R1-1' },
    { index: 1, tool: 'preview', kind: 'page', account: 'private-fixture', item: 'R1-2' },
  ];
  let index = 1;
  const configure = openModelChooser({
    apiKey: 'mock', model: 'mock',
    transport: async (url, request) => {
      assert.match(url, /\/v1\/responses$/);
      const data = JSON.parse(request.body);
      assert.deepEqual(JSON.parse(data.input), [
        { index: 0, tool: 'inspect', kind: 'page' }, { index: 1, tool: 'preview', kind: 'page' },
      ]);
      assert.equal(data.store, false);
      assert.equal(data.parallel_tool_calls, false);
      return { ok: true, json: async () => ({
        status: 'completed', output: [
          { type: 'function_call', name: 'select_checkpoint', arguments: JSON.stringify({ index }) },
        ],
      }) };
    },
  });
  assert.equal(await configure(choices), choices[1]);
  index = 200;
  await assert.rejects(configure(choices), /unavailable checkpoint/);
});


test('an interrupted browser export rebuilds checkpoints from commands, not the snapshot', async () => {
  const start = transition(createLab(scenarios[3]), { op: 'start', revision: 1 }).state;
  const claimed = transition(start, { op: 'claim', worker: 'Builder A' }).state;
  const saved = (await runWorker(claimed, { budget: 2 })).state;
  const artifact = exportRun('resume', saved);
  artifact.snapshot.status = 'ready';
  const { state } = importRun(artifact);
  assert.equal(state.status, 'queued');
  assert.equal(state.items[0].stage, 'readback');
  assert.equal(Object.keys(state.drafts).length, 1);
  artifact.commands.push({ op: 'tool', worker: 'Builder B', tool: 'readback', item: 'R1-1', account: 'Harbor' });
  assert.throws(() => importRun(artifact), /Saved command 5: Only the current lease holder/);
});
