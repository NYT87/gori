// Popbill (팝빌) electronic tax invoices, reads and one billable collection request: invoices issued through Popbill and 홈택스 collection, on the workspace's
// own LinkHub partner credentials, so each workspace enters its own. Issuing, amending and cancelling are not offered (issue #73).
import { count, list, nullable, object, output, str } from '../schema.js';
import {
  getBalance,
  getInvoice,
  getJob,
  listJobs,
  parseInvoice,
  parseJob,
  parseNone,
  parseRequestJob,
  parseSearch,
  requestJob,
  searchInvoices,
} from './api.js';

const direction = {
  type: 'string',
  enum: ['sell', 'buy', 'trustee'],
  description: 'sell: issued by the business; buy: received; trustee: 위수탁.',
};
const day = (description) => ({
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  description,
});
const paging = (max) => ({
  page: { type: 'integer', minimum: 1, default: 1 },
  per_page: { type: 'integer', minimum: 1, maximum: max, default: 50 },
});
const pageOutput = {
  total: count,
  page: count,
  per_page: count,
  page_count: count,
  invoices: list,
};

export default {
  id: 'popbill',
  contract: 1,
  kind: 'own_key_only',
  name: { en: 'Popbill', ko: '팝빌' },
  description: {
    en: "Look up electronic tax invoices on the workspace's own Popbill partner account: invoices issued through Popbill, and invoices collected from 홈택스 (Hometax). Read-only: nothing can be issued, amended or cancelled.",
    ko: '워크스페이스 자체 팝빌 파트너 계정으로 전자세금계산서를 조회합니다. 팝빌로 발행한 세금계산서와 홈택스에서 수집한 세금계산서를 볼 수 있으며, 조회 전용이라 발행, 수정, 취소는 할 수 없습니다.',
  },
  hint: {
    en: "Needs a Popbill partner contract (the LinkID and SecretKey Popbill sent after your partner application) and the business registered as a linked member (연동회원). 홈택스 collection also needs the business's 홈택스 credentials (a 부서사용자 is recommended) registered at Popbill, and may be billed (flat-rate or per use). Choose test for the sandbox, live for production.",
    ko: '팝빌 파트너 계약(연동신청 후 받은 LinkID와 SecretKey)과 연동회원으로 가입된 사업자가 필요합니다. 홈택스 수집은 팝빌에 등록한 해당 사업자의 홈택스 인증정보(부서사용자 권장)도 필요하며 요금(정액제 또는 종량제)이 부과될 수 있습니다. 샌드박스는 test, 운영은 live를 입력하세요.',
  },
  credentials: [
    {
      name: 'linkId',
      label: { en: 'LinkID', ko: '링크아이디(LinkID)' },
      hint: {
        en: 'The partner LinkID Popbill emailed after the partner application approved it.',
        ko: '연동신청이 승인된 뒤 팝빌이 이메일로 보낸 파트너 LinkID입니다.',
      },
    },
    {
      name: 'secretKey',
      label: { en: 'SecretKey', ko: '비밀키(SecretKey)' },
      hint: {
        en: 'Sent with the LinkID. It signs the token request and is never returned or logged.',
        ko: 'LinkID와 함께 받은 비밀키입니다. 토큰 요청 서명에만 쓰이고 반환하거나 기록하지 않습니다.',
      },
    },
    {
      name: 'corpNum',
      label: { en: 'Business number', ko: '사업자번호' },
      hint: {
        en: 'The 10-digit business registration number (사업자번호) of the Popbill linked member, hyphens optional.',
        ko: '팝빌 연동회원으로 가입된 사업자의 사업자번호 10자리입니다. 하이픈은 없어도 됩니다.',
      },
    },
    {
      name: 'mode',
      label: { en: 'Mode', ko: '모드' },
      hint: {
        en: 'test for the Popbill sandbox (POPBILL_TEST), live for production (POPBILL).',
        ko: '팝빌 테스트(POPBILL_TEST)는 test, 운영(POPBILL)은 live를 입력하세요.',
      },
    },
  ],
  tools: [
    {
      access: 'read',
      id: 'popbill.get_balance',
      title: 'Popbill point balance',
      summary:
        "The Popbill member's remaining points (and postpaid points used), which pay for issuing and 홈택스 collection.",
      description: '팝빌 잔여포인트 확인',
      input: object({}),
      output: output({
        remain_points: { type: 'number' },
        postpaid_used_points: { type: 'number' },
      }),
      parse: parseNone,
      run: ({ secrets, fetch }) => getBalance(secrets, fetch),
    },
    {
      access: 'read',
      id: 'popbill.search_invoices',
      title: 'Popbill search invoices',
      summary:
        "Search the tax invoices made through Popbill by direction and date range (at most 6 months), a page at a time: parties' business numbers and names, dates, amounts, tax type, status and NTS confirmation number. Invoices made only on 홈택스 are not here: collect them with popbill.request_hometax_job.",
      description: '팝빌 전자세금계산서 목록 조회',
      input: object(
        {
          direction,
          date_type: {
            type: 'string',
            enum: ['write', 'issue', 'register'],
            default: 'write',
            description:
              'Which date the range applies to: write (작성일자), issue (발행일자) or register (등록일자).',
          },
          start_date: day('First day, YYYY-MM-DD.'),
          end_date: day(
            'Last day, YYYY-MM-DD; at most 6 months after the first.',
          ),
          ...paging(200),
        },
        ['direction', 'start_date', 'end_date'],
      ),
      output: output(pageOutput),
      parse: parseSearch,
      run: ({ input, secrets, fetch }) => searchInvoices(input, secrets, fetch),
    },
    {
      access: 'read',
      id: 'popbill.get_invoice',
      title: 'Popbill get invoice',
      summary:
        'One tax invoice made through Popbill, by the document number (mgt_key) its issuer assigned: parties, dates, amounts, tax type, status and NTS confirmation number.',
      description: '팝빌 전자세금계산서 상태 확인',
      input: object(
        {
          direction,
          mgt_key: {
            type: 'string',
            pattern: '^[A-Za-z0-9_-]{1,24}$',
            description:
              'Document number (문서번호) assigned when the invoice was made; the mgt_key of its supplier, buyer or trustee in popbill.search_invoices.',
          },
        },
        ['direction', 'mgt_key'],
      ),
      output: output({
        item_key: nullable,
        nts_confirm_number: nullable,
        write_date: nullable,
        tax_type: nullable,
        supply_cost_total: nullable,
        tax_total: nullable,
        state_code: count,
        supplier: { type: ['object', 'null'] },
        buyer: { type: ['object', 'null'] },
      }),
      parse: parseInvoice,
      run: ({ input, secrets, fetch }) => getInvoice(input, secrets, fetch),
    },
    {
      access: 'write',
      approval: 'none',
      destructive: false,
      id: 'popbill.request_hometax_job',
      title: 'Popbill start 홈택스 collection',
      summary:
        "Start collecting the business's tax invoices from 홈택스 for a date range (at most 3 months) and return a job_id, valid for 1 hour; read the result with popbill.get_hometax_job (if the job_id was lost, popbill.list_hometax_jobs lists recent jobs). Needs the business's 홈택스 credentials registered at Popbill. Collection may be billed (flat-rate or per use) by Popbill: call it only when the user wants it.",
      description: '팝빌 홈택스 세금계산서 수집 요청 (요금 부과 가능)',
      input: object(
        {
          direction,
          date_type: {
            type: 'string',
            enum: ['write', 'issue', 'send'],
            default: 'send',
            description:
              'Which date the range applies to: write (작성일자), issue (발행일자) or send (전송일자, recommended).',
          },
          start_date: day('First day, YYYY-MM-DD.'),
          end_date: day(
            'Last day, YYYY-MM-DD; at most 3 months after the first.',
          ),
        },
        ['direction', 'start_date', 'end_date'],
      ),
      output: output({ job_id: str }),
      parse: parseRequestJob,
      run: ({ input, secrets, fetch }) => requestJob(input, secrets, fetch),
    },
    {
      access: 'read',
      id: 'popbill.get_hometax_job',
      title: 'Popbill 홈택스 collection result',
      summary:
        "State of a 홈택스 collection job (waiting, running, done or failed), and once done a page of the collected invoices. While waiting or running, call again shortly. failed means 홈택스 login or collection failed (see error_code; the business's 홈택스 credentials at Popbill may need renewing).",
      description: '팝빌 홈택스 수집 상태 확인 및 수집 내역 조회',
      input: object(
        {
          job_id: {
            type: 'string',
            pattern: '^[A-Za-z0-9]{18}$',
            description: 'job_id from popbill.request_hometax_job.',
          },
          ...paging(200),
        },
        ['job_id'],
      ),
      output: output({
        job_id: str,
        state: str,
        collected_count: count,
        error_code: count,
        ...pageOutput,
      }),
      parse: parseJob,
      run: ({ input, secrets, fetch }) => getJob(input, secrets, fetch),
    },
    {
      access: 'read',
      id: 'popbill.list_hometax_jobs',
      title: 'Popbill list 홈택스 collection jobs',
      summary:
        'The 홈택스 collection jobs this business requested recently (about the last hour): job_id, state (waiting, running, done or failed), direction, date type, date range, collected_count, error_code and requested_at. Use it to find a job_id that was lost, then read it with popbill.get_hometax_job.',
      description: '팝빌 홈택스 수집 작업 목록 확인',
      input: object({}),
      output: output({ jobs: list }),
      parse: parseNone,
      run: ({ secrets, fetch }) => listJobs(secrets, fetch),
    },
  ],
};
