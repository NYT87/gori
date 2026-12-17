import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateRawSync } from 'node:zlib';
import { executeTool, tools } from '@gorihq/core/tools';
import { scriptedFetcher, assertMatchesSchema } from './helpers.js';

const noKeys = { get: async () => assert.fail('no key is read'), missing: {} };
const run = (input, fetcher = scriptedFetcher(() => assert.fail('no fetch'))) =>
  executeTool('hwp.to_text', input, noKeys, fetcher);

// A small ZIP writer: parts is [name, string | Buffer, 'deflate' | 'store'].
function zip(parts, { flags = 0 } = {}) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content, mode = 'deflate'] of parts) {
    const raw = Buffer.from(content);
    const data = mode === 'store' ? raw : deflateRawSync(raw);
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(mode === 'store' ? 0 : 8, 8);
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(mode === 'store' ? 0 : 8, 10);
    entry.writeUInt32LE(crc32(raw), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const NS =
  'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section"';
const sec = (body) => `<?xml version="1.0"?><hs:sec ${NS}>${body}</hs:sec>`;
const para = (text, style = '0') =>
  `<hp:p styleIDRef="${style}"><hp:run><hp:t>${text}</hp:t></hp:run></hp:p>`;
const cell = (row, col, inner, span = [1, 1]) =>
  `<hp:tc><hp:subList>${inner}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="${span[0]}" rowSpan="${span[1]}"/></hp:tc>`;
const table = (rows, dims = '') =>
  `<hp:p><hp:run><hp:tbl${dims && ` ${dims}`}>${rows.map((r) => `<hp:tr>${r}</hp:tr>`).join('')}</hp:tbl></hp:run></hp:p>`;
const HEADER = `<?xml version="1.0"?><hh:head xmlns:hh="x"><hh:styles><hh:style id="1" name="개요 1" engName="Outline 1"/><hh:style id="2" name="x" engName="Outline 2"/><hh:style id="9" name="개요 9" engName="Outline 9"/></hh:styles></hh:head>`;
const pack = (sections, extra = []) =>
  zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/header.xml', HEADER],
    ...sections.map((body, i) => [`Contents/section${i}.xml`, sec(body)]),
    ...extra,
  ]);
const read = async (file, input = {}) =>
  run({ base64: file.toString('base64'), ...input });
const text = async (body, input) => (await read(pack([body]), input)).data.text;

test('the catalog has the keyless read tool', () => {
  const tool = tools.find((entry) => entry.id === 'hwp.to_text');
  assert.equal(tool.access, 'read');
  assert.equal(tool.connection, undefined);
  assert.match(tool.summary, /\.hwpx only/);
});

test('headings, paragraphs and counts', async () => {
  const result = await read(
    pack([
      para('Title', '1') +
        para('Body') +
        para('Deep', '9') +
        para('  ') +
        '<hp:p><hp:run><hp:pic/><hp:pic/></hp:run></hp:p>',
    ]),
  );
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, {
    format: 'hwpx',
    text: '# Title\n\nBody\n\n###### Deep',
    truncated: false,
    sections: 1,
    paragraphs: 3,
    tables: 0,
    images: 2,
  });
  assert.equal(result.providerAttempts, 0);
  const tool = tools.find((entry) => entry.id === 'hwp.to_text');
  assertMatchesSchema(tool.outputSchema, result.data);
});

test('mixed text, entities, CDATA, quotes, comments and prefixes', async () => {
  const out = await text(
    `<!-- c --><hp:p><hp:run><hp:t>a<hp:tab/>b<hp:lineBreak/>c<hp:nbSpace/>d&amp;&lt;&#65;&#x42;&#0;&#xD800;&#99999999;<![CDATA[<x>]]></hp:t></hp:run></hp:p>` +
      `<q:p xmlns:q="u" a='1' b="2"><q:run><q:t>ok</q:t></q:run></q:p>` +
      `<hp:p><hp:run><hp:t>😀</hp:t></hp:run></hp:p>`,
  );
  assert.equal(out, 'a\tb\nc d&<AB\ufffd\ufffd\ufffd<x>\n\nok\n\n😀');
});

