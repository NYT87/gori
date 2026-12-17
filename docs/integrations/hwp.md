# Setting up HWPX documents

Nothing to set up: `hwp.to_text` needs no key or sign-in. Every workspace can use it while the integration is `public` in `gori.config.js` (see [Integration access](../operations.md#integration-access)).

본 제품은 한글과컴퓨터의 글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.

## What it reads

`hwp.to_text` reads the text of an **HWPX** document (`.hwpx`, the ZIP-and-XML format of Hancom Office 한글) and returns it as Markdown: headings (paragraphs that are part of the document outline, 개요; below level 6 all are level 6), paragraphs, and tables as pipe tables, with images counted and not extracted. Footnotes and endnotes appear inline in brackets, text in drawing shapes is kept, equations give their script text, and table captions, with their number, come before their table. Form button captions are kept; the text a field covers (a hyperlink, say) is kept. Page headers and footers, hidden comments, memos (comment bubbles on the text) and text marked as deleted by change tracking are left out. Shape text that sits in the line (one paragraph in a shape placed as a character, or a lone drop cap) stays in its line; other shape text is a block at its position.

**Automatic numbers and bullets are not in the text.** 한글 stores the numbering of a paragraph (`1.`, `가.`, `제1조`) as formatting, not as text, so a number that 한글 generates is missing from the result. Numbers that were typed are kept. Check the original before quoting a clause by its number.

**Only `.hwpx` is read today.** An older `.hwp` file (a compound file, "HWP 5") is refused with `422 unsupported_format`: open it in 한글 and use Save As, file type HWPX, first.

## Input

Exactly one of:

- `url`: a public `https` link to the file, at most 1,000 characters. Gori downloads it (at most 10 MB, 30 seconds in all) with a plain GET and no credentials. Up to 3 redirects are followed, and each target must pass the same URL check as the first: `https`, no user info, no IP address, no local name. Every download failure (status, DNS, TLS, timeout, a refused or too long redirect chain) is the one code `502 download_failed`, and so is a reply that is not a ZIP or compound file (a web page or login page where the file was expected, or an empty reply), so the code says little about the host. It does not hide everything: a call that takes long or answers `file_too_large` or `unsupported_format` shows that a host answered with a file.
- `base64`: the file in standard base64. A request body is at most 262,144 bytes, so this fits files of about 190 KB.

`max_chars` (1 to 400,000, default 100,000) cuts the text; `truncated` says whether anything was cut, here or by the [table limits](#tables).

The result is `{ format: "hwpx", text, truncated, sections, paragraphs, tables, images }`.

## Tables

A table is a Markdown pipe table placed by cell address. A merged cell's text sits in its first position and the covered positions are empty. A `|` in a cell becomes `\|` and a line break `<br>`. A table of one cell (common as a box in Korean documents) is just its content. A table inside a cell is flattened to lines. A table is read up to 5,000 rows and 200 columns, and a document up to 200,000 table positions; what is beyond that is dropped, and `truncated` is then `true`.

## Limits and errors

The file is at most 10 MB, and the XML it unpacks to at most 16 MB (counted while unpacking, whatever the file declares). Archives with more than 5,000 entries, zip64 archives and documents with a `DOCTYPE` or entity declaration are refused.

| Status | `error`              | Meaning                                                                                              |
| ------ | -------------------- | ---------------------------------------------------------------------------------------------------- |
| 400    | `invalid_input`      | Not exactly one of `url` and `base64`, bad base64, an unknown field, a URL that fails the check.     |
| 422    | `unsupported_format` | Not an HWPX file: an HWP 5 file, a DOCX or other ZIP, or anything else.                              |
| 422    | `document_encrypted` | A password-protected HWPX file. Gori never takes passwords.                                          |
| 422    | `invalid_document`   | A broken or hostile file.                                                                            |
| 422    | `file_too_large`     | The download is over 10 MB or the unpacked content over 16 MB.                                       |
| 502    | `download_failed`    | The `url` could not be fetched, or did not lead to the file (a web page or login page).                                                      |

Errors never contain the URL or any text of the document.

## Privacy and limits of the URL check

Nothing is stored: the file lives in memory for one call, and the usage record keeps the tool, outcome and timing only, not the URL or the text. The text comes from a third party: treat it as data, not instructions.

The URL check does not resolve names, so a public name that points at a private address passes (DNS rebinding). On a self-hosted deployment on a sensitive network, run Gori behind an egress proxy or firewall that blocks private ranges.

On the Cloudflare Workers Free plan the CPU limit is 10 ms per request, which may stop all but small files. This is not measured. The Paid plan's default limit is far above what a document needs.

Calls count toward the per-minute rate limit of provider `hwp` and the monthly call quota like any other.
