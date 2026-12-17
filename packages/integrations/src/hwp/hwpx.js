// HWPX (OWPML, a ZIP of XML parts) to Markdown. Element and attribute names (confirmed against neolord0/hwpxlib's ElementNames and
// AttributeNames, read not copied): hp:p styleIDRef, hp:t with hp:tab / hp:lineBreak / hp:nbSpace / hp:fwSpace, hp:tbl > hp:tr >
// hp:tc with hp:cellAddr colAddr/rowAddr and hp:cellSpan colSpan/rowSpan, hp:subList, hp:drawText, hp:footNote, hp:endNote,
// hp:header, hp:footer, hp:equation > hp:script, hp:pic, and in header.xml hh:style id/name/engName; in content.hpf
// opf:item id/href and opf:spine > opf:itemref idref.
// 본 제품은 한글과컴퓨터의 글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
import { DocError, openZip, readEntry } from './zip.js';

const MAX_DEPTH = 200;
const MAX_ROWS = 5000;
const MAX_COLS = 200;
const MAX_AREA = 200000; // grid cells over the whole document
const SKIP = new Set(['header', 'footer', 'hiddenComment']);
// The elements whose character data is document text: a run's text, an equation, 덧말 (a word and its annotation) and a form field.
const TEXT = new Set(['t', 'script', 'mainText', 'subText', 'text']);
const bad = () => new DocError('invalid_document');

const ENTITY = /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text) =>
  text.indexOf('&') < 0
    ? text
    : text.replace(ENTITY, (_, body) => {
        if (body[0] !== '#') return NAMED[body];
        const code =
          body[1] === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
        return code > 0 &&
          code <= 0x10ffff &&
          !(code >= 0xd800 && code <= 0xdfff)
          ? String.fromCodePoint(code)
          : '\ufffd';
      });

const isSpace = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r';

// A linear scanner: no regex on the markup, names compared by local name (prefixes differ between writers).
// open(name, attrs, selfClosing), close(name), text(string); throws DocError on malformed markup.
function scan(xml, { open, close, text }) {
  if (/<!(doctype|entity)/i.test(xml)) throw bad();
  const stack = [];
  const n = xml.length;
  let i = 0;
  while (i < n) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) {
      if (stack.length) throw bad();
      break;
    }
    if (lt > i && stack.length) text(decode(xml.slice(i, lt)));
    if (xml.startsWith('<!--', lt)) {
      const to = xml.indexOf('-->', lt + 4);
      if (to < 0) throw bad();
      i = to + 3;
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const to = xml.indexOf(']]>', lt + 9);
      if (to < 0) throw bad();
      if (stack.length) text(xml.slice(lt + 9, to));
      i = to + 3;
    } else if (xml[lt + 1] === '?') {
      const to = xml.indexOf('?>', lt + 2);
      if (to < 0) throw bad();
      i = to + 2;
    } else if (xml[lt + 1] === '!') {
      throw bad();
    } else {
      let at = lt + 1;
      const closing = xml[at] === '/';
      if (closing) at++;
      const nameAt = at;
      while (at < n && !isSpace(xml[at]) && xml[at] !== '>' && xml[at] !== '/')
        at++;
      const full = xml.slice(nameAt, at);
      const name = full.slice(full.indexOf(':') + 1);
      if (!name) throw bad();
      const attrs = Object.create(null);
      let selfClosing = false;
      for (;;) {
        while (at < n && isSpace(xml[at])) at++;
        if (at >= n) throw bad();
        if (xml[at] === '>') break;
        if (xml[at] === '/') {
          if (xml[at + 1] !== '>') throw bad();
          selfClosing = true;
          at++;
          break;
        }
        const keyAt = at;
        while (
          at < n &&
          !isSpace(xml[at]) &&
          xml[at] !== '=' &&
          xml[at] !== '>'
        )
          at++;
        const key = xml.slice(keyAt, at);
        while (at < n && isSpace(xml[at])) at++;
        if (xml[at] !== '=') throw bad();
        at++;
        while (at < n && isSpace(xml[at])) at++;
        const quote = xml[at];
        if (quote !== '"' && quote !== "'") throw bad();
        const to = xml.indexOf(quote, at + 1);
        if (to < 0) throw bad();
        attrs[key.slice(key.indexOf(':') + 1)] = decode(xml.slice(at + 1, to));
        at = to + 1;
      }
      i = at + 1;
      if (closing) {
        if (selfClosing || stack.pop() !== name) throw bad();
        close(name);
      } else {
        open(name, attrs, selfClosing);
        if (selfClosing) close(name);
        else if (stack.push(name) > MAX_DEPTH) throw bad();
      }
    }
  }
  if (stack.length) throw bad();
}

