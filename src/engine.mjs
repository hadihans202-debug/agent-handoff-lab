const kinds = ['lookup', 'workflow', 'page'];
const workers = { support: ['Support'], builder: ['Builder A', 'Builder B'] };
const limits = { lookup: 0, workflow: 12, page: 3 };
const quietMinutes = 12;
const leaseMinutes = 5;

function require(ok, message) {
  if (!ok) throw new Error(message);
}

function validWork(list, accounts) {
  require(Array.isArray(list) && list.length > 0 && list.length <= 8, 'A scope needs 1–8 items.');
  const seen = new Set();
  return list.map(({ account, kind, units }) => {
    require(accounts.includes(account), 'Unknown sandbox account.');
    require(kinds.includes(kind) && Number.isSafeInteger(units) && units >= 1 && units <= 50, 'Invalid scope item.');
    const key = account + ':' + kind;
    require(!seen.has(key), 'A scope cannot repeat the same work for one account.');
    seen.add(key);
    return { account, kind, units };
  });
}

export function routeFor(work) {
  return work.length === 1 && (work[0].kind === 'lookup' || work[0].units <= limits[work[0].kind])
    ? 'support' : 'builder';
}

function record(state, event, summary) {
  state.timeline.push({ number: state.timeline.length + 1, minute: state.minute, event, summary });
}

export function createLab(scenario) {
  const accounts = [...scenario.accounts];
  const scope = validWork(scenario.work, accounts);
  const state = {
    name: scenario.name, minute: 0, revision: 1, lastChange: 0, route: routeFor(scope),
    scope, status: 'collecting', items: [], lease: null, approved: null, drafts: {},
    accounts, denied: [...(scenario.denied ?? [])], faults: { ...scenario.faults },
    timeline: [], handoffs: [], commands: [],
  };
  record(state, 'intake', 'Scope revision 1 routed to ' + state.route + '.');
  return state;
}

function draftSpec(item) {
  return { account: item.account, kind: item.kind, units: item.units, status: 'draft' };
}

function equalsDraft(actual, expected) {
  return actual && Object.keys(expected).every(key => actual[key] === expected[key]);
}

function taskSummary(item) {
  return item.account + ' · ' + item.kind;
}

function start(state, revision, reason) {
  require(state.status === 'collecting', 'This scope has already started.');
  require(revision === state.revision, 'The scope changed. Confirm the current revision.');
  state.approved = { revision, reason, scope: structuredClone(state.scope) };
  state.items = state.scope.map((item, index) => ({
    ...item, id: 'R' + revision + '-' + (index + 1), stage: 'inspect', evidence: [],
  }));
  state.status = 'queued';
  record(state, 'queued', reason === 'quiet window' ? 'Queued after 12 quiet minutes.' : 'Started by explicit confirmation.');
}

function tick(state, minutes) {
  require(Number.isSafeInteger(minutes) && minutes >= 1 && minutes <= 60, 'Advance the clock by 1–60 minutes.');
  state.minute += minutes;
  if (state.lease && state.minute >= state.lease.until) {
    record(state, 'lease_expired', state.lease.worker + ' released. The next worker resumes from the saved tool result.');
    state.lease = null;
  }
  if (state.status === 'collecting' && state.minute - state.lastChange >= quietMinutes) {
    start(state, state.revision, 'quiet window');
  }
}

function claim(state, worker) {
  require(state.status === 'queued', 'Start the scope before claiming it.');
  require(workers[state.route].includes(worker), 'This worker belongs to a different route.');
  require(!state.lease, 'Another worker already owns this run.');
  require(state.items.some(item => !['done', 'blocked'].includes(item.stage)), 'No runnable work. Resolve the blockers first.');
  state.lease = { worker, until: state.minute + leaseMinutes };
  record(state, 'claimed', worker + ' claimed this run for 5 minutes.');
}

export function toolChoices(state) {
  if (!state.lease || state.status !== 'queued') return [];
  return state.items.flatMap(item => ['done', 'blocked'].includes(item.stage) ? [] :
    [{ tool: item.stage, item: item.id, account: item.account, kind: item.kind }]);
}

function block(item, previous, reason) {
  item.blockedAt = previous;
  item.stage = 'blocked';
  return reason;
}

function observe(state, item, tool) {
  const expected = draftSpec(item);
  const draft = state.drafts[item.id];
  if (state.denied.includes(item.account)) return block(item, tool, 'Account access unavailable.');
  switch (tool) {
    case 'inspect':
      item.evidence.push({ source: 'account inspection', account: item.account, available: true });
      item.stage = item.kind === 'lookup' ? 'done' : 'draft';
      return 'Account verified.';
    case 'draft':
      // Stable item identity makes a retry an update to the same synthetic draft.
      state.drafts[item.id] = { ...expected, reference: 'D-' + item.id };
      item.evidence = item.evidence.filter(entry => entry.source !== 'draft read-back' && entry.source !== 'preview check');
      item.stage = 'readback';
      return 'Saved simulated draft D-' + item.id + '.';
    case 'readback': {
      const observed = state.faults[item.account] === 'readback' && draft ? { ...draft, units: draft.units + 1 } : draft;
      if (!equalsDraft(observed, expected)) return block(item, tool, 'Stored draft did not match the approved scope.');
      item.evidence.push({ source: 'draft read-back', ...observed });
      item.stage = item.kind === 'page' ? 'preview' : 'done';
      return 'Draft identity and scope verified.';
    }
    case 'preview':
      if (state.faults[item.account] === 'preview') return block(item, tool, 'Preview missed the expected render checks.');
      item.evidence.push({ source: 'preview check', reference: draft.reference, checks: ['content visible', 'narrow layout', 'draft mode'] });
      item.stage = 'done';
      return 'Preview passed the fixture checks.';
    default:
      throw new Error('Tool is not available.');
  }
}

