// InDesign side of the indesign-document-checks MCP server. ExtendScript, ASCII only.
// The caller prepends "var ARGS = {...};" and, for some actions, one script from vendor/.
// Never writes to app.activeDocument. A document named by path that is not open is opened
// without a window and closed without saving.

function lcEsc(s) {
    var out = '"';
    s = String(s);
    for (var i = 0; i < s.length; i++) {
        var c = s.charCodeAt(i);
        if (c === 34) out += '\\"';
        else if (c === 92) out += '\\\\';
        else if (c === 10) out += '\\n';
        else if (c === 13) out += '\\n';
        else if (c === 9) out += '\\t';
        else if (c < 32 || c > 126) {
            var h = c.toString(16);
            out += '\\u' + '0000'.substring(h.length) + h;
        } else out += s.charAt(i);
    }
    return out + '"';
}

function lcJSON(v) {
    if (v === null || v === undefined) return 'null';
    var t = typeof v;
    if (t === 'number') return isFinite(v) ? String(v) : 'null';
    if (t === 'boolean') return v ? 'true' : 'false';
    if (t === 'string') return lcEsc(v);
    if (v instanceof Array) {
        var a = [];
        for (var i = 0; i < v.length; i++) a.push(lcJSON(v[i]));
        return '[' + a.join(',') + ']';
    }
    var o = [];
    for (var k in v) {
        if (v.hasOwnProperty(k)) o.push(lcEsc(k) + ':' + lcJSON(v[k]));
    }
    return '{' + o.join(',') + '}';
}

// Messages written for the user. Other errors also get the script line.
function lcFail(msg) {
    var e = new Error(msg);
    e.lcMessage = true;
    return e;
}

function lcPath(d) {
    try { return d.fullName.fsName; } catch (e) { return ''; } // never saved
}

function lcSame(a, b) {
    return String(a).toLowerCase() === String(b).toLowerCase();
}

function lcDocList() {
    var out = [];
    for (var i = 0; i < app.documents.length; i++) {
        var d = app.documents[i];
        out.push({name: d.name, path: lcPath(d) || null, saved_to_disk: !!lcPath(d),
                  unsaved_changes: d.modified, pages: d.pages.length});
    }
    return out;
}

function lcNames() {
    var n = [];
    for (var i = 0; i < app.documents.length; i++) n.push(app.documents[i].name);
    return n.join(', ');
}

// Returns {doc, opened}. Throws a message the caller passes on unchanged.
function lcGetDoc() {
    var want = ARGS.document ? String(ARGS.document) : '';
    var docs = app.documents, i;
    if (!want) {
        if (docs.length === 1) return {doc: docs[0], opened: false};
        if (!docs.length) throw lcFail('No document is open in InDesign. Open one, or pass the path of an .indd or .idml file.');
        throw lcFail('More than one document is open. Name one of: ' + lcNames());
    }
    var f = File(want), hits = [];
    for (i = 0; i < docs.length; i++) {
        var p = lcPath(docs[i]);
        if ((p && lcSame(p, f.fsName)) || lcSame(docs[i].name, want)) hits.push(docs[i]);
    }
    if (hits.length === 1) return {doc: hits[0], opened: false};
    if (hits.length > 1) throw lcFail('More than one open document is called ' + want + '. Pass the full path instead.');
    if (!f.exists || !/\.(indd|idml)$/i.test(f.name)) {
        throw lcFail('Not open in InDesign and not found as an .indd or .idml file: ' + want + '. Open documents: ' + (lcNames() || 'none'));
    }
    var old = app.scriptPreferences.userInteractionLevel;
    app.scriptPreferences.userInteractionLevel = UserInteractionLevels.NEVER_INTERACT;
    try { return {doc: app.open(f, false), opened: true}; }
    finally { app.scriptPreferences.userInteractionLevel = old; }
}

function lcErrorText(e) {
    if (e === null || e === undefined) return 'The check stopped without an error message.';
    return String(e.message || e) + (e.lcMessage || !e.line ? '' : ' (script line ' + e.line + ')');
}

// Runs fn on the document. Closes a document it opened, also when fn fails, and reports a
// close failure or leftover temporary files in the result or in the error message.
function lcWithDoc(fn) {
    var got = lcGetDoc(), data, err = null, failed = false, notes = [];
    try { data = fn(got.doc); } catch (e) { err = e; failed = true; }
    if (got.opened) {
        try { got.doc.close(SaveOptions.NO); }
        catch (e2) { notes.push('The file was opened for this check and could not be closed (' + String(e2.message || e2) + '). Close it in InDesign without saving.'); }
    }
    if (failed) {
        if (typeof SO_CLEANUP_ERRORS !== 'undefined' && SO_CLEANUP_ERRORS.length) {
            notes.push('Temporary files that could not be deleted: ' + SO_CLEANUP_ERRORS.join(', '));
        }
        throw lcFail(lcErrorText(err) + (notes.length ? ' ' + notes.join(' ') : ''));
    }
    var out = {document: got.opened ? File(ARGS.document).name : got.doc.name, opened_for_this_call: got.opened, result: data};
    if (notes.length) out.warning = notes.join(' ');
    return out;
}

// --- actions without a vendor script ---

