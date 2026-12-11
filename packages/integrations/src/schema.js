// Small JSON Schema builders the built-in integrations share. A tool's output lists the main top-level fields only: providers add
// fields over time, so extra ones are allowed and nothing is required (MCP clients check structuredContent against it).
export const output = (properties) => ({ type: 'object', properties });
export const str = { type: 'string' };
export const int = { type: 'integer' };
export const list = { type: 'array', items: { type: 'object' } };
export const nullable = { type: ['string', 'null'] };
export const count = { type: ['integer', 'null'] }; // null when the owner hides it
// A real calendar date: YYYY-MM-DD that survives a round trip (2026-02-31 does not).
export const isDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value).toJSON()?.slice(0, 10) === value;
// The object schema of a tool's input. Core adds the optional `connection` property itself.
export const object = (properties, required = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});
// A tool builder's `write` argument: true is a destructive write, 'soft' a non-destructive one, false a read. Writes default to approval 'none'.
export const accessOf = (write) =>
  write
    ? {
        access: 'write',
        approval: 'none',
        ...(write === 'soft' ? { destructive: false } : {}),
      }
    : { access: 'read' };
// Wraps a provider module's (toolId, input) parser and (toolId, input, token, fetch, account) runner as one tool's contract functions.
export const connected = (id, parse, run) => ({
  parse: (input) => parse(id, input)?.input ?? null,
  run: ({ input, token, account, fetch }) =>
    run(id, input, token, fetch, account),
});
export const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
