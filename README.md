# indesign-document-checks

A Claude Code plugin with a local MCP server that checks an InDesign document and reports what it finds. Ask Claude "check this document before export" and it reads heading numbering, the table of contents, links, the pasteboard and style settings. It changes nothing in the document.

The checks come from my free InDesign scripts. Three call the same checking functions as the original scripts, without their alerts and dialogs:

| Tool | What it reports | Script |
|---|---|---|
| `check_heading_numbering` | Number fields and restart settings that give 2.2.2, 0.1, 1.0.1 or 3.3 after chapter 3, paragraphs whose numbering differs from their style, skipped levels | [indesign-numbering-check](https://github.com/linguist-coder/indesign-numbering-check) |
| `check_table_of_contents` | Headings missing from the TOC, page numbers that moved, TOC lines with no heading | [indesign-toc-check](https://github.com/linguist-coder/indesign-toc-check) |
| `list_style_overrides` | Settings a style holds itself instead of taking them from its Based On style, including ones with the same value as the parent | [indesign-style-overrides](https://github.com/linguist-coder/indesign-style-overrides) |
| `list_link_problems` | Missing, modified and inaccessible links with their stored path and page | [indesign-missing-links-report](https://github.com/linguist-coder/indesign-missing-links-report) (rewritten) |
| `list_pasteboard_items` | Objects on the pasteboard: type, spread, layer, text. Objects anchored in text are not listed separately. | [indesign-pasteboard-cleaner](https://github.com/linguist-coder/indesign-pasteboard-cleaner) (lists objects, deletes nothing) |
| `list_open_documents` | Open documents with path, unsaved changes and page count | |
| `export_idml` | Writes an IDML file next to the .indd. Never overwrites a file. | [indesign-export-idml](https://github.com/linguist-coder/indesign-export-idml) (one document) |

To delete pasteboard objects, use [indesign-pasteboard-mcp](https://github.com/linguist-coder/indesign-pasteboard-mcp). It works on a copy.

## What you need

- Windows with InDesign running. Tested with InDesign 2027 (22.0). The server talks to InDesign through Windows COM, so it does not work on a Mac.
- With two versions of InDesign installed, the server talks to the one registered as `InDesign.Application`. Starting another version can change that. To pick one, set `INDESIGN_PROGID` (for example `InDesign.Application.2027`) before you start Claude Code.
- [Claude Code](https://code.claude.com/docs/en/overview) 2.1.275 or later
- [uv](https://docs.astral.sh/uv/) (`winget install astral-sh.uv`). Open a new PowerShell window afterwards, check `uv --version`, and start Claude Code from there. The first start installs `mcp`, `pywin32` and their dependencies.

## Install

In Claude Code, type:

```
/plugin install indesign-document-checks --marketplace linguist-coder/idml-precheck
```

Then ask, for example:

- "Check the open InDesign document before I export it."
- "Is the table of contents in C:\Jobs\manual.indd up to date?"
- "Which settings does the Caption style hold itself?"

Name an open document, or the full path of an .indd or .idml file. If two open documents have the same name, give the full path. An open document is read with its unsaved changes and stays open. A file that is not open is opened without a window, and the server tries to close it without saving. If that fails, the tool says so.

## What Claude sees

The tools send Claude their findings, not the document: heading text, TOC lines, short paragraph excerpts, paths of documents and links, text on the pasteboard, and style names and values. No page images are made. Use it only with documents you may share with your AI provider.

The style check exports a temporary IDML file and unpacks it in your temp folder. It tries to delete the IDML file and the unpacked folder. If that fails, the tool reports the file or folder that may remain on disk.

## Tests

`tests/make_fixtures.py` builds two documents in an empty folder: `broken.indd` with one problem for each check, and `clean.indd` without them. `tests/run_all.py` runs the five checks on both. It then exports `broken.indd` to a new IDML twice (the second time must be refused), runs the pasteboard check on that IDML, and asks for a style that does not exist. In InDesign 22.0 every check found its problem in `broken.indd` and reported nothing in `clean.indd`, except the style check, which lists the one setting both files hold on purpose (Caption size 8 pt, Body 10 pt).

```powershell
uv run python tests\make_fixtures.py fixtures
uv run python tests\run_all.py fixtures
```

## License

MIT. The scripts in `server/vendor` are copies of the repositories linked above, also MIT.