test('tables: spans, 1x1, nested, pipes and newlines, drawings, notes, headers', async () => {
  const out = await text(
    table([
      cell(0, 0, para('A|B'), [2, 1]) + cell(0, 2, para('C')),
      cell(1, 0, para('x') + para('y')) +
        cell(
          1,
          1,
          '<hp:p><hp:run><hp:t>l1<hp:lineBreak/>l2</hp:t></hp:run></hp:p>',
        ) +
        cell(1, 2, table([cell(0, 0, para('n1')) + cell(0, 1, para('n|2'))])),
    ]) +
      table([cell(0, 0, para('boxed') + para('twice'))]) +
      `<hp:p><hp:run><hp:t>see</hp:t><hp:ctrl><hp:footNote><hp:subList>${para('note one')}</hp:subList></hp:footNote></hp:ctrl><hp:ctrl><hp:header><hp:subList>${para('HEAD')}</hp:subList></hp:header></hp:ctrl><hp:ctrl><hp:footer><hp:subList>${para('FOOT')}</hp:subList></hp:footer></hp:ctrl><hp:rect><hp:drawText><hp:subList>${para('in shape')}</hp:subList></hp:drawText></hp:rect><hp:equation><hp:script>x^2</hp:script></hp:equation></hp:run></hp:p>`,
  );
  assert.equal(
    out,
    [
      '| A\\|B |  | C |',
      '| --- | --- | --- |',
      '| x<br>y | l1<br>l2 | n1 / n|2 |',
    ]
      .join('\n')
      .replace('n|2', 'n\\|2') +
      '\n\nboxed\n\ntwice\n\nsee[note one]\n\nin shape\n\nx^2',
  );
});

test('a nested table with merged cells, and a table caption', async () => {
  const nested = table([
    cell(0, 0, para('n1'), [2, 1]),
    cell(1, 0, para('n2')) + cell(1, 1, para('n3')),
  ]);
  const out = await text(
    table([cell(0, 0, nested) + cell(0, 1, para('b'))]).replace(
      '<hp:tbl>',
      `<hp:tbl><hp:caption><hp:subList>${para('표 1. 현황')}</hp:subList></hp:caption>`,
    ),
  );
  assert.equal(out, '표 1. 현황\n\n| n1 / <br>n2 / n3 | b |\n| --- | --- |');
});

test('deleted text is left out; WordArt, 덧말, overlapped characters and form text are kept', async () => {
  const inRun = (inner) => `<hp:p><hp:run>${inner}</hp:run></hp:p>`;
  assert.equal(
    await text(
      inRun(
        '<hp:t>변경<hp:deleteBegin/> 추적<hp:tab/><hp:deleteEnd/> <hp:insertBegin/>인간은<hp:insertEnd/></hp:t>',
      ) +
        inRun('<hp:textart text="제목"><hp:sz/></hp:textart>') +
        inRun(
          '<hp:dutmal><hp:mainText>본말</hp:mainText><hp:subText>덧말</hp:subText></hp:dutmal>',
        ) +
        inRun('<hp:compose composeText="12"/><hp:t>월</hp:t>') +
        inRun('<hp:edit><hp:text>1234</hp:text></hp:edit>'),
    ),
    '변경 인간은\n\n제목\n\n본말(덧말)\n\n12월\n\n1234',
  );
});

test('cells over the table limits are reported as truncated', async () => {
  const { data } = await read(
    pack([table([cell(0, 0, para('a')) + cell(0, 200, para('far'))])]),
  );
  assert.match(data.text, /^\| a \|/);
  assert.equal(data.truncated, true);
});

test('caption numbers, a cell ending in a backslash, a switch fallback and a table declared 0 x 0', async () => {
  const num = (type) =>
    `<hp:ctrl><hp:autoNum num="3" numType="${type}"><hp:autoNumFormat/></hp:autoNum></hp:ctrl>`;
  assert.equal(
    await text(
      `<hp:p><hp:run><hp:t>표 </hp:t>${num('TABLE')}<hp:t> 예산</hp:t>${num('PAGE')}</hp:run></hp:p>` +
        table([cell(0, 0, para('C:\\')) + cell(0, 1, para('b'))]).replace(
          '<hp:tbl',
          '<hp:tbl rowCnt="0" colCnt="0"',
        ) +
        `<hp:p><hp:run><hp:switch><hp:case><hp:t>new</hp:t></hp:case><hp:default><hp:t>old</hp:t></hp:default></hp:switch></hp:run></hp:p>`,
    ),
    '표 3 예산\n\n| C:\\\\ | b |\n| --- | --- |\n\nnew',
  );
});

test('headings from outline paragraph shapes, as deep as level 6', async () => {
  const header = `<hh:head xmlns:hh="x"><hh:paraPr id="19"><hh:heading type="OUTLINE" idRef="0" level="0"/></hh:paraPr><hh:paraPr id="20"><hh:heading type="OUTLINE" level="8"/></hh:paraPr><hh:paraPr id="21"><hh:heading type="NUMBER" level="1"/></hh:paraPr></hh:head>`;
  const p = (id, value) =>
    `<hp:p styleIDRef="0" paraPrIDRef="${id}"><hp:run><hp:t>${value}</hp:t></hp:run></hp:p>`;
  const result = await read(
    zip([
      ['mimetype', 'application/hwp+zip', 'store'],
      ['Contents/header.xml', header],
      ['Contents/section0.xml', sec(p(19, 'a') + p(20, 'b') + p(21, 'c'))],
    ]),
  );
  assert.equal(result.data.text, '# a\n\n###### b\n\nc');
});

