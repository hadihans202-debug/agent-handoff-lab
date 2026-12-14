export const scenarios = [
  {
    id: 'follow-up', name: 'A follow-up expands the job', accounts: ['Harbor', 'Orchard'],
    work: [{ account: 'Harbor', kind: 'workflow', units: 4 }],
    revision: [{ account: 'Harbor', kind: 'workflow', units: 4 }, { account: 'Orchard', kind: 'page', units: 2 }],
    guide: 'Apply the follow-up, then confirm the latest scope. Watch the request move from Support to the Builder while keeping its history.',
  },
  {
    id: 'access', name: 'One of two accounts is blocked', accounts: ['Harbor', 'Orchard'],
    work: [{ account: 'Harbor', kind: 'workflow', units: 6 }, { account: 'Orchard', kind: 'page', units: 2 }],
    denied: ['Orchard'],
    guide: 'Run the Builder, prepare a partial handoff, then clear the simulated access issue and resume the remaining item.',
  },
  {
    id: 'preview', name: 'A saved page fails visual QA', accounts: ['Harbor', 'Orchard'],
    work: [{ account: 'Harbor', kind: 'page', units: 2 }], faults: { Harbor: 'preview' },
    guide: 'Run Support. A saved draft and a matching read-back are only two checkpoints. Clear the preview fault to finish QA.',
  },
  {
    id: 'resume', name: 'A worker stops after saving a draft', accounts: ['Harbor', 'Orchard'],
    work: [{ account: 'Harbor', kind: 'workflow', units: 15 }],
    guide: 'Use Step worker twice to inspect and save. Advance five minutes, then claim the same run with the other Builder.',
  },
];
