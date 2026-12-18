---
name: check-indesign-document
description: Check an InDesign document before export or handoff with the indesign-document-checks tools - heading numbering, table of contents, missing links, pasteboard objects and style settings.
---

# Check an InDesign document

Use the `indesign-document-checks` MCP tools. They read the document and change nothing, except `export_idml`, which writes a new file and never overwrites one.

1. If the user did not name a document, call `list_open_documents`. With more than one open, ask which one.
2. Run the checks that fit the request. For "check before export" or a general check, run all five: `check_heading_numbering`, `check_table_of_contents`, `list_link_problems`, `list_pasteboard_items`, `list_style_overrides`.
3. Report what each check found, in the tool's own terms. Do not fix anything in the document. Tell the user where to fix it in InDesign (for example Paragraph Style Options > Bullets and Numbering, or Layout > Update Table of Contents).
4. The table of contents check compares text and page numbers. If the TOC was edited by hand, some lines will not match on purpose. Say so instead of calling them errors.
5. A pasteboard object is not always a mistake (notes, spare art). List them and let the user decide.