test('nested deletions that share a TcId, a deleted table and an equation caption', async () => {
  const mark = (kind, id) => `<hp:t><hp:${kind} Id="${id}" TcId="2"/></hp:t>`;
  const shared = await text(
    `<hp:p><hp:run><hp:t>a</hp:t>${mark('deleteBegin', 2)}${mark('deleteBegin', 3)}<hp:t>x</hp:t>${mark('deleteEnd', 3)}<hp:t>secret</hp:t>${mark('deleteEnd', 2)}<hp:t>b</hp:t></hp:run></hp:p>`,
  );
  assert.equal(shared, 'ab');
  const { data } = await read(
    pack([
      `<hp:p styleIDRef="1"><hp:run><hp:t>one</hp:t>${mark('deleteBegin', 2)}${table([cell(0, 0, para('gone')) + cell(0, 1, para('too'))])}<hp:pic/>${mark('deleteEnd', 2)}<hp:t> two</hp:t></hp:run></hp:p>`,
    ]),
  );
  assert.equal(data.text, '# one two');
  assert.deepEqual([data.tables, data.images, data.paragraphs], [0, 0, 1]);
  assert.equal(
    await text(
      `<hp:p><hp:run><hp:t>see </hp:t><hp:equation><hp:caption><hp:subList>${para('수식 1')}</hp:subList></hp:caption><hp:script>x^2</hp:script></hp:equation><hp:t>after</hp:t></hp:run></hp:p>`,
    ),
    'see x^2\n\n수식 1\n\nafter',
  );
});

test('a span that reaches past the column limit is reported', async () => {
  const { data } = await read(
    pack([table([cell(0, 0, para('a')) + cell(0, 1, para('b'), [200, 1])])]),
  );
  assert.equal(data.truncated, true);
});

test('sections follow numeric order and the spine', async () => {
  const parts = [];
  for (const n of [0, 1, 2, 9, 10])
    parts.push([`Contents/section${n}.xml`, sec(para(`s${n}`))]);
  const base = [['mimetype', 'application/hwp+zip', 'store']];
  const numeric = await read(zip([...base, ...parts.reverse()]));
  assert.equal(numeric.data.text, 's0\n\ns1\n\ns2\n\ns9\n\ns10');
  assert.equal(numeric.data.sections, 5);
  const hpf = `<opf:package xmlns:opf="o"><opf:manifest><opf:item id="a" href="Contents/section1.xml"/><opf:item id="b" href="Contents/section0.xml"/></opf:manifest><opf:spine><opf:itemref idref="a"/><opf:itemref idref="b"/></opf:spine></opf:package>`;
  const spined = await read(
    zip([...base, ['Contents/content.hpf', hpf], ...parts]),
  );
  assert.equal(spined.data.text, 's1\n\ns0\n\ns2\n\ns9\n\ns10');
});

test('stored and deflated entries both read', async () => {
  const file = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/section0.xml', sec(para('stored')), 'store'],
    ['Contents/section1.xml', sec(para('deflated'))],
  ]);
  assert.equal((await read(file)).data.text, 'stored\n\ndeflated');
});

test('max_chars cuts without splitting a surrogate pair', async () => {
  const body = para('ab😀cd');
  assert.deepEqual((await read(pack([body]), { max_chars: 3 })).data, {
    ...(await read(pack([body]))).data,
    text: 'ab',
    truncated: true,
  });
  assert.equal((await text(body, { max_chars: 4 })).length, 4);
  assert.equal(await text(body, { max_chars: 6 }), 'ab😀cd');
});