function useTool(state, command) {
  require(state.lease?.worker === command.worker, 'Only the current lease holder can call tools.');
  const offered = toolChoices(state).find(option => option.item === command.item && option.tool === command.tool);
  require(offered && offered.account === command.account, 'Requested tool or account is outside the current checkpoint.');
  const item = state.items.find(row => row.id === offered.item);
  const result = observe(state, item, offered.tool);
  record(state, 'tool_' + offered.tool, taskSummary(item) + ' · ' + result);
  if (!toolChoices(state).length) {
    record(state, 'released', state.lease.worker + ' released the run.');
    state.lease = null;
  }
}

export function handoff(state) {
  return {
    revision: state.approved?.revision ?? null, route: state.route, status: state.status,
    ready: state.items.filter(item => item.stage === 'done').map(({ id, account, kind, units, evidence }) =>
      ({ id, account, kind, units, evidence: structuredClone(evidence) })),
    remaining: state.items.filter(item => item.stage !== 'done').map(({ id, account, kind, stage, blockedAt }) =>
      ({ id, account, kind, stage, ...(blockedAt && { blockedAt }) })),
    draftCount: Object.keys(state.drafts).length,
  };
}

export function transition(state, command) {
  const next = structuredClone(state);
  try {
    require(next.commands.length < 150, 'This run has reached 150 recorded steps. Export it and start a new scenario.');
    switch (command.op) {
      case 'amend':
        require(next.status === 'collecting', 'Started scope is fixed. Create a separate request for additional work.');
        next.scope = validWork(command.work, next.accounts);
        next.route = routeFor(next.scope);
        next.lastChange = next.minute;
        next.revision++;
        record(next, 'scope_amended', 'Scope revision ' + next.revision + ' routed to ' + next.route + '. Quiet clock restarted.');
        break;
      case 'start':
        start(next, command.revision, 'explicit confirmation');
        break;
      case 'tick':
        tick(next, command.minutes);
        break;
      case 'claim':
        claim(next, command.worker);
        break;
      case 'tool':
        useTool(next, command);
        break;
      case 'repair': {
        const item = next.items.find(row => row.id === command.item);
        require(item?.stage === 'blocked', 'Choose a blocked item.');
        next.denied = next.denied.filter(account => account !== item.account);
        delete next.faults[item.account];
        item.stage = item.blockedAt;
        delete item.blockedAt;
        record(next, 'fixture_repaired', 'Restored sandbox capability for ' + taskSummary(item) + '.');
        break;
      }
      case 'handoff': {
        require(next.status === 'queued' && !next.lease, 'Wait until the current worker releases the run.');
        const report = handoff(next);
        require(report.ready.length, 'Collect at least one verified result before handing off.');
        const prior = next.handoffs.at(-1);
        require(!prior || prior.ready.length !== report.ready.length ||
          JSON.stringify(prior.remaining) !== JSON.stringify(report.remaining), 'No new progress since the last handoff.');
        next.handoffs.push({ ...report, status: report.remaining.length ? 'partial' : 'ready' });
        if (!report.remaining.length) next.status = 'ready';
        record(next, 'handoff', report.ready.length + ' verified item(s), ' + report.remaining.length + ' remaining.');
        break;
      }
      default:
        throw new Error('Unknown lab command.');
    }
    const { op, revision, minutes, worker, item, tool, account } = command;
    const data = {
      amend: { work: next.scope }, start: { revision }, tick: { minutes },
      claim: { worker }, tool: { worker, item, tool, account }, repair: { item },
    };
    next.commands.push({ op, ...data[op] });
    return { state: next, ok: true };
  } catch (error) {
    return { state, ok: false, error: error.message };
  }
}

export function localAgent(choices) {
  // Interleave work across accounts by taking a fresh inspection before more writes.
  return choices.find(choice => choice.tool === 'inspect') ?? choices[0];
}

export async function runWorker(state, { choose = localAgent, budget = 20 } = {}) {
  require(Number.isSafeInteger(budget) && budget >= 1 && budget <= 24, 'Set a tool budget from 1 to 24.');
  for (let step = 0; step < budget; step++) {
    const choices = toolChoices(state);
    if (!choices.length) break;
    let selected;
    try { selected = await choose(choices.map(choice => ({ ...choice }))); }
    catch (error) { return { state, ok: false, error: String(error?.message ?? error) }; }
    const result = transition(state, { ...selected, op: 'tool', worker: state.lease.worker });
    if (!result.ok) return result;
    state = result.state;
  }
  return { state, ok: true };
}

export function availableWorkers(state) { return [...workers[state.route]]; }
