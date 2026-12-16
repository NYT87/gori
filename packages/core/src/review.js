import { runnerOf } from './catalog.js';
import { parseConnected } from './run.js';

// The summary a person reads above a held write's exact input (a tool's optional `review`). Every part of it is untrusted text, so the result
// is checked and bounded here; a tool that throws, returns the wrong shape or cannot parse the stored input yields no summary, and the
// screens show the input alone. Never throws: it must not block opening, approving or denying.
export const REVIEW_MAX_ROWS = 64;
export const REVIEW_MAX_LABEL = 80;
export const REVIEW_MAX_VALUE = 2000;
export const REVIEW_CUT = '… [cut]';

const text = (value, max) => typeof value === 'string' && value.length <= max;

// Returns [{ label: { en, ko }, value }] or undefined. `rawInput` is the stored input, with `connection` when the tool is connected.
export function reviewOf(toolId, rawInput, log = console.error) {
  const review = runnerOf(toolId)?.review;
  if (!review) return undefined;
  try {
    const parsed = parseConnected(toolId, rawInput);
    if (!parsed) throw new TypeError('input does not parse');
    const rows = review(parsed.input);
    // An async review is malformed; its rejection must not go unhandled, which would end the Node process.
    if (rows instanceof Promise) rows.catch(() => {});
    if (
      !Array.isArray(rows) ||
      rows.length === 0 ||
      rows.length > REVIEW_MAX_ROWS ||
      !rows.every(
        (row) =>
          row !== null &&
          typeof row === 'object' &&
          row.label !== null &&
          typeof row.label === 'object' &&
          text(row.label.en, REVIEW_MAX_LABEL) &&
          text(row.label.ko, REVIEW_MAX_LABEL) &&
          row.label.en &&
          row.label.ko &&
          typeof row.value === 'string',
      )
    )
      throw new TypeError('malformed review');
    return rows.map(({ label, value }) => ({
      label: { en: label.en, ko: label.ko },
      value:
        value.length > REVIEW_MAX_VALUE
          ? value.slice(0, REVIEW_MAX_VALUE - REVIEW_CUT.length) + REVIEW_CUT
          : value,
    }));
  } catch (error) {
    log(
      `approval_review_failed tool=${toolId} error=${error?.name ?? 'Error'}`,
    );
    return undefined;
  }
}