test('encrypted, DOCTYPE, ENTITY, wrong formats', async () => {
  const bad = (file) => read(file).then((r) => [r.status, r.error]);
  assert.deepEqual(
    await bad(
      pack(
        [para('x')],
        [['META-INF/manifest.xml', '<m><encryption-data/></m>']],
      ),
    ),
    [422, 'document_encrypted'],
  );
  assert.deepEqual(
    await bad(
      zip(
        [
          ['mimetype', 'application/hwp+zip'],
          ['Contents/section0.xml', sec(para('x'))],
        ],
        { flags: 1 },
      ),
    ),
    [422, 'document_encrypted'],
  );
  for (const head of ['<!DOCTYPE x>', '<!ENTITY a "b">']) {
    const file = zip([
      ['mimetype', 'application/hwp+zip'],
      ['Contents/section0.xml', head + sec(para('x'))],
    ]);
    assert.deepEqual(await bad(file), [422, 'invalid_document']);
  }
  const cfb = Buffer.concat([
    Buffer.from('D0CF11E0A1B11AE1', 'hex'),
    Buffer.alloc(600),
  ]);
  assert.deepEqual(await bad(cfb), [422, 'unsupported_format']);
  const docx = zip([
    ['[Content_Types].xml', '<x/>'],
    ['word/document.xml', '<w/>'],
  ]);
  assert.deepEqual(await bad(docx), [422, 'unsupported_format']);
  assert.deepEqual(await bad(Buffer.from('hello world, not a zip')), [
    422,
    'unsupported_format',
  ]);
  assert.deepEqual(await bad(zip([['mimetype', 'application/hwp+zip']])), [
    422,
    'invalid_document',
  ]);
});

test('truncated, corrupted and hostile zips end in a code', async () => {
  const good = pack([para('hello')]);
  for (const cut of [4, 30, 60, good.length - 30, good.length - 5]) {
    const result = await read(good.subarray(0, cut));
    assert.equal(result.status, 422, `cut ${cut}`);
    assert.match(result.error, /^(invalid_document|unsupported_format)$/);
  }
  const corrupt = Buffer.from(good);
  const at = corrupt.indexOf(Buffer.from('Contents/section0.xml')) + 21;
  for (let i = 0; i < 20; i++) corrupt[at + i] ^= 0xff;
  assert.equal((await read(corrupt)).status, 422);
  // an entry whose compressed data is not deflate
  const junk = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/section0.xml', 'x'],
  ]);
  const zeroed = Buffer.from(junk);
  zeroed.fill(
    0xff,
    zeroed.indexOf('Contents/section0.xml') + 21,
    zeroed.indexOf('Contents/section0.xml') + 22,
  );
  assert.equal((await read(zeroed)).error, 'invalid_document');
  // random bytes after a zip signature
  const random = Buffer.concat([
    Buffer.from('PK\x03\x04'),
    Buffer.from(Array.from({ length: 200 }, (_, i) => (i * 37) % 256)),
  ]);
  assert.equal((await read(random)).status, 422);
  // malformed XML
  for (const body of [
    '<hp:p><hp:t>x</hp:p>',
    '<hp:p',
    '<hp:p a=b/>',
    '</hp:p>',
    '<!--',
  ]) {
    const result = await read(pack([body]));
    assert.equal(result.error, 'invalid_document', body);
  }
});

test('a zip bomb is stopped at the cap', async () => {
  const big = Buffer.alloc(33 * 1024 * 1024, 'a');
  const bomb = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/section0.xml', big],
  ]);
  assert.ok(bomb.length < 1024 * 1024);
  const result = await read(bomb);
  assert.deepEqual([result.status, result.error], [422, 'file_too_large']);
  // two parts that together pass the cap
  const half = Buffer.from(`<hs:sec>${'a'.repeat(9 * 1024 * 1024)}</hs:sec>`);
  const two = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/section0.xml', half],
    ['Contents/section1.xml', half],
  ]);
  assert.equal((await read(two)).error, 'file_too_large');
});

test('depth, huge spans and huge addresses are bounded', async () => {
  const deep = '<a>'.repeat(300) + '</a>'.repeat(300);
  assert.equal((await read(pack([deep]))).error, 'invalid_document');
  const out = await text(
    table(
      [
        cell(0, 0, para('a'), [4000000000, 4000000000]) +
          cell(4000000000, 4000000000, para('lost')) +
          cell(1, 1, para('b')),
      ],
      'rowCnt="2" colCnt="2"',
    ),
  );
  assert.equal(out, '| a |  |\n| --- | --- |\n|  | b |');
});

test('input rules', async () => {
  const good = pack([para('x')]).toString('base64');
  for (const input of [
    {},
    { url: 'https://example.com/a.hwpx', base64: good },
    { base64: 'not base64!' },
    { base64: good.slice(1) },
    { base64: '' },
    { base64: good + '\n' },
    { base64: good, max_chars: 0 },
    { base64: good, max_chars: 400001 },
    { base64: good, max_chars: 1.5 },
    { base64: good, extra: 1 },
    { url: 'http://example.com/a.hwpx' },
    { url: 'https://127.0.0.1/a.hwpx' },
    { url: 'https://localhost/a.hwpx' },
    { url: 'https://user:pw@example.com/a.hwpx' },
    { url: 5 },
    null,
  ]) {
    const fetcher = scriptedFetcher(() => assert.fail('no fetch'));
    const result = await run(input, fetcher);
    assert.deepEqual(
      result,
      { status: 400, error: 'invalid_input', providerAttempts: 0 },
      JSON.stringify(input).slice(0, 60),
    );
  }
});

