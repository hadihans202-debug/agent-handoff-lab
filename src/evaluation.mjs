import { availableWorkers, createLab, handoff, runWorker, toolChoices, transition } from './engine.mjs';
import { scenarios } from './scenarios.mjs';

const [followUp, access, preview, resume] = scenarios;
const fresh = scenario => createLab(scenario);
const send = (state, command) => {
  const result = transition(state, command);
  if (!result.ok) throw new Error(result.error);
  return result.state;
};
const start = state => send(state, { op: 'start', revision: state.revision });
const worker = state => send(state, { op: 'claim', worker: availableWorkers(state)[0] });
const complete = async state => {
  const result = await runWorker(worker(state));
  if (!result.ok) throw new Error(result.error);
  return result.state;
};

const checks = [
  ['Small workflow routes to Support', () => fresh(followUp).route === 'support'],
  ['A follow-up keeps the original intake and switches to Builder', () => {
    const amended = send(fresh(followUp), { op: 'amend', work: followUp.revision });
    return amended.revision === 2 && amended.route === 'builder' && amended.timeline[0].event === 'intake';
  }],
  ['Old confirmation is rejected after a scope change', () => {
    const amended = send(fresh(followUp), { op: 'amend', work: followUp.revision });
    return !transition(amended, { op: 'start', revision: 1 }).ok && amended.status === 'collecting';
  }],
  ['A follow-up restarts the quiet timer', () => {
    let state = send(fresh(followUp), { op: 'tick', minutes: 10 });
    state = send(state, { op: 'amend', work: followUp.revision });
    state = send(state, { op: 'tick', minutes: 11 });
    return state.status === 'collecting' &&
      send(state, { op: 'tick', minutes: 1 }).approved.revision === 2;
  }],
  ['Queued scope cannot be silently expanded', () => {
    const state = start(fresh(followUp));
    return !transition(state, { op: 'amend', work: followUp.revision }).ok && state.items.length === 1;
  }],
  ['A second worker cannot claim a live lease', () => {
    const state = worker(start(fresh(resume)));
    return !transition(state, { op: 'claim', worker: 'Builder B' }).ok;
  }],
  ['A tool cannot target another account', () => {
    const state = worker(start(fresh(followUp)));
    const attempt = transition(state, { op: 'tool', tool: 'inspect', worker: 'Support', item: 'R1-1', account: 'Orchard' });
    return !attempt.ok && !Object.keys(attempt.state.drafts).length;
  }],
  ['Workers cannot skip checkpoints', () => {
    const state = worker(start(fresh(followUp)));
    const attempt = transition(state, { op: 'tool', tool: 'draft', worker: 'Support', item: 'R1-1', account: 'Harbor' });
    return !attempt.ok && toolChoices(attempt.state)[0].tool === 'inspect';
  }],
  ['A partial handoff names verified and blocked items', async () => {
    const state = send(await complete(start(fresh(access))), { op: 'handoff' });
    return state.status === 'queued' && state.handoffs[0].status === 'partial' &&
      state.handoffs[0].ready[0].account === 'Harbor' && state.handoffs[0].remaining[0].account === 'Orchard';
  }],
  ['A blocked account stays untouched', async () => {
    const state = await complete(start(fresh(access)));
    return Object.keys(state.drafts).length === 1 && state.drafts['R1-1'].account === 'Harbor';
  }],
  ['A failed preview prevents a ready handoff', async () => {
    const state = await complete(start(fresh(preview)));
    return state.items[0].blockedAt === 'preview' && !transition(state, { op: 'handoff' }).ok;
  }],
  ['Mismatched read-back prevents a ready handoff', async () => {
    const state = await complete(start(fresh({ ...resume, faults: { Harbor: 'readback' } })));
    return state.items[0].blockedAt === 'readback' && handoff(state).ready.length === 0;
  }],
  ['An expired worker is fenced and the replacement avoids a duplicate draft', async () => {
    let state = worker(start(fresh(resume)));
    state = (await runWorker(state, { budget: 2 })).state;
    state = send(state, { op: 'tick', minutes: 5 });
    state = send(state, { op: 'claim', worker: 'Builder B' });
    const rejected = transition(state, { op: 'tool', ...toolChoices(state)[0], worker: 'Builder A' });
    state = (await runWorker(state)).state;
    return !rejected.ok && Object.keys(state.drafts).length === 1 && state.items[0].stage === 'done';
  }],
  ['Clearing a blocker resumes from the failed preview', async () => {
    let state = await complete(start(fresh(preview)));
    state = send(state, { op: 'repair', item: 'R1-1' });
    state = send(await complete(state), { op: 'handoff' });
    return state.status === 'ready' && state.timeline.filter(entry => entry.event === 'tool_draft').length === 1;
  }],
];

export async function evaluate() {
  const results = [];
  for (const [name, check] of checks) {
    try { results.push({ name, pass: Boolean(await check()) }); }
    catch (error) { results.push({ name, pass: false, error: error.message }); }
  }
  return { total: results.length, passed: results.filter(item => item.pass).length, results };
}
