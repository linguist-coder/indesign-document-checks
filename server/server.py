"""MCP server: read-only checks on InDesign documents, plus IDML export. Windows, stdio.

Each tool runs one ExtendScript in the InDesign that is already running, over COM.
The scripts in vendor/ are the free scripts from github.com/linguist-coder, unchanged;
only the line that shows their alert is left out.
"""
import json
import os
from pathlib import Path
from typing import Annotated

import pythoncom
import win32com.client
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import Field

HERE = Path(__file__).resolve().parent
TOOLS = (HERE / "tools.jsx").read_text(encoding="ascii")
JAVASCRIPT = 1246973031
PROGID = os.environ.get("INDESIGN_PROGID", "InDesign.Application")

READ_ONLY = ToolAnnotations(readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False)
DOCUMENT = ("Name of an open document, or the full path of an .indd or .idml file. "
            "Leave empty when only one document is open. A file that is not open is opened "
            "without a window and closed without saving.")

Document = Annotated[str, Field(description=DOCUMENT)]

server = MCPServer("indesign-document-checks")


def vendor(name, cut_from=None, prefix=""):
    text = (HERE / "vendor" / name).read_text(encoding="ascii")
    if cut_from:
        text = text[: text.rindex(cut_from)]
    return prefix + text.replace("#target indesign", "") + "\n"


LIBS = {
    "numbering": lambda: vendor("CheckNumbering.jsx", "if (app.documents.length)"),
    "toc": lambda: vendor("CheckTOC.jsx", "if (app.documents.length)"),
    "overrides": lambda: vendor("StyleOverrides.jsx", prefix="var STYLE_OVERRIDES_TEST = true;\n"),
}


def run(action, **args):
    args["action"] = action
    source = "var ARGS = " + json.dumps(args, ensure_ascii=True) + ";\n"
    source += LIBS[action]() if action in LIBS else ""
    source += TOOLS
    pythoncom.CoInitialize()
    try:
        app = win32com.client.Dispatch(PROGID)
        raw = app.DoScript(source, JAVASCRIPT)
    except pythoncom.com_error as e:
        raise ToolError(f"InDesign did not answer. Start InDesign and try again. ({e})") from e
    finally:
        pythoncom.CoUninitialize()
    reply = json.loads(raw)
    if not reply["ok"]:
        raise ToolError(reply["error"])
    return reply["data"]


@server.tool(title="List open InDesign documents", annotations=READ_ONLY)
def list_open_documents() -> list:
    """Documents open in InDesign: name, path, whether they have unsaved changes, page count."""
    return run("list_documents")


@server.tool(title="Check heading numbering", annotations=READ_ONLY)
def check_heading_numbering(document: Document = "") -> dict:
    """Find the settings that break multi-level heading numbers (2.2.2, 0.1, 3.3 after chapter 3,
    1.0.1): Number fields, restart settings, paragraphs whose numbering differs from their style,
    and skipped levels. Reads story text and top-level table cells. Changes nothing."""
    return run("numbering", document=document)


@server.tool(title="Check the table of contents", annotations=READ_ONLY)
def check_table_of_contents(document: Document = "") -> dict:
    """Compare the table of contents with the headings it was built from: headings missing from it,
    page numbers that moved, and lines whose heading no longer exists. If the TOC style includes
    book documents, open the book first. Changes nothing."""
    return run("toc", document=document)


@server.tool(title="List missing and modified links", annotations=READ_ONLY)
def list_link_problems(document: Document = "") -> dict:
    """Linked files that are missing, modified on disk, or inaccessible, with the stored path and page."""
    return run("links", document=document)


@server.tool(title="List pasteboard objects", annotations=READ_ONLY)
def list_pasteboard_items(document: Document = "") -> dict:
    """Top-level objects that sit on the pasteboard instead of a page: type, spread, layer, text."""
    return run("pasteboard", document=document)


@server.tool(title="List settings a style holds itself", annotations=READ_ONLY)
def list_style_overrides(document: Document = "", style: Annotated[str, Field(description="Style to show in full. Empty lists all styles.")] = "") -> dict:
    """Settings a paragraph or character style holds itself instead of taking them from its Based On
    style, including ones whose value matches the parent (they stop following the parent).
    Without style: one line per style with counts. With style (for example "Paragraph: Heads:H2"
    or just "H2"): every setting with its value and the parent's value. Reads a temporary IDML
    export; the document is not changed."""
    return run("overrides", document=document, style=style)


@server.tool(title="Export IDML", annotations=ToolAnnotations(
    readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False))
def export_idml(document: Document = "", output_path: Annotated[str, Field(description="Full path of the .idml to write. Empty writes next to the .indd.")] = "") -> dict:
    """Export the document to IDML. By default next to the .indd with the same name. Never overwrites
    an existing file. The document itself is not changed."""
    return run("export_idml", document=document, output_path=output_path)


if __name__ == "__main__":
    server.run("stdio")
