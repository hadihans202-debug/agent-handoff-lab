import { createLab, handoff, transition } from './engine.mjs';
import { scenarios } from './scenarios.mjs';

export function exportRun(scenarioId, state) {
  return {
    schema: 'agent-handoff-run/v1', scenario: scenarioId,
    commands: structuredClone(state.commands),
    snapshot: { ...handoff(state), timeline: structuredClone(state.timeline) },
  };
}

export function importRun(bundle) {
  const scenario = scenarios.find(item => item.id === bundle?.scenario);
  if (bundle?.schema !== 'agent-handoff-run/v1' || !scenario ||
      !Array.isArray(bundle.commands) || bundle.commands.length > 150) {
    throw new Error('Use an Agent Handoff Lab run export with up to 150 commands.');
  }
  let state = createLab(scenario);
  for (const [index, command] of bundle.commands.entries()) {
    const result = transition(state, command ?? {});
    if (!result.ok) throw new Error('Saved command ' + (index + 1) + ': ' + result.error);
    state = result.state;
  }
  return { scenario, state };
}
