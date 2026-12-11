// Korean law (법제처, law.go.kr): the Ministry of Government Legislation's public MCP server, which needs no key. Each tool
// forwards to its tools/call with core's MCP client (the one custom MCP servers use). The tool list is a static snapshot
// (tools.js, taken from tools/list on 2026-12-11) so the catalog never depends on the network; when 법제처 changes a tool,
// refresh the snapshot. Replies are data: the server's error text is never forwarded, only stable codes.
import { callRemoteTool, McpServerError } from '@gorihq/core/mcp-client';
import { list, output } from '../schema.js';
import snapshot from './tools.js';

// Exactly as written, lowercase: the guide says /MCP times out.
const SERVER = { url: 'https://www.law.go.kr/lawmcp', auth: 'none' };
const DISCLAIMER =
  '※ 법적 조언이 아니며 최근 개정이 반영되지 않았을 수 있습니다. Not legal advice; recent amendments may not be reflected.';

// English title and summary of each tool (core asks for one English sentence); the Korean description is 법제처's own.
const TEXT = {
  search_law_name: [
    'Search laws by name',
    'Search Korean laws by name, keyword or official abbreviation.',
  ],
  search_law_text: [
    'Search law text',
    'List the laws whose article text contains a keyword.',
  ],
  search_situation: [
    'Search by situation',
    'Find the articles relevant to a situation described in natural language.',
  ],
  get_article_list: [
    'Law info and article list',
    "Get a law's basic information and its table of contents of articles.",
  ],
  get_law_info: [
    'Law info',
    "Get a law's information card: name, ID, ministry and the version now in force.",
  ],
  get_article: [
    'Get an article',
    'Get the full text of one article of a law, with its paragraphs and items.',
  ],
  get_law_as_of_date: [
    'Law as of a date',
    'Get the text of an article as it stood on a given past or future date.',
  ],
  get_upcoming_changes: [
    'Upcoming changes',
    'List promulgated amendments of a law that are not yet in force.',
  ],
  compare_law_versions: [
    'Compare law versions',
    'Show which articles changed between two versions of a law.',
  ],
  get_three_tier_comparison: [
    'Three-tier comparison',
    'Show a statute article beside its enforcement decree and rule provisions.',
  ],
  get_law_hierarchy: [
    'Law hierarchy',
    "Get a law's system: its decree, rules and linked administrative rules.",
  ],
  get_delegated_ordinances: [
    'Delegated ordinances',
    'List the articles that delegate to local ordinances, with the ordinances linked to them.',
  ],
  get_penalties: [
    'Penalties',
    'List the penalty, fine and surcharge provisions of a law and the duties they enforce.',
  ],
  explain_legal_term: [
    'Explain a legal term',
    'Translate between everyday words and legal terms and explain legal terms.',
  ],
  search_ordinances: [
    'Search ordinances',
    'Search local government ordinances and rules.',
  ],
  get_ordinance: [
    'Get an ordinance',
    'Get the text of a local ordinance or rule.',
  ],
  check_ordinance_updates: [
    'Check ordinance updates',
    'Check whether an ordinance has kept up with amendments of its parent law.',
  ],
  compare_ordinance_with_law: [
    'Compare ordinance with law',
    'Place an ordinance article beside the law it is based on.',
  ],
  search_articles_in_law: [
    'Search articles in a law',
    'Search the articles of one law by keyword.',
  ],
  get_structure: [
    'Law structure',
    "Get a law's structure of parts, chapters and sections.",
  ],
  get_attached_form: [
    'Attached tables and forms',
    'Get the attached tables and forms of a law.',
  ],
  verify_citations: [
    'Verify citations',
    'Check cited articles against the original text: existence, deletion and quoted figures.',
  ],
  search_precedent: ['Search precedents', 'Search Korean court precedents.'],
  get_precedent: [
    'Get a precedent',
    'Get the text of a court precedent: holdings, summary and full judgment.',
  ],
};

// Validates input against a tool's snapshot schema: the keywords it uses (type, minimum, required, additionalProperties false).
function validate(schema, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const { properties, required = [] } = schema;
  if (!required.every((name) => Object.hasOwn(input, name))) return false;
  return Object.entries(input).every(([name, value]) => {
    const rule = Object.hasOwn(properties, name) ? properties[name] : null;
    if (!rule) return false;
    if (rule.type === 'integer')
      return (
        Number.isInteger(value) &&
        (rule.minimum === undefined || value >= rule.minimum)
      );
    if (rule.type === 'string')
      return (
        typeof value === 'string' && (value !== '' || !required.includes(name))
      );
    if (rule.type === 'object')
      return (
        value !== null && typeof value === 'object' && !Array.isArray(value)
      );
    return typeof value === rule.type;
  });
}

const failed = { status: 502, error: 'provider_error', providerAttempts: 1 };

async function call(name, input, fetch) {
  try {
    const { content, structuredContent, isError } = await callRemoteTool(
      SERVER,
      name,
      input,
      fetch,
      { stateless: true },
    );
    if (isError) return failed;
    return {
      status: 200,
      data: { content, ...(structuredContent ? { structuredContent } : {}) },
      providerAttempts: 1,
    };
  } catch (error) {
    if (!(error instanceof McpServerError)) throw error;
    // The server's own codes: -32001 a law or item it cannot find, -32602 a missing or invalid argument. Its text is never sent on.
    if (error.reason === 'rejected' && error.code === -32001)
      return { status: 404, error: 'no_data', providerAttempts: 1 };
    if (error.reason === 'rejected' && error.code === -32602)
      return { status: 400, error: 'invalid_input', providerAttempts: 1 };
    return error.reason === 'unreachable'
      ? { status: 502, error: 'provider_unavailable', providerAttempts: 1 }
      : failed;
  }
}

export default {
  id: 'law',
  contract: 1,
  kind: 'keyless',
  name: { en: 'Korean law', ko: '법제처 국가법령정보' },
  description: {
    en: 'Search and read Korean laws, ordinances and court precedents through the Ministry of Government Legislation. No key or sign-in needed. Answers are not legal advice and may lag recent amendments.',
    ko: '법제처의 법령, 자치법규, 판례를 검색하고 조회합니다. 키나 로그인이 필요하지 않습니다. 답변은 법적 조언이 아니며 최근 개정이 반영되지 않았을 수 있습니다.',
  },
  tools: snapshot.tools.map(({ name, description, inputSchema }) => ({
    access: 'read',
    id: `law.${name}`,
    title: TEXT[name][0],
    summary: TEXT[name][1],
    description: `${description}\n\n${DISCLAIMER}`,
    input: { ...inputSchema, additionalProperties: false },
    output: output({
      content: list,
      structuredContent: { type: 'object' },
    }),
    parse: (input) => (validate(inputSchema, input) ? input : null),
    run: ({ input, fetch }) => call(name, input, fetch),
  })),
};