const file = pack([para('from the web')]);
const ok = () => new Response(file);
const redirect =
  (to, status = 302) =>
  () =>
    new Response(null, { status, headers: { location: to } });
const URL1 = 'https://docs.example.com/a.hwpx';

test('a url is fetched with a plain GET and counted', async () => {
  const fetcher = scriptedFetcher(ok);
  const result = await run({ url: URL1 }, fetcher);
  assert.equal(result.data.text, 'from the web');
  assert.equal(result.providerAttempts, 1);
  const { init } = fetcher.calls[0];
  assert.equal(init.method, 'GET');
  assert.equal(init.redirect, 'manual');
  assert.ok(init.signal);
  assert.equal(init.headers, undefined);
  assert.equal(init.body, undefined);
});

test('redirects are followed, relative ones too, each checked', async () => {
  const fetcher = scriptedFetcher(
    redirect('/b.hwpx', 301),
    redirect('https://cdn.example.net/c.hwpx', 307),
    ok,
  );
  const result = await run({ url: URL1 }, fetcher);
  assert.equal(result.status, 200);
  assert.equal(result.providerAttempts, 3);
  assert.deepEqual(
    fetcher.calls.map((call) => call.url),
    [URL1, 'https://docs.example.com/b.hwpx', 'https://cdn.example.net/c.hwpx'],
  );
  for (const target of [
    'http://example.com/x',
    'https://10.0.0.1/x',
    'https://[::1]/x',
    'https://localhost/x',
    'https://svc.internal/x',
    'https://u:p@example.com/x',
    'ftp://example.com/x',
  ]) {
    const refused = scriptedFetcher(redirect(target), ok);
    assert.deepEqual(
      await run({ url: URL1 }, refused),
      { status: 502, error: 'download_failed', providerAttempts: 1 },
      target,
    );
    assert.equal(refused.calls.length, 1);
  }
  const loop = scriptedFetcher(redirect('/again'));
  assert.deepEqual(await run({ url: URL1 }, loop), {
    status: 502,
    error: 'download_failed',
    providerAttempts: 4,
  });
  assert.equal(loop.calls.length, 4);
});

test('every download failure is the same code', async () => {
  const cases = {
    status: () => new Response('nope', { status: 404 }),
    server: () => new Response('nope', { status: 500 }),
    network: () => new TypeError('fetch failed'),
    timeout: () => Object.assign(new Error('t'), { name: 'TimeoutError' }),
    nolocation: () => new Response(null, { status: 302 }),
    badbody: () =>
      new Response(
        new ReadableStream({ pull: (c) => c.error(new Error('reset')) }),
      ),
  };
  for (const [name, handler] of Object.entries(cases)) {
    const result = await run({ url: URL1 }, scriptedFetcher(handler));
    assert.deepEqual(
      [result.status, result.error],
      [502, 'download_failed'],
      name,
    );
    assert.equal(result.providerAttempts, 1);
    assert.ok(!JSON.stringify(result).includes('example'));
  }
});

test('redirect and error bodies are cancelled', async () => {
  let cancelled = 0;
  const body = () =>
    new ReadableStream({
      pull: (c) => c.enqueue(new Uint8Array(4)),
      cancel: () => cancelled++,
    });
  await run(
    { url: URL1 },
    scriptedFetcher(
      () => new Response(body(), { status: 302, headers: { location: '/b' } }),
      () => new Response(body(), { status: 500 }),
    ),
  );
  assert.equal(cancelled, 2);
});

test('a download over 10 MB is file_too_large', async () => {
  const result = await run(
    { url: URL1 },
    scriptedFetcher(() => new Response(Buffer.alloc(10 * 1024 * 1024 + 1))),
  );
  assert.deepEqual(result, {
    status: 422,
    error: 'file_too_large',
    providerAttempts: 1,
  });
});

test('a download that is not a ZIP or compound file is download_failed, never echoed', async () => {
  for (const reply of [
    () => new Response('<html>secret page</html>'),
    () => new Response(null, { status: 204 }),
    () => new Response(''),
  ]) {
    const result = await run({ url: URL1 }, scriptedFetcher(reply));
    assert.deepEqual(result, {
      status: 502,
      error: 'download_failed',
      providerAttempts: 1,
    });
  }
  const cfb = Buffer.concat([
    Buffer.from('D0CF11E0A1B11AE1', 'hex'),
    Buffer.alloc(600),
  ]);
  const docx = zip([['word/document.xml', '<w/>']]);
  for (const body of [cfb, docx]) {
    const result = await run(
      { url: URL1 },
      scriptedFetcher(() => new Response(body)),
    );
    assert.equal(result.error, 'unsupported_format');
  }
});

