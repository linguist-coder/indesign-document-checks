// CheckNumbering.jsx - find the settings that break multi-level heading numbers.
// Reads the numbered paragraph styles and numbered paragraphs in the active
// document and reports:
//   - a number field that repeats ^# (shows 2.2.2 instead of 1.1.2)
//   - a number field without its own level (an empty chapter field gave 0.1, 0.2)
//   - a level that does not restart after the level above it (3.3 after chapter 3)
//   - a placeholder for a level that no style or paragraph in the list uses
// and, in the text, paragraphs whose numbering differs from their style
// and headings that skip a level within a story (chapter followed by level 3).
// Reads story text and the cells of top-level tables, in reading order.
// Does not read footnotes or tables nested in cells.
// Changes nothing.

var MAX_LINES = 20;

function stylePath(s) {
    var parts = [s.name], p = s.parent;
    while (p && p.constructor.name === "ParagraphStyleGroup") { parts.unshift(p.name); p = p.parent; }
    return parts.join(":");
}

function listName(l) {
    if (!l || typeof l === "string") { return "[Default]"; }
    try { return l.name; } catch (e) { return "[Default]"; }
}

function clip(s) {
    s = String(s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    return s.length > 40 ? s.substring(0, 37) + "..." : s;
}

function pageOf(p) {
    try {
        var pg = p.parentTextFrames[0].parentPage;
        return pg ? "page " + pg.name : "pasteboard";
    } catch (e) { return "overset"; }
}

function restartOf(o) {
    if (o.numberingLevel < 2) { return "-"; }
    if (!o.numberingApplyRestartPolicy) { return "off"; }
    if (o.numberingRestartPolicies.numberingPolicy == RestartPolicy.ANY_PREVIOUS_LEVEL) { return "any previous level"; }
    var lo = o.numberingRestartPolicies.numberingLowerLevel, up = o.numberingRestartPolicies.numberingUpperLevel;
    return "after level " + (lo == up ? lo : lo + "-" + up);
}

// Placeholders in a Number field: "#" or "1".."9". "^^" is a literal caret.
// The Number field with the number part rewritten as ^1.^2... up to this level.
// Text before the first number placeholder and after the last one (such as a tab) is kept.
function suggestedField(ex, lv) {
    var first = -1, last = -1, i = 0, own = [];
    while (i < ex.length) {
        if (ex.charAt(i) === "^" && i + 1 < ex.length) {
            var c = ex.charAt(i + 1);
            if (c === "#" || (c >= "1" && c <= "9")) { if (first < 0) { first = i; } last = i + 2; }
            i += 2;
        } else { i++; }
    }
    for (i = 1; i <= lv; i++) { own.push("^" + i); }
    if (first < 0) { return own.join("."); }
    return ex.substring(0, first) + own.join(".") + ex.substring(last);
}

function placeholders(ex) {
    var out = [], i = 0;
    while (i < ex.length) {
        if (ex.charAt(i) === "^" && i + 1 < ex.length) {
            var c = ex.charAt(i + 1);
            if (c === "#" || (c >= "1" && c <= "9")) { out.push(c); }
            i += 2;
        } else { i++; }
    }
    return out;
}

function has(arr, v) {
    for (var k = 0; k < arr.length; k++) { if (arr[k] === v) { return true; } }
    return false;
}

// Number field as shown in the report: unescaped ^t becomes [tab], ^^ stays.
function showField(ex) {
    var out = "", i = 0;
    while (i < ex.length) {
        if (ex.charAt(i) === "^" && i + 1 < ex.length) {
            var c = ex.charAt(i + 1);
            out += (c === "t") ? "[tab]" : "^" + c;
            i += 2;
        } else { out += ex.charAt(i); i++; }
    }
    return out;
}

// The paragraphs of a story in reading order. The cells of a table
// (top-level tables only) follow the paragraph that holds the table.
function storyParagraphs(story) {
    var out = [], ps = story.paragraphs.everyItem().getElements();
    for (var k = 0; k < ps.length; k++) {
        out.push(ps[k]);
        var tables;
        try { tables = ps[k].tables.everyItem().getElements(); } catch (e) { tables = []; }
        for (var t = 0; t < tables.length; t++) {
            var cells = tables[t].cells.everyItem().getElements();
            for (var c = 0; c < cells.length; c++) {
                if (cells[c].paragraphs.length) { out = out.concat(cells[c].paragraphs.everyItem().getElements()); }
            }
        }
    }
    return out;
}

// True when the paragraph begins with a table. InDesign gives such a
// paragraph no number, so it must not count as a heading level.
function startsWithTable(p) {
    try {
        if (!p.tables.length) { return false; }
        return p.tables[0].storyOffset.index === p.insertionPoints[0].index;
    } catch (e) { return false; }
}

function addLevel(map, list, lv) {
    if (!map[list]) { map[list] = {}; }
    map[list][lv] = true;
}

function checkNumbering(doc) {
    var i, j;
    var levels = {};   // levels used by styles or paragraphs, per list

    // 1. the text: local overrides and skipped levels
    var local = [], skips = [], seenNumbered = false;
    for (i = 0; i < doc.stories.length; i++) {
        var ps = storyParagraphs(doc.stories[i]), prev = {};
        for (j = 0; j < ps.length; j++) {
            var p = ps[j], st = p.appliedParagraphStyle;
            var at = pageOf(p) + ", \"" + (clip(p.contents) || (p.tables.length ? "[table only]" : "[no visible text]")) + "\"";
            var where = at + " (" + stylePath(st) + "): ";
            var styleNumbered = st.bulletsAndNumberingListType == ListType.NUMBERED_LIST;
            if (p.bulletsAndNumberingListType != ListType.NUMBERED_LIST) {
                if (styleNumbered) { local.push(where + "numbering turned off in this paragraph"); }
                continue;
            }
            seenNumbered = true;
            var pl = listName(p.appliedNumberingList), plv = p.numberingLevel;
            var unnumbered = startsWithTable(p) && String(p.bulletsAndNumberingResultText) === "";
            if (!unnumbered) { addLevel(levels, pl, plv); }
            var what = [];
            if (unnumbered) { what.push("This paragraph starts with a table and has no number. If it should count as a heading, place the heading text before the table"); }
            if (!styleNumbered) { what.push("numbering added locally"); }
            else {
                if (listName(st.appliedNumberingList) !== pl) { what.push("list " + pl + " instead of " + listName(st.appliedNumberingList)); }
                if (st.numberingLevel != plv) { what.push("level " + plv + " instead of " + st.numberingLevel); }
                if (p.numberingContinue != st.numberingContinue) {
                    what.push("Mode " + (p.numberingContinue ? "Continue from Previous Number" : "Start At") + " (style: " + (st.numberingContinue ? "Continue from Previous Number" : "Start At") + ")");
                }
                if (p.numberingStartAt != st.numberingStartAt) {
                    what.push("start value " + p.numberingStartAt + " (style: " + st.numberingStartAt + ")" + (p.numberingContinue ? ". The value can still apply with Continue from Previous Number. Set it back to " + st.numberingStartAt : ""));
                }
                if (restartOf(p) !== restartOf(st)) { what.push("restart " + restartOf(p) + " (style: " + restartOf(st) + ")"); }
                if (String(p.numberingExpression) !== String(st.numberingExpression)) { what.push("its Number field differs from its style"); }
            }
            if (what.length) { local.push(where + what.join("; ")); }
            if (unnumbered) { continue; }
            if (prev[pl] && plv > prev[pl] + 1) {
                skips.push(at + ": level " + prev[pl] + " is followed by level " + plv + ".");
            }
            prev[pl] = plv;
        }
    }

    // 2. the styles
    var styles = doc.allParagraphStyles, numbered = [];
    for (i = 0; i < styles.length; i++) {
        if (styles[i].bulletsAndNumberingListType == ListType.NUMBERED_LIST) {
            numbered.push(styles[i]);
            addLevel(levels, listName(styles[i].appliedNumberingList), styles[i].numberingLevel);
        }
    }
    if (!numbered.length && !seenNumbered && !local.length) {
        return "No numbering found in the paragraph styles, the story text or the cells of top-level tables. Footnotes and nested tables were not read.";
    }

    var table = [], issues = [];
    for (i = 0; i < numbered.length; i++) {
        var s = numbered[i], name = stylePath(s), lv = s.numberingLevel;
        var ex = String(s.numberingExpression), list = listName(s.appliedNumberingList);
        var restart = restartOf(s);
        table.push(name + ": list " + list + ", level " + lv + ", " + showField(ex) + ", restart " + restart);

        var ph = placeholders(ex), hashes = 0;
        for (j = 0; j < ph.length; j++) { if (ph[j] === "#") { hashes++; } }
        if (hashes > 1) {
            issues.push(name + ": the Number field contains ^# " + hashes + " times. Each of those positions shows this level's number. Change the field to \"" + suggestedField(ex, lv) + "\" (without the quotes).");
        }
        if (!has(ph, "#") && !has(ph, String(lv))) {
            if (lv === 1) {
                issues.push(name + ": the Number field has no ^1 or ^#. In my tests, a chapter style set up like this made the levels below show 0 (0.1, 0.2) and stop restarting.");
            } else {
                var own = [];
                for (j = 1; j <= lv; j++) { own.push("^" + j); }
                if (/^(\s|\^[tm><|.\/(])*$/.test(ex)) {
                    issues.push(name + ": the Number field is blank or contains only spacing." + (lv === 2 ? " In my tests, the first subsection showed 1.0.1." : "") + " Enter \"" + own.join(".") + "^t\" (without the quotes) to show the number followed by a tab.");
                } else {
                    issues.push(name + ": the Number field has no ^" + lv + " or ^#. If you want this level's number to appear here, add ^" + lv + " where it should print.");
                }
            }
        }
        for (j = 1; j <= 9; j++) {
            if (!has(ph, String(j))) { continue; }
            if (j > lv) { issues.push(name + ": ^" + j + " is a lower level than this style (level " + lv + ")."); }
            else if (j < lv && !levels[list][j]) {
                issues.push(name + ": ^" + j + " refers to level " + j + ", but no style or scanned paragraph in list " + list + " uses level " + j + ". In my tests that number stayed at 0 or 1. Compare List in " + name + " and the level " + j + " style. Check that the level " + j + " style uses numbering.");
            }
        }
        if (lv > 1) {
            if (restart === "off") {
                issues.push(name + ": does not restart after a higher level, so numbers keep counting into the next chapter.");
            } else if (restart.indexOf("after level") === 0) {
                var lo = s.numberingRestartPolicies.numberingLowerLevel, up = s.numberingRestartPolicies.numberingUpperLevel;
                if (lv - 1 < lo || lv - 1 > up) {
                    issues.push(name + ": restarts only " + restart + ", not after level " + (lv - 1) + ".");
                }
            }
        }
    }

    // Problems first, so a long style table never pushes them past MAX_LINES.
    var out = [];
    function section(title, lines) {
        if (!lines.length) { return; }
        if (out.length) { out.push(""); }
        out.push(title + " (" + lines.length + "):");
        out = out.concat(lines);
    }
    if (!issues.length && !local.length && !skips.length) {
        out.push("No warnings from these checks.");
    }
    section("Style settings", issues);
    section("Paragraph warnings", local);
    section("Skipped levels", skips);
    section("Numbered paragraph styles", table);
    if (out.length > MAX_LINES) {
        var more = out.length - MAX_LINES;
        out = out.slice(0, MAX_LINES);
        out.push("... and " + more + " more lines.");
    }
    return out.join("\n");
}

if (app.documents.length) { alert(checkNumbering(app.activeDocument)); }
