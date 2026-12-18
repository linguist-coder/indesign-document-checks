"""Run every tool on broken.indd and clean.indd and print the results."""
import json, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))
import server as s  # noqa: E402
from mcp.server.mcpserver.exceptions import ToolError  # noqa: E402

folder = Path(sys.argv[1] if len(sys.argv) > 1 else "fixtures").resolve()
for doc in ("broken.indd", "clean.indd"):
    path = str(folder / doc)
    print("#####", doc)
    for name, call in [("numbering", lambda: s.check_heading_numbering(path)),
                       ("toc", lambda: s.check_table_of_contents(path)),
                       ("links", lambda: s.list_link_problems(path)),
                       ("pasteboard", lambda: s.list_pasteboard_items(path)),
                       ("overrides", lambda: s.list_style_overrides(path)),
                       ("overrides Caption", lambda: s.list_style_overrides(path, "Caption"))]:
        try:
            r = call()["result"]
        except ToolError as e:
            r = "ToolError: " + str(e)
        print("--", name, "|", r if isinstance(r, str) else json.dumps(r, ensure_ascii=False))
# export_idml: writes once, then refuses to overwrite. The exported IDML is then read as input.
target = folder / f"export-test-{int(time.time())}.idml"  # new name every run, nothing is deleted
for attempt in (1, 2):
    try:
        print(f"-- export_idml attempt {attempt} |", s.export_idml(str(folder / "broken.indd"), str(target))["result"])
    except ToolError as e:
        print(f"-- export_idml attempt {attempt} | ToolError: {e}")
print("-- pasteboard on the exported IDML |", json.dumps(s.list_pasteboard_items(str(target))["result"]))
try:
    s.list_style_overrides(str(folder / "broken.indd"), "No such style")
except ToolError as e:
    print("-- style that does not exist | ToolError:", e)
print("documents left open:", s.list_open_documents())