test('a bomb deflates into file_too_large with the output near the cap', async () => {
  // 40 MB of zeros as a deflate stream of about 40 KB, in a zip
  const bomb = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/section0.xml', Buffer.alloc(200 * 1024 * 1024)],
  ]);
  const before = process.memoryUsage().rss;
  const result = await read(bomb);
  assert.equal(result.error, 'file_too_large');
  assert.ok(process.memoryUsage().rss - before < 150 * 1024 * 1024);
});

test('a payload that does not match its CRC-32 is invalid_document', async () => {
  const stored = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/section0.xml', sec(para('hello')), 'store'],
  ]);
  assert.equal((await read(stored)).status, 200);
  stored[stored.indexOf('hello')] ^= 1;
  assert.equal((await read(stored)).error, 'invalid_document');
  // the second section's directory record pointing at the first section's data
  const alias = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/section0.xml', sec(para('aaaa')), 'store'],
    ['Contents/section1.xml', sec(para('bbbb')), 'store'],
  ]);
  const records = [];
  for (
    let at = alias.indexOf('PK\x01\x02');
    at >= 0;
    at = alias.indexOf('PK\x01\x02', at + 1)
  )
    records.push(at);
  alias.writeUInt32LE(alias.readUInt32LE(records[1] + 42), records[2] + 42);
  assert.equal((await read(alias)).error, 'invalid_document');
});

const FIELD = `<hp:ctrl><hp:fieldBegin type="MEMO"><hp:subList>${para('memo text')}</hp:subList></hp:fieldBegin></hp:ctrl>`;
test('spine: duplicates, Contents-relative hrefs and unnamed sections', async () => {
  const hpf = (refs, items) =>
    `<opf:package xmlns:opf="o"><opf:manifest>${items}</opf:manifest><opf:spine>${refs}</opf:spine></opf:package>`;
  const parts = [0, 1, 2].map((n) => [
    `Contents/section${n}.xml`,
    sec(para(`s${n}`)),
  ]);
  const base = [['mimetype', 'application/hwp+zip', 'store']];
  const items =
    '<opf:item id="a" href="section2.xml"/><opf:item id="b" href="Contents/section1.xml"/>';
  const file = zip([
    ...base,
    [
      'Contents/content.hpf',
      hpf(
        '<opf:itemref idref="a"/><opf:itemref idref="b"/><opf:itemref idref="a"/><opf:itemref idref="zz"/>',
        items,
      ),
    ],
    ...parts,
  ]);
  const result = await read(file);
  assert.equal(result.data.text, 's2\n\ns1\n\ns0');
  assert.equal(result.data.sections, 3);
});

test('memos are skipped, other fields keep their text, form captions are read', async () => {
  const out = await text(
    `<hp:p><hp:run><hp:t>keep</hp:t>${FIELD}<hp:ctrl><hp:fieldBegin type="HYPERLINK"/></hp:ctrl><hp:t> link</hp:t><hp:btn caption="Press"/><hp:checkBtn caption="Tick"/></hp:run></hp:p>`,
  );
  assert.equal(out, 'keep linkPressTick');
});

test('a section needs a sec root, and the manifest may not carry a DOCTYPE', async () => {
  const wrong = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/section0.xml', '<html><hp:p/></html>'],
  ]);
  assert.equal((await read(wrong)).error, 'invalid_document');
  const doctype = pack(
    [para('x')],
    [['META-INF/manifest.xml', '<!DOCTYPE m><m/>']],
  );
  assert.equal((await read(doctype)).error, 'invalid_document');
});

test('deletion spans runs and paragraphs and covers notes, tables and shapes', async () => {
  const body =
    `<hp:p><hp:run><hp:t>a</hp:t><hp:deleteBegin/><hp:t>gone1</hp:t></hp:run></hp:p>` +
    `<hp:p><hp:run><hp:t>gone2</hp:t><hp:textart text="gone3"/><hp:compose composeText="gone4"/><hp:ctrl><hp:footNote><hp:subList>${para('gone5')}</hp:subList></hp:footNote></hp:ctrl></hp:run></hp:p>` +
    table([cell(0, 0, para('gone6'))]) +
    `<hp:p><hp:run><hp:deleteEnd/><hp:t>b</hp:t></hp:run></hp:p>`;
  const result = await read(pack([body]));
  assert.equal(result.data.text, 'a\n\nb');
  assert.equal(result.data.truncated, false);
  const open = await read(
    pack([`<hp:p><hp:run><hp:deleteBegin/><hp:t>x</hp:t></hp:run></hp:p>`]),
  );
  assert.equal(open.data.truncated, true);
});