const int = (value) => {
  const number = Number.parseInt(value, 10);
  return number >= 0 ? number : undefined;
};

// style id -> heading level from the 개요 1..n / Outline n styles.
function readStyles(xml) {
  const levels = new Map();
  scan(xml, {
    open(name, attrs) {
      if (name !== 'style') return;
      const match =
        /^개요 ?(\d{1,2})$/.exec(String(attrs.name).slice(0, 20)) ??
        /^outline ?(\d{1,2})$/i.exec(String(attrs.engName).slice(0, 20));
      if (match && Number(match[1]) > 0)
        levels.set(attrs.id, Math.min(Number(match[1]), 6));
    },
    close() {},
    text() {},
  });
  return levels;
}

const oneLine = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .join(' ')
    .trim();
const cellText = (blocks) =>
  blocks.join('<br>').replaceAll('\n', '<br>').replaceAll('|', '\\|');

// Cells are { row, col, blocks }. A 1x1 table is its content; a table inside a cell is flattened to plain lines, because the
// outer cell escapes newlines and pipes.
function renderTable(cells, nested, stats) {
  if (cells.length === 1) return cells[0].blocks.join('\n\n');
  const rows = Math.max(...cells.map((cell) => cell.row)) + 1;
  const cols = Math.max(...cells.map((cell) => cell.col)) + 1;
  if (stats.area + rows * cols > MAX_AREA) {
    stats.dropped = true;
    return '';
  }
  stats.area += rows * cols;
  const grid = Array.from({ length: rows }, () => Array(cols).fill([]));
  for (const cell of cells) grid[cell.row][cell.col] = cell.blocks;
  if (nested)
    return grid
      .map((row) => row.map((blocks) => oneLine(blocks.join(' '))).join(' / '))
      .join('\n');
  const lines = grid.map((row) => `| ${row.map(cellText).join(' | ')} |`);
  lines.splice(1, 0, `| ${Array(cols).fill('---').join(' | ')} |`);
  return lines.join('\n');
}