function lcMissingLinks(doc) {
    var out = [], links = doc.links;
    for (var i = 0; i < links.length; i++) {
        var l = links[i], st = l.status, kind = null;
        if (st == LinkStatus.LINK_MISSING) kind = 'missing';
        else if (st == LinkStatus.LINK_OUT_OF_DATE) kind = 'modified';
        else if (st == LinkStatus.LINK_INACCESSIBLE) kind = 'inaccessible';
        if (!kind) continue;
        var page = null;
        try { var pg = l.parent.parentPage; page = pg ? pg.name : 'pasteboard'; } catch (e) {}
        out.push({name: l.name, status: kind, stored_path: l.filePath, page: page});
    }
    return {links_total: links.length, problems: out};
}

// Same test as CleanupPasteboardItems.jsx: top-level items that are on no page.
function lcOnPasteboard(item) {
    if (!item || !item.isValid) return false;
    if (item.parentPage !== null) return false;
    try {
        var parent = item.parent;
        if (parent instanceof Character) return false; // anchored: belongs to the text that holds it
        if (parent && parent.hasOwnProperty('parentPage')) return false;
    } catch (e) {}
    return true;
}

function lcPasteboard(doc) {
    var items = doc.allPageItems, out = [];
    for (var i = 0; i < items.length; i++) {
        var it = items[i];
        try {
            if (!lcOnPasteboard(it)) continue;
        } catch (e) { continue; }
        var text = null, spread = null, layer = null;
        try { if (it.hasOwnProperty('contents') && typeof it.contents === 'string') text = it.contents.substring(0, 60); } catch (e) {}
        try { spread = it.parent.index + 1; } catch (e) {}
        try { layer = it.itemLayer.name; } catch (e) {}
        out.push({type: it.constructor.name, spread: spread, layer: layer, text: text});
    }
    return {count: out.length, items: out};
}

function lcExportIdml(doc) {
    var target;
    if (ARGS.output_path) target = File(ARGS.output_path);
    else {
        var p = lcPath(doc);
        if (!p) throw lcFail('This document has never been saved. Save it first, or pass output_path.');
        target = File(p.replace(/\.indd$/i, '') + '.idml');
    }
    if (!/\.idml$/i.test(target.name)) throw lcFail('output_path must end in .idml');
    if (target.exists) throw lcFail('A file already exists at ' + target.fsName + '. Nothing was exported.');
    if (!target.parent.exists) throw lcFail('The folder does not exist: ' + target.parent.fsName);
    doc.exportFile(ExportFormat.INDESIGN_MARKUP, target, false);
    return {written: target.fsName};
}

// --- actions that use a vendor script (loaded before this file) ---

function lcStyleKey(style) {
    var path = style.name, p = style.parent;
    while (p instanceof ParagraphStyleGroup || p instanceof CharacterStyleGroup) { path = p.name + ':' + path; p = p.parent; }
    return (style instanceof CharacterStyle ? 'Character: ' : 'Paragraph: ') + path;
}

function lcStyleOverrides(doc) {
    var styles = soStyleList(doc), xml = soReadStylesXml(doc), i;
    if (ARGS.style) {
        var hits = [];
        for (i = 0; i < styles.length; i++) {
            var k = lcStyleKey(styles[i]);
            if (k === ARGS.style || styles[i].name === ARGS.style || k.replace(/^[^:]+: /, '') === ARGS.style) hits.push(styles[i]);
        }
        if (!hits.length) throw lcFail('No paragraph or character style based on another style is called ' + ARGS.style + '. Call this tool without style to list them.');
        if (hits.length > 1) {
            var names = [];
            for (i = 0; i < hits.length; i++) names.push(lcStyleKey(hits[i]));
            throw lcFail('More than one style matches. Use one of: ' + names.join(' | '));
        }
        var rows = listOverrides(doc, hits[0], xml);
        if (typeof rows === 'string') throw lcFail(rows);
        return lcCleanupNote({style: lcStyleKey(hits[0]), held_by_style: rows});
    }
    var out = [];
    for (i = 0; i < styles.length; i++) {
        var r = listOverrides(doc, styles[i], xml);
        if (typeof r === 'string') { out.push({style: lcStyleKey(styles[i]), note: r}); continue; }
        var same = 0;
        for (var j = 0; j < r.length; j++) if (r[j].sameAsParent) same++;
        out.push({style: lcStyleKey(styles[i]), based_on: styles[i].basedOn.name,
                  settings_held: r.length, held_with_same_value_as_parent: same});
    }
    return lcCleanupNote({styles: out});
}

// The style check exports a temporary IDML. Report files it could not delete.
function lcCleanupNote(r) {
    if (SO_CLEANUP_ERRORS.length) r.temporary_files_not_removed = SO_CLEANUP_ERRORS;
    return r;
}

function lcRun() {
    switch (ARGS.action) {
        case 'list_documents': return lcDocList();
        case 'numbering': return lcWithDoc(function (d) { MAX_LINES = 100000; return checkNumbering(d); });
        case 'toc': return lcWithDoc(function (d) { return checkTOC(d); });
        case 'links': return lcWithDoc(lcMissingLinks);
        case 'pasteboard': return lcWithDoc(lcPasteboard);
        case 'overrides': return lcWithDoc(lcStyleOverrides);
        case 'export_idml': return lcWithDoc(lcExportIdml);
    }
    throw lcFail('Unknown action: ' + ARGS.action);
}

(function () {
    try { return lcJSON({ok: true, data: lcRun()}); }
    catch (e) { return lcJSON({ok: false, error: lcErrorText(e)}); }
})();