const inner = (xml) => xml.replace(/^<hp:p><hp:run>|<\/hp:run><\/hp:p>$/g, '');
const shape = (inline, ...paras) =>
  `<hp:rect><hp:drawText><hp:subList>${paras.map((x) => para(x)).join('')}</hp:subList></hp:drawText><hp:pos treatAsChar="${inline}"/></hp:rect>`;

test('text around an inline table and shape text keep their places', async () => {
  const one = inner(table([cell(0, 0, para('a')) + cell(0, 1, para('b'))]));
  assert.equal(
    await text(
      `<hp:p><hp:run><hp:t>before</hp:t>${one}<hp:t>after</hp:t></hp:run></hp:p>`,
    ),
    'before\n\n| a | b |\n| --- | --- |\n\nafter',
  );
  const run = (...parts) =>
    text(`<hp:p><hp:run>${parts.join('')}</hp:run></hp:p>`);
  // in the line: treatAsChar, or a lone drop cap
  assert.equal(
    await run('<hp:t>x </hp:t>', shape(1, 'boxed'), '<hp:t> y</hp:t>'),
    'x boxed y',
  );
  assert.equal(
    await run(shape(0, '발'), '<hp:t>광다이오드</hp:t>'),
    '발광다이오드',
  );
  // a floating box or several paragraphs is a block at its position
  assert.equal(
    await run('<hp:t>x</hp:t>', shape(0, 'floating'), '<hp:t>y</hp:t>'),
    'x\n\nfloating\n\ny',
  );
  assert.equal(
    await run('<hp:t>x</hp:t>', shape(1, 'one', 'two'), '<hp:t>y</hp:t>'),
    'x\n\none\n\ntwo\n\ny',
  );
});

test('a 650 x 100 table works, merged cells widen the grid, and cells are bounded as they are collected', async () => {
  const rows = [];
  for (let r = 0; r < 650; r++) {
    let row = '';
    for (let c = 0; c < 100; c++) row += cell(r, c, para(`${r}.${c}`));
    rows.push(row);
  }
  const big = await read(pack([table(rows)]), { max_chars: 400000 });
  assert.equal(big.data.truncated, true); // the text is long; no cell was dropped
  assert.match(big.data.text, /^\| 0\.0 \| 0\.1 /);
  // a cell reaching past the last address keeps its rows and columns
  assert.equal(
    await text(table([cell(0, 0, para('m'), [2, 2]), cell(2, 0, para('z'))])),
    '| m |  |\n| --- | --- |\n|  |  |\n| z |  |',
  );
  // addresses past the limits are dropped, and that is reported
  const far = await read(
    pack([table([cell(0, 0, para('a')) + cell(0, 5000, para('b'))])]),
  );
  assert.equal(far.data.truncated, true);
});

const emptyCells = (rows, cols) =>
  table(
    Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) =>
        r || c
          ? `<hp:tc><hp:cellAddr colAddr="${c}" rowAddr="${r}"/></hp:tc>`
          : cell(0, 0, para('a')),
      ).join(''),
    ),
  );

test('a table of empty cells costs little, and one over the limit is dropped', async () => {
  const fits = await read(pack([emptyCells(600, 190)]), {
    max_chars: 400000,
  });
  assert.equal(fits.status, 200);
  assert.equal(fits.data.truncated, false);
  const over = await read(pack([emptyCells(1100, 200)]));
  assert.equal(over.data.truncated, true);
});

test('a deletion ends at its own id, not at an inner one', async () => {
  const note = (inner) =>
    `<hp:ctrl><hp:footNote><hp:subList><hp:p><hp:run><hp:t>n</hp:t><hp:deleteBegin Id="2" TcId="2"/><hp:t>m</hp:t><hp:deleteEnd Id="2" TcId="2"/><hp:t>o</hp:t></hp:run></hp:p></hp:subList></hp:footNote></hp:ctrl>${inner}`;
  const body = `<hp:p><hp:run><hp:t>a</hp:t><hp:deleteBegin Id="1" TcId="1"/>${note('<hp:t>gone</hp:t>')}<hp:deleteEnd Id="1" TcId="1"/><hp:t>b</hp:t></hp:run></hp:p>`;
  const result = await read(pack([body]));
  assert.equal(result.data.text, 'ab');
  assert.equal(result.data.truncated, false);
});

