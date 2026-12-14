import { availableWorkers, createLab, handoff, localAgent, runWorker, toolChoices, transition } from '../src/engine.mjs';
import { importRun, exportRun } from '../src/replay.mjs';
import { scenarios } from '../src/scenarios.mjs';

const $ = selector => document.querySelector(selector);
const clean = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[character]);
const pretty = value => JSON.stringify(value, null, 2);
const dropdown = $('#scenario');
let scenario, state, busy = false;

const labels = {
  inspect: 'Inspect account', draft: 'Save draft', readback: 'Read stored draft',
  preview: 'Check preview', blocked: 'Blocked', done: 'Verified',
};

function button(action, label, extra = '', style = '') {
  return '<button class="' + style + '" data-action="' + action + '" ' + extra + '>' + clean(label) + '</button>';
}

function render() {
  const result = handoff(state);
  const metrics = [['Route', state.route], ['State', state.status], ['Scope revision', state.revision], ['Clock', state.minute + ' min']];
  $('#metrics').innerHTML = metrics.map(([label, value]) =>
    '<div class="metric"><small>' + label + '</small><strong>' + clean(value) + '</strong></div>').join('');

  const controls = [];
  if (state.status === 'collecting') {
    if (scenario.revision && state.revision === 1) controls.push(button('amend', 'Apply follow-up'));
    controls.push(button('start', 'Start revision ' + state.revision, '', 'primary'));
    controls.push(button('tick', 'Advance 12 minutes', 'data-minutes="12"'));
  } else if (state.lease) {
    controls.push(button('step', 'Step worker'), button('run', 'Run worker', '', 'primary'));
    controls.push(button('tick', 'Advance 5 minutes', 'data-minutes="5"'));
  } else if (state.status === 'queued') {
    if (state.items.some(item => !['done', 'blocked'].includes(item.stage))) {
      controls.push(...availableWorkers(state).map(worker => button('claim', 'Claim with ' + worker,
        'data-worker="' + clean(worker) + '"')));
    }
    if (result.ready.length) controls.push(button('handoff', result.remaining.length ? 'Prepare partial handoff' : 'Prepare ready handoff', '', 'primary'));
  }
  const lease = state.lease ? clean(state.lease.worker) + ' holds the run until minute ' + state.lease.until : 'No worker holds this run';
  $('#controls').innerHTML = '<p class="hint">' + lease + '.</p><div class="buttons">' + controls.join('') + '</div>' +
    (state.status === 'collecting' ? '<p>Start now or wait for 12 quiet minutes. A change restarts the clock.</p>' :
      '<p>Each tool call uses the frozen scope and the current worker lease.</p>');

  const work = state.items.length ? state.items : state.scope;
  $('#work').innerHTML = work.map(item => {
    const heading = clean(item.account) + ' · ' + clean(item.kind) + ' · ' + clean(item.units) + ' unit(s)';
    const evidence = item.evidence?.length ? '<details><summary>Evidence (' + item.evidence.length + ')</summary><pre>' +
      clean(pretty(item.evidence)) + '</pre></details>' : '';
    const repair = item.stage === 'blocked' ? '<div class="hint blocked">Stopped at ' + clean(labels[item.blockedAt]) + '</div>' +
      button('repair', 'Clear fixture blocker', 'data-item="' + clean(item.id) + '"') : '';
    return '<article class="item"><div class="summary"><h3>' + heading + '</h3><span class="tag">' +
      clean(labels[item.stage] ?? 'Scope only') + '</span></div>' + repair + evidence + '</article>';
  }).join('');

  const last = state.handoffs.at(-1);
  $('#handoff').innerHTML = last ? '<h3>' + (last.status === 'ready' ? 'Ready for review' : 'Partial progress') +
    '</h3><p>' + last.ready.length + ' verified · ' + last.remaining.length + ' remaining · ' + last.draftCount + ' draft(s)</p>' +
    '<details><summary>Show handoff JSON</summary><pre>' + clean(pretty(last)) + '</pre></details>' :
    '<p>Prepare a handoff when a worker releases the run and at least one result is verified.</p>';

  $('#timeline').innerHTML = [...state.timeline].reverse().map(entry =>
    '<li class="timeline-entry"><time>Minute ' + entry.minute + '</time><p>' + clean(entry.summary) + '</p></li>').join('');
}

function message(value, error = false) {
  $('#status').textContent = value;
  $('#status').classList.toggle('error', error);
}

function reset() {
  scenario = scenarios.find(item => item.id === dropdown.value);
  state = createLab(scenario);
  $('#guide').textContent = scenario.guide;
  message('');
  render();
}

function send(command) {
  const result = transition(state, command);
  if (!result.ok) return message(result.error, true);
  state = result.state;
  message(state.timeline.at(-1).summary);
  render();
}

document.querySelector('.layout').onclick = async event => {
  const target = event.target.closest('button[data-action]');
  if (!target || busy) return;
  const { action, worker, minutes, item } = target.dataset;
  if (action === 'run' || action === 'step') {
    const choices = toolChoices(state);
    if (!choices.length) return;
    busy = true;
    dropdown.disabled = $('#reset').disabled = true;
    try {
      const result = await runWorker(state, { choose: localAgent, budget: action === 'step' ? 1 : 24 });
      state = result.state;
      message(result.error ?? state.timeline.at(-1).summary, !result.ok);
      render();
    } finally {
      busy = dropdown.disabled = $('#reset').disabled = false;
    }
    return;
  }
  const commands = {
    amend: { work: scenario.revision }, start: { revision: state.revision },
    tick: { minutes: Number(minutes) }, claim: { worker }, repair: { item },
  };
  send({ op: action, ...commands[action] });
};

dropdown.innerHTML = scenarios.map(item => '<option value="' + item.id + '">' + clean(item.name) + '</option>').join('');
dropdown.onchange = reset;
$('#reset').onclick = reset;
$('#download').onclick = () => {
  const link = document.createElement('a');
  link.download = 'agent-handoff-run.json';
  link.href = URL.createObjectURL(new Blob([pretty(exportRun(scenario.id, state)) + '\n'], { type: 'application/json' }));
  link.click();
  const url = link.href;
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
reset();


$('#open-run').onclick = () => $('#import').click();
$('#import').onchange = async event => {
  const input = event.currentTarget;
  const file = input.files[0];
  input.value = '';
  if (!file || busy) return;
  if (file.size > 200000) return message('Open a lab run under 200 KB.', true);
  busy = dropdown.disabled = $('#reset').disabled = true;
  try {
    const restored = importRun(JSON.parse(await file.text()));
    scenario = restored.scenario;
    dropdown.value = scenario.id;
    $('#guide').textContent = scenario.guide;
    state = restored.state;
    message('Restored ' + state.commands.length + ' recorded commands.');
    render();
  } catch (error) {
    message(error.message, true);
  } finally {
    busy = dropdown.disabled = $('#reset').disabled = false;
  }
};
