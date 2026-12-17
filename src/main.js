/**
 * Entry point of the EDM editor in the browser: creates the editor and its views and opens the initial schema.
 *
 * Page parameters: ``?file=<URL>`` opens a schema document from a URL relative to the page (e.g.
 * ``?file=examples/bridge.json``); ``&select=<Type>`` or ``&select=<Type>.<attribute>`` selects an item (used for
 * screenshots of the documentation).
 */
import {EdmEditor} from './EdmEditor.js';
import {Schema} from './model/Schema.js';
import {CanvasView} from './view/CanvasView.js';
import {Inspector} from './view/Inspector.js';
import {openContextMenu} from './view/ContextMenu.js';
import {canvasMenuItems} from './view/canvasMenus.js';
import * as actions from './actions.js';

/**
 * Show a short message at the bottom of the window.
 *
 * @param {string} text
 * @param {Object} [options]
 * @param {boolean} [options.error=false] - show as an error (and longer)
 */
export function showStatus(text, {error = false} = {}){
    const el = document.getElementById('status');
    el.textContent = text;
    el.classList.toggle('error', error);
    el.classList.add('visible');
    clearTimeout(showStatus.timer);
    showStatus.timer = setTimeout(() => el.classList.remove('visible'), error ? 8000 : 3000);
}

/** Toolbar buttons of this version (the menus come with the application shell). */
function createToolbar(editor, canvas){
    const bar = document.getElementById('toolbar');
    const button = (label, title, action) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.title = title;
        b.addEventListener('click', action);
        bar.append(b);
        return b;
    };
    const undo = button('Undo', 'Undo (Ctrl+Z)', () => editor.undo());
    const redo = button('Redo', 'Redo (Ctrl+Y)', () => editor.redo());
    button('Fit', 'Show the whole schema', () => canvas.zoom.fit());
    button('Arrange', 'Place all entity types anew', () => canvas.arrange());
    const update = () => {
        undo.disabled = !editor.history.canUndo();
        redo.disabled = !editor.history.canRedo();
    };
    editor.on('history', update);
    update();
}

/** Show the source of the schema and whether it has unsaved changes. */
function updateDocName(editor){
    const el = document.getElementById('doc-name');
    const {kind, name, server} = editor.source;
    el.textContent = kind === 'db' ? `${name} (${server})` : name;
    el.classList.toggle('dirty', editor.isDirty());
    document.getElementById('empty-hint').hidden = editor.schema.types.size > 0;
}

async function main(){
    const editor = new EdmEditor({dagre: globalThis.dagre});
    const canvas = new CanvasView(editor, document.getElementById('canvas'));
    const confirm = message => window.confirm(message);
    new Inspector(editor, document.getElementById('sidebar'), {confirm});
    createToolbar(editor, canvas);
    const report = err => showStatus(err.message, {error: true});
    canvas.onLinkDrop = (type, attribute, target) => {
        try{
            if(attribute === null) actions.addLink(editor, type, target);
            else{
                actions.setLinkTarget(editor, type, attribute, target);
                editor.select({type, attribute});
            }
        }catch(err){ report(err); }
    };
    canvas.onContextMenu = (type, attribute, evt) =>
        openContextMenu(canvasMenuItems(editor, type, attribute, canvas.localPoint(evt), confirm), evt.clientX, evt.clientY, report);
    for(const evt of ['change', 'source']) editor.on(evt, () => updateDocName(editor));
    document.addEventListener('keydown', evt => {
        if(evt.target.closest('input, textarea, select')) return;
        if((evt.key === 'Delete' || evt.key === 'Backspace') && editor.selection){
            evt.preventDefault();
            actions.deleteItem(editor, editor.selection.type, editor.selection.attribute, confirm);
            return;
        }
        if(!(evt.ctrlKey || evt.metaKey)) return;
        const key = evt.key.toLowerCase();
        if(key === 'z' && !evt.shiftKey){ evt.preventDefault(); editor.undo(); }
        else if(key === 'y' || (key === 'z' && evt.shiftKey)){ evt.preventDefault(); editor.redo(); }
    });
    // for debugging in the browser console and for the browser test (tests/browser/smoke.mjs)
    globalThis.edmEditor = editor;
    globalThis.edmCanvas = canvas;

    const file = new URLSearchParams(location.search).get('file');
    if(file){
        try{
            const response = await fetch(file);
            if(!response.ok) throw new Error(`HTTP ${response.status}`);
            editor.open(Schema.fromJSON(await response.json()), {kind: 'file', name: file.split('/').pop(), server: null});
        }catch(err){
            showStatus(`Cannot open ${file}: ${err.message}`, {error: true});
        }
    }
    const select = new URLSearchParams(location.search).get('select');
    if(select){
        const [type, attribute = null] = select.split('.');
        if(editor.schema.types.has(type)) editor.select({type, attribute});
    }
    canvas.render({fit: true});
    updateDocName(editor);
}

main();