test('a section has exactly one root, sec', async () => {
  const part = (xml) =>
    zip([
      ['mimetype', 'application/hwp+zip', 'store'],
      ['Contents/section0.xml', xml],
    ]);
  for (const xml of [
    '',
    'plain text',
    '<?xml version="1.0"?>',
    `<hs:sec ${NS}/><hs:sec ${NS}/>`,
    `<hs:sec ${NS}/><hs:other/>`,
    '<other/>',
  ])
    assert.equal((await read(part(xml))).error, 'invalid_document', xml);
  assert.equal((await read(part(`<hs:sec ${NS}/>`))).status, 200);
});

test('the grid is clamped to what the table declares and to the limits', async () => {
  const declared = await read(
    pack([
      table(
        [
          cell(0, 0, para('a'), [9, 9]) + cell(0, 3, para('out')),
          cell(1, 0, para('b')),
        ],
        'rowCnt="2" colCnt="2"',
      ),
    ]),
  );
  assert.equal(declared.data.text, '| a |  |\n| --- | --- |\n| b |  |');
  assert.equal(declared.data.truncated, true); // the cell at column 3 was dropped
  const absolute = await read(
    pack([
      table([
        cell(0, 0, para('a'), [4000000000, 4000000000]) + cell(1, 1, para('b')),
      ]),
    ]),
  );
  assert.equal(absolute.data.truncated, true); // 5,000 x 200 is over the document's limit
});

test('an empty shape keeps its paragraph whole, a picture caption keeps its place', async () => {
  const run = (...parts) =>
    text(`<hp:p><hp:run>${parts.join('')}</hp:run></hp:p>`);
  assert.equal(
    await run(
      '<hp:t>a</hp:t><hp:rect><hp:pos treatAsChar="0"/></hp:rect><hp:t>b</hp:t>',
    ),
    'ab',
  );
  assert.equal(
    await run(
      '<hp:t>before</hp:t><hp:pic><hp:caption><hp:subList>' +
        para('Figure 1') +
        '</hp:subList></hp:caption></hp:pic><hp:t>after</hp:t>',
    ),
    'before\n\nFigure 1\n\nafter',
  );
});

test('a drawing box with 130,000 paragraphs does not overflow the stack', async () => {
  const inside = `<hp:drawText><hp:subList>${para('x').repeat(130000)}</hp:subList></hp:drawText>`;
  const body = `<hp:p><hp:run><hp:rect>${inside}</hp:rect></hp:run></hp:p>`;
  const result = await read(pack([body]), { max_chars: 400000 });
  assert.equal(result.status, 200);
  assert.equal(result.data.paragraphs, 130000);
});

test('the spine resolves ./ and counts a repeated idref once', async () => {
  const hpf =
    '<opf:package xmlns:opf="o"><opf:manifest><opf:item id="a" href="./Contents/section1.xml"/></opf:manifest><opf:spine><opf:itemref idref="a"/><opf:itemref idref="a"/></opf:spine></opf:package>';
  const file = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/content.hpf', hpf],
    ['Contents/section0.xml', sec(para('s0'))],
    ['Contents/section1.xml', sec(para('s1'))],
  ]);
  assert.equal((await read(file)).data.text, 's1\n\ns0');
});

test('only a full ZIP signature starts a download; DOCTYPE words in comments and CDATA are text', async () => {
  const result = await run(
    { url: URL1 },
    scriptedFetcher(() => new Response('PKI sign-in required')),
  );
  assert.equal(result.error, 'download_failed');
  const quiet = await text(
    `<!-- <!DOCTYPE x> <!ENTITY y "z"> --><hp:p><hp:run><hp:t><![CDATA[<!DOCTYPE x>]]></hp:t></hp:run></hp:p>`,
  );
  assert.equal(quiet, '<!DOCTYPE x>');
  const manifest =
    '<!-- encryption-data --><m><x><![CDATA[encryption-data]]></x></m>';
  assert.equal(
    (await read(pack([para('x')], [['META-INF/manifest.xml', manifest]])))
      .status,
    200,
  );
});

test('a few MB of XML and a run of millions of characters are read', async () => {
  const body =
    para('lorem ipsum dolor &amp; sit amet ').repeat(60000) +
    table([cell(0, 0, para('c'))]).repeat(2000);
  const xml = sec(body);
  const file = zip([
    ['mimetype', 'application/hwp+zip', 'store'],
    ['Contents/section0.xml', xml],
  ]);
  const result = await read(file, { max_chars: 400000 });
  assert.equal(result.status, 200);
  assert.equal(result.data.truncated, true);
  assert.equal(result.data.paragraphs, 62000);
  const long = await text(para('x'.repeat(3000000) + ' '.repeat(1000000)), {
    max_chars: 400000,
  });
  assert.equal(long.length, 400000);
});
