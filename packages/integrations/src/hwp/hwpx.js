// HWPX (OWPML, a ZIP of XML parts) to Markdown. Element and attribute names (confirmed against neolord0/hwpxlib's ElementNames and
// AttributeNames, read not copied): hp:p styleIDRef, hp:t with hp:tab / hp:lineBreak / hp:nbSpace / hp:fwSpace, hp:tbl > hp:tr >
// hp:tc with hp:cellAddr colAddr/rowAddr and hp:cellSpan colSpan/rowSpan, hp:subList, hp:drawText, hp:footNote, hp:endNote,
// hp:header, hp:footer, hp:equation > hp:script, hp:pic, and in header.xml hh:style id/name/engName; in content.hpf
// opf:item id/href and opf:spine > opf:itemref idref.
// 본 제품은 한글과컴퓨터의 글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
import { DocError, fileKind, openZip, readEntry } from './zip.js';

const MAX_DEPTH = 200;
const MAX_ROWS = 5000;
const MAX_COLS = 200;
const MAX_CELLS = 200000; // collected cells, and separately grid positions, over the whole document
// `default` is the fallback of an hp:switch, whose hp:case holds the same content.
const SKIP = new Set(['header', 'footer', 'hiddenComment', 'default']);
const NUMBERED = new Set(['TABLE', 'PICTURE', 'EQUATION']);
const SHAPES = new Set([
  'rect',
  'ellipse',
  'arc',
  'polygon',
  'curve',
  'line',
  'connectLine',
  'container',
]);
const CAPTIONED = new Set(['btn', 'checkBtn', 'radioBtn']); // form controls: the caption is an attribute
// The elements whose character data is document text: a run's text, an equation, 덧말 (a word and its annotation) and a form field.
const TEXT = new Set(['t', 'script', 'mainText', 'subText', 'text']);
const bad = () => new DocError('invalid_document');
// push(...list) would overflow the stack on a document-sized list
const append = (to, from) => {
  for (const block of from) to.push(block);
};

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
// open(name, attrs, selfClosing), close(name), text(string); throws DocError on malformed markup, which includes any DOCTYPE or
// entity declaration (a `<!` that opens neither a comment nor CDATA).
function scan(xml, { open, close, text }) {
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

// Heading levels: by style id from the 개요 1..n / Outline n styles, and by paraPr id from paragraph shapes in the outline.
function readHeadings(xml) {
  const styles = new Map();
  const shapes = new Map();
  let shape;
  scan(xml, {
    open(name, attrs) {
      if (name === 'paraPr') shape = attrs.id;
      else if (name === 'heading' && attrs.type === 'OUTLINE')
        shapes.set(shape, Math.min((int(attrs.level) ?? 0) + 1, 6));
      if (name !== 'style') return;
      const match =
        /^개요 ?(\d{1,2})$/.exec(String(attrs.name).slice(0, 20)) ??
        /^outline ?(\d{1,2})$/i.exec(String(attrs.engName).slice(0, 20));
      if (match && Number(match[1]) > 0)
        styles.set(attrs.id, Math.min(Number(match[1]), 6));
    },
    close() {},
    text() {},
  });
  return { styles, shapes };
}

const oneLine = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .join(' ')
    .trim();
const cellText = (blocks) =>
  blocks
    .join('<br>')
    .replaceAll('\\', '\\\\')
    .replaceAll('\n', '<br>')
    .replaceAll('|', '\\|');

// Cells are { row, col, blocks }, only those with content; `count` is every cell, `height` and `width` the extent they and their spans
// reach. A 1x1 table is its content; a table inside a cell is flattened to plain lines, because the
// outer cell escapes newlines and pipes. The grid also covers the rows and columns that only merged cells reach, but never more
// than the table declares or the absolute limits; a cell outside it is dropped. Rows are built as they are written, and an empty
// one is a repeated string, so a sparse table costs what its cells cost.
function renderTable(
  {
    cells,
    count,
    height,
    width,
    inCell: nested,
    rows: maxRows = Infinity,
    cols: maxCols = Infinity,
  },
  stats,
) {
  if (count === 1) return cells[0].blocks.join('\n\n');
  const fullRows = Math.min(height, maxRows);
  const fullCols = Math.min(width, maxCols);
  if (fullRows > MAX_ROWS || fullCols > MAX_COLS) stats.dropped = true;
  const rows = Math.min(fullRows, MAX_ROWS);
  const cols = Math.min(fullCols, MAX_COLS);
  if (stats.area + rows * cols > MAX_CELLS) {
    stats.dropped = true;
    return '';
  }
  stats.area += rows * cols;
  const byRow = new Map();
  for (const cell of cells) {
    if (cell.row >= rows || cell.col >= cols) stats.dropped = true;
    else if (byRow.has(cell.row)) byRow.get(cell.row)[cell.col] = cell.blocks;
    else
      byRow.set(
        cell.row,
        Object.assign(Array(cols).fill([]), { [cell.col]: cell.blocks }),
      );
  }
  const empty = nested
    ? Array(cols).fill('').join(' / ')
    : `|${'  |'.repeat(cols)}`;
  const lines = [];
  for (let row = 0; row < rows; row++) {
    const found = byRow.get(row);
    if (!found) lines.push(empty);
    else if (nested)
      lines.push(found.map((blocks) => oneLine(blocks.join(' '))).join(' / '));
    else lines.push(`| ${found.map(cellText).join(' | ')} |`);
  }
  if (!nested) lines.splice(1, 0, `| ${Array(cols).fill('---').join(' | ')} |`);
  return lines.join('\n');
}

// One section part: appends its blocks to `out` and counts into `stats`.
function convert(xml, { styles, shapes }, out, stats) {
  const frames = [];
  const top = () => frames[frames.length - 1];
  let skip = 0;
  let inText = 0;
  // Open deletions by id: a deletion runs from deleteBegin to the deleteEnd with its id, across runs and paragraphs, and an inner
  // one ending does not end the outer one.
  const deletions = new Set();
  let depth = 0;
  let roots = 0;
  const entry = (kind, extra) => {
    const parent = top();
    const frame = { kind, parent, blocks: [], ...extra };
    frame.p = kind === 'p' ? frame : parent?.p;
    frame.inCell = parent?.inCell || parent?.kind === 'tc';
    frames.push(frame);
    return frame;
  };
  const add = (p, text) => {
    if (p && !deletions.size) p.text += text;
  };
  // The text so far becomes a block, so what follows an inline table or shape stays after it.
  const flush = (p) => {
    const text = p.text.trim();
    p.text = '';
    if (!text) return;
    stats.paragraphs++;
    p.blocks.push(
      !p.parent && p.level ? `${'#'.repeat(p.level)} ${oneLine(text)}` : text,
    );
  };
  const marks = []; // per open element: the frame it made, or null
  scan(xml, {
    open(name, attrs) {
      if (!depth++ && (roots++ || name !== 'sec')) throw bad(); // exactly one root, `sec`
      // Memos (comments on the text) are not the document; the scanner closes a self-closing tag too, so every open is paired.
      if (
        skip ||
        SKIP.has(name) ||
        (name === 'fieldBegin' && attrs.type === 'MEMO')
      ) {
        skip++;
        return;
      }
      let made = null;
      const p = top()?.p;
      switch (name) {
        case 'p':
          made = entry('p', {
            level:
              shapes.get(attrs.paraPrIDRef) ?? styles.get(attrs.styleIDRef),
            text: '',
          });
          break;
        case 'tbl':
          if (!deletions.size) {
            stats.tables++;
            if (top()?.kind === 'p') flush(top());
          }
          made = entry('tbl', {
            cells: [],
            count: 0,
            height: 0,
            width: 0,
            row: -1,
            col: 0,
            rows: int(attrs.rowCnt) || undefined,
            cols: int(attrs.colCnt) || undefined,
          });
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
            top().at = [int(attrs.rowAddr), int(attrs.colAddr)];
          break;
        case 'cellSpan':
          if (top()?.kind === 'tc') {
            top().cs = Math.min(int(attrs.colSpan) || 1, MAX_COLS + 1);
            top().rs = Math.min(int(attrs.rowSpan) || 1, MAX_ROWS + 1);
          }
          break;
        case 'pos':
          if (top()?.kind === 'shape') top().inline = attrs.treatAsChar === '1';
          break;
        case 'drawText':
        case 'footNote':
        case 'endNote':
          made = entry(name === 'drawText' ? 'box' : 'note');
          break;
        case 'textart':
          add(p, attrs.text ?? '');
          break;
        case 'compose':
          add(p, attrs.composeText ?? '');
          break;
        case 'autoNum': // the number in a caption: 표 3, 그림 1
          if (NUMBERED.has(attrs.numType)) add(p, attrs.num ?? '');
          break;
        // Change tracking: text marked as deleted is not part of the document.
        case 'deleteBegin':
          deletions.add(`${attrs.Id}/${attrs.TcId}`);
          break;
        case 'deleteEnd':
          deletions.delete(`${attrs.Id}/${attrs.TcId}`);
          break;
        case 'pic':
          if (!deletions.size) stats.images++;
          break;
        case 'tab':
        case 'lineBreak':
        case 'nbSpace':
        case 'fwSpace':
          if (inText)
            add(p, name === 'tab' ? '\t' : name === 'lineBreak' ? '\n' : ' ');
          break;
      }
      // A picture's or an equation's only blocks are its caption, which never sits in the line.
      const captionOnly = name === 'pic' || name === 'equation';
      if (SHAPES.has(name) || captionOnly)
        made = entry('shape', { captionOnly });
      if (CAPTIONED.has(name)) add(p, attrs.caption ?? '');
      if (TEXT.has(name)) {
        inText++;
        if (name === 'subText') add(p, '(');
      }
      marks.push(made);
    },
    text(value) {
      if (!skip && inText) add(top()?.p, value);
    },
    close(name) {
      depth--;
      if (skip) {
        skip--;
        return;
      }
      const made = marks.pop();
      if (TEXT.has(name)) {
        inText--;
        if (name === 'subText') add(top()?.p, ')');
      }
      if (!made) return;
      frames.pop();
      const parent = made.parent ?? { blocks: out };
      switch (made.kind) {
        case 'p':
          flush(made);
          append(parent.blocks, made.blocks);
          break;
        case 'tc': {
          const table = made.parent;
          if (table.row < 0) table.row = 0;
          const [row = table.row, col = table.col] = made.at ?? [];
          table.col += made.cs;
          table.count++;
          table.height = Math.max(table.height, row + made.rs);
          table.width = Math.max(table.width, col + made.cs);
          if (made.blocks.length) {
            if (row < MAX_ROWS && col < MAX_COLS && stats.cells < MAX_CELLS) {
              stats.cells++;
              table.cells.push({ row, col, blocks: made.blocks });
            } else stats.dropped = true;
          }
          break;
        }
        case 'tbl':
          append(parent.blocks, made.blocks); // the caption
          if (made.cells.length) {
            const rendered = renderTable(made, stats);
            if (rendered) parent.blocks.push(rendered);
          }
          break;
        case 'box':
          append(parent.blocks, made.blocks);
          break;
        // A shape's text: one paragraph in a shape that sits in the line (or is a lone drop-cap) stays in the line, else a block here.
        case 'shape': {
          if (!made.blocks.length) break; // an empty shape does not split its paragraph
          const lone =
            made.blocks.length === 1 && !made.blocks[0].includes('\n');
          if (
            parent.kind === 'p' &&
            lone &&
            !made.captionOnly &&
            (made.inline || made.blocks[0].length === 1)
          )
            add(parent, made.blocks[0]);
          else {
            if (parent.kind === 'p') flush(parent);
            append(parent.blocks, made.blocks);
          }
          break;
        }
        case 'note': {
          const text = oneLine(made.blocks.join(' '));
          if (text) add(parent.p, `[${text}]`);
          break;
        }
      }
    },
  });
  if (roots !== 1) throw bad();
  if (deletions.size) stats.dropped = true;
}

const numeric = (name) => Number(/(\d+)\.xml$/i.exec(name)[1]);

// Returns { text (whole, uncut), dropped (table cells over the limits), sections, paragraphs, tables, images }; throws DocError.
export async function hwpxToMarkdown(bytes) {
  if (fileKind(bytes) !== 'zip') throw new DocError('unsupported_format'); // HWP 5 is a compound file
  const zip = openZip(bytes);
  const { entries } = zip;
  const read = async (name) => {
    const found = entries.get(name);
    return found ? new TextDecoder().decode(await readEntry(zip, found)) : null;
  };
  const manifest = await read('META-INF/manifest.xml');
  if (manifest !== null) {
    let encrypted = false;
    scan(manifest, {
      open: (name) => (encrypted ||= name === 'encryption-data'),
      close() {},
      text() {},
    });
    if (encrypted) throw new DocError('document_encrypted');
  }
  const mime = (await read('mimetype'))?.trim();
  let sections = [...entries.keys()]
    .filter((name) => /^Contents\/section\d+\.xml$/i.test(name))
    .sort((a, b) => numeric(a) - numeric(b));
  const hpf = await read('Contents/content.hpf');
  if (mime !== 'application/hwp+zip' && hpf === null && !sections.length)
    throw new DocError('unsupported_format');
  if (hpf !== null) {
    const hrefs = new Map();
    const spine = new Set(); // an id named twice counts once
    scan(hpf, {
      open(name, attrs) {
        if (name === 'item') hrefs.set(attrs.id, attrs.href);
        else if (name === 'itemref') spine.add(attrs.idref);
      },
      close() {},
      text() {},
    });
    // An href is from the archive root (a leading ./ is the same) or, as writers differ, relative to Contents/; one the spine does
    // not name still follows, in numeric order.
    const known = new Set(sections);
    const named = new Set();
    for (const id of spine) {
      const href = String(hrefs.get(id)).replace(/^(\.\/)+/, '');
      for (const path of [href, `Contents/${href}`])
        if (known.has(path)) {
          named.add(path);
          break;
        }
    }
    sections = [...named, ...sections.filter((name) => !named.has(name))];
  }
  if (!sections.length) throw bad();
  const header = await read('Contents/header.xml');
  const headings = readHeadings(header ?? '');
  const out = [];
  const stats = {
    paragraphs: 0,
    tables: 0,
    images: 0,
    area: 0,
    cells: 0,
    dropped: false,
  };
  for (const name of sections) convert(await read(name), headings, out, stats);
  const { area, cells, ...counts } = stats;
  return { text: out.join('\n\n'), sections: sections.length, ...counts };
}
