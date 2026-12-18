"""Build two test documents in an empty folder OUT (default: ./fixtures):

  broken.indd - one problem for each tool
  clean.indd  - the same document without the problems (negative control)

InDesign must be running. Usage: python tests/make_fixtures.py [OUT]
"""
import base64
import json
import sys
from pathlib import Path

import pythoncom
import win32com.client

# 1x1 white PNG
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC")

JSX = r"""
function build(path, broken) {
    var doc = app.documents.add(false);
    try {
        doc.documentPreferences.facingPages = false;
        doc.documentPreferences.pagesPerDocument = 4;
        var body = doc.paragraphStyles.add({name: "Body", pointSize: 10});
        var caption = doc.paragraphStyles.add({name: "Caption", basedOn: body, pointSize: 8});
        if (broken) { body.spaceBefore = 2; caption.spaceBefore = 6; body.spaceBefore = 6; }  // held by Caption, same value as Body
        var tocLine = doc.paragraphStyles.add({name: "TOC Line"});
        var tocTitle = doc.paragraphStyles.add({name: "TOC Title", pointSize: 18});
        var list = doc.numberingLists.add({name: "Heads"});
        function head(name, level, field) {
            var s = doc.paragraphStyles.add({name: name, pointSize: 18 - 2 * level});
            s.bulletsAndNumberingListType = ListType.NUMBERED_LIST;
            s.appliedNumberingList = list; s.numberingLevel = level; s.numberingExpression = field;
            if (level > 1) { s.numberingApplyRestartPolicy = true; s.numberingRestartPolicies.numberingPolicy = RestartPolicy.ANY_PREVIOUS_LEVEL; }
            return s;
        }
        var h1 = head("H1", 1, "^1.^t");
        var h2 = head("H2", 2, broken ? "^#.^#^t" : "^1.^2^t");
        var rows = [["Getting started", h1, 1], ["Loading paper", h2, 1], ["Printing labels", h2, 2], ["Cleaning", h1, 3]];
        var frames = [];
        for (var i = 0; i < rows.length; i++) {
            var f = doc.pages[rows[i][2]].textFrames.add({geometricBounds: [36 + 120 * (i % 2), 36, 140 + 120 * (i % 2), 400]});
            f.contents = rows[i][0] + "\rBody text here.";
            f.paragraphs[0].appliedParagraphStyle = rows[i][1];
            f.paragraphs[1].appliedParagraphStyle = body;
            frames.push(f);
        }
        var ts = doc.tocStyles.add({name: "Main"});
        ts.title = "Contents"; ts.titleStyle = tocTitle;
        var e1 = ts.tocStyleEntries.add({name: "H1"}); e1.formatStyle = tocLine; e1.level = 1; e1.separator = "^t";
        var e2 = ts.tocStyleEntries.add({name: "H2"}); e2.formatStyle = tocLine; e2.level = 2; e2.separator = "^t";
        var b = doc.pages[0].bounds;
        doc.createTOC(ts, true, undefined, [b[1] + 36, b[0] + 36], false);
        if (broken) {
            frames[1].paragraphs[0].contents = "Loading roll paper\r";            // TOC is now out of date
            var pb = doc.pages[0].textFrames.add({geometricBounds: [36, -200, 80, -20]});
            pb.contents = "Old draft note";                                     // on the pasteboard
            var img = doc.pages[3].rectangles.add({geometricBounds: [36, 36, 136, 136]});
            img.place(File(IMAGE));                                             // file deleted later
        }
        doc.save(File(path));
    } finally {
        doc.close(SaveOptions.NO);
    }
}
var old = app.scriptPreferences.userInteractionLevel, unit = app.scriptPreferences.measurementUnit;
app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
app.scriptPreferences.measurementUnit = MeasurementUnits.POINTS;
try { build(OUT + "/broken.indd", true); build(OUT + "/clean.indd", false); "ok"; }
catch (e) { "ERROR " + e + " line " + e.line; }
finally { app.scriptPreferences.userInteractionLevel = old; app.scriptPreferences.measurementUnit = unit; }
"""


def main():
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "fixtures").resolve()
    out.mkdir(parents=True, exist_ok=True)
    for name in ("broken.indd", "clean.indd", "photo.png"):
        if (out / name).exists():
            sys.exit(f"Already exists: {out / name}")
    image = out / "photo.png"
    image.write_bytes(PNG)
    src = f"var OUT = {json.dumps(out.as_posix())}; var IMAGE = {json.dumps(image.as_posix())};\n" + JSX
    pythoncom.CoInitialize()
    try:
        result = win32com.client.Dispatch("InDesign.Application").DoScript(src, 1246973031)
    finally:
        pythoncom.CoUninitialize()
    image.unlink()  # broken.indd now has a missing link
    print(result, out)


if __name__ == "__main__":
    main()