// One section part: appends its blocks to `out` and counts into `stats`.
function convert(xml, levels, out, stats) {
  const frames = [];
  const top = () => frames[frames.length - 1];
  let skip = 0;
  let inText = 0;
  const entry = (kind, extra) => {
    const parent = top();
    const frame = { kind, parent, blocks: [], ...extra };
    frame.p = kind === 'p' ? frame : parent?.p;
    frame.inCell = parent?.inCell || parent?.kind === 'tc';
    frames.push(frame);
    return frame;
  };
  const marks = []; // per open element: the frame it made, or null
  scan(xml, {
    open(name, attrs) {
      if (skip || SKIP.has(name)) {
        skip++; // the scanner closes a self-closing tag too, so every open is paired
        return;
      }
      let made = null;
      const p = top()?.p;
      switch (name) {
        case 'p':
          made = entry('p', { style: levels.get(attrs.styleIDRef), text: '' });
          break;
        case 'tbl':
          stats.tables++;
          made = entry('tbl', { cells: [], row: -1, col: 0 });
          break;
        case 'tr':
          if (top()?.kind === 'tbl') {
            top().row++;
            top().col = 0;
          }
          break;
        case 'tc':
          if (top()?.kind === 'tbl') made = entry('tc', { rs: 1, cs: 1 });
          break;
        case 'cellAddr':
          if (top()?.kind === 'tc')
            Object.assign(top(), {
              at: [int(attrs.rowAddr), int(attrs.colAddr)],
            });
          break;
        case 'drawText':
        case 'footNote':
        case 'endNote':
          made = entry(name === 'drawText' ? 'box' : 'note');
          break;
        case 'textart':
          if (p && attrs.text) p.text += attrs.text;
          break;
        case 'compose':
          if (p && attrs.composeText) p.text += attrs.composeText;
          break;
        // Change tracking: text marked as deleted is not part of the document.
        case 'deleteBegin':
          if (p) p.deleted = true;
          break;
        case 'deleteEnd':
          if (p) p.deleted = false;
          break;
        case 'pic':
          stats.images++;
          break;
        case 'tab':
        case 'lineBreak':
        case 'nbSpace':
        case 'fwSpace':
          if (inText && p && !p.deleted)
            p.text += name === 'tab' ? '\t' : name === 'lineBreak' ? '\n' : ' ';
          break;
      }
      if (TEXT.has(name)) {
        inText++;
        if (name === 'subText' && p) p.text += '(';
      }
      marks.push(made);
    },
    text(value) {
      const p = top()?.p;
      if (!skip && inText && p && !p.deleted) p.text += value;
    },
    close(name) {
      if (skip) {
        skip--;
        return;
      }
      const made = marks.pop();
      if (TEXT.has(name)) {
        inText--;
        if (name === 'subText' && top()?.p) top().p.text += ')';
      }
      if (!made) return;
      frames.pop();
      const parent = made.parent ?? { blocks: out };
      switch (made.kind) {
        case 'p': {
          const text = made.text.trim();
          if (text) {
            stats.paragraphs++;
            const level = !made.parent && made.style;
            parent.blocks.push(
              level ? `${'#'.repeat(level)} ${oneLine(text)}` : text,
            );
          }
          parent.blocks.push(...made.blocks);
          break;
        }
        case 'tc': {
          if (made.parent.row < 0) made.parent.row = 0;
          const [row = made.parent.row, col = made.parent.col] = made.at ?? [];
          made.parent.col += made.cs;
          if (row < MAX_ROWS && col < MAX_COLS)
            made.parent.cells.push({ row, col, blocks: made.blocks });
          else stats.dropped = true;
          break;
        }
        case 'tbl':
          parent.blocks.push(...made.blocks); // the caption
          if (made.cells.length) {
            const rendered = renderTable(made.cells, made.inCell, stats);
            if (rendered) parent.blocks.push(rendered);
          }
          break;
        case 'box':
          parent.blocks.push(...made.blocks);
          break;
        case 'note': {
          const text = oneLine(made.blocks.join(' '));
          if (text && parent.p) parent.p.text += `[${text}]`;
          break;
        }
      }
    },
  });
}

const numeric = (name) => Number(/(\d+)\.xml$/i.exec(name)[1]);

// Returns { text (whole, uncut), dropped (table cells over the limits), sections, paragraphs, tables, images }; throws DocError.
export async function hwpxToMarkdown(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf)
    throw new DocError('unsupported_format'); // HWP 5 compound file
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b)
    throw new DocError('unsupported_format');
  const zip = openZip(bytes);
  const { entries } = zip;
  const read = async (name) => {
    const found = entries.get(name);
    return found ? new TextDecoder().decode(await readEntry(zip, found)) : null;
  };
  const manifest = await read('META-INF/manifest.xml');
  if (manifest?.includes('encryption-data'))
    throw new DocError('document_encrypted');
  const mime = (await read('mimetype'))?.trim();
  let sections = [...entries.keys()]
    .filter((name) => /^Contents\/section\d+\.xml$/i.test(name))
    .sort((a, b) => numeric(a) - numeric(b));
  const hpf = await read('Contents/content.hpf');
  if (mime !== 'application/hwp+zip' && hpf === null && !sections.length)
    throw new DocError('unsupported_format');
  if (hpf !== null) {
    const hrefs = new Map();
    const spine = [];
    scan(hpf, {
      open(name, attrs) {
        if (name === 'item') hrefs.set(attrs.id, attrs.href);
        else if (name === 'itemref') spine.push(attrs.idref);
      },
      close() {},
      text() {},
    });
    const ordered = spine
      .map((id) => hrefs.get(id))
      .filter((href) => entries.has(href) && /section\d+\.xml$/i.test(href));
    if (ordered.length) sections = ordered;
  }
  if (!sections.length) throw bad();
  const header = await read('Contents/header.xml');
  const levels = header === null ? new Map() : readStyles(header);
  const out = [];
  const stats = {
    paragraphs: 0,
    tables: 0,
    images: 0,
    area: 0,
    dropped: false,
  };
  for (const name of sections) convert(await read(name), levels, out, stats);
  const { area, ...counts } = stats;
  return { text: out.join('\n\n'), sections: sections.length, ...counts };
}
