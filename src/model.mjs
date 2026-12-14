export function openModelChooser({ apiKey, model, transport = fetch }) {
  if (!apiKey || !model) throw new Error('Set OPENAI_API_KEY and HANDOFF_MODEL for the optional model runner.');
  return async choices => {
    const result = await transport('https://api.openai.com/v1/responses', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        model, store: false, max_output_tokens: 500, parallel_tool_calls: false,
        instructions: 'Select one offered synthetic tool checkpoint. Prefer inspecting new items before drafting. Use the provided index.',
        input: JSON.stringify(choices.map(({ tool, kind }, index) => ({ index, tool, kind }))),
        tools: [{
          type: 'function', name: 'select_checkpoint', description: 'Choose one checkpoint from the current offers.',
          strict: true, parameters: {
            type: 'object', properties: { index: { type: 'integer' } },
            required: ['index'], additionalProperties: false,
          },
        }],
        tool_choice: { type: 'function', name: 'select_checkpoint' },
      }),
    });
    if (!result.ok) throw new Error('Model request failed with HTTP ' + result.status + '.');
    const response = await result.json();
    const calls = response.output?.filter(item => item.type === 'function_call');
    if (response.status !== 'completed' || calls?.length !== 1 || calls[0].name !== 'select_checkpoint') {
      throw new Error('The model did not return exactly one checkpoint selection.');
    }
    const args = JSON.parse(calls[0].arguments);
    if (!args || Object.keys(args).length !== 1 || !Number.isSafeInteger(args.index) ||
        args.index < 0 || args.index >= choices.length) {
      throw new Error('The model selected an unavailable checkpoint.');
    }
    return choices[args.index];
  };
}
