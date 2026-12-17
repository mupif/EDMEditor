/**
 * Entry point of the EDM editor in the browser: creates the application and opens the initial schema.
 *
 * Page parameters: ``?file=<URL>`` opens a schema document from a URL relative to the page (e.g.
 * ``?file=examples/bridge.json``); ``&select=<Type>`` or ``&select=<Type>.<attribute>`` selects an item (used for
 * screenshots of the documentation).
 */
import {EdmEditor} from './EdmEditor.js';
import {App} from './App.js';
import {parseSchemaText} from './fileio.js';
import {showStatus} from './view/status.js';

async function main(){
    const editor = new EdmEditor({dagre: globalThis.dagre});
    const app = new App(editor);
    // for debugging in the browser console and for the browser test (tests/browser/smoke.mjs)
    globalThis.edmEditor = editor;
    globalThis.edmApp = app;
    globalThis.edmCanvas = app.canvas;

    const params = new URLSearchParams(location.search);
    const file = params.get('file');
    if(file){
        try{
            const response = await fetch(file);
            if(!response.ok) throw new Error(`HTTP ${response.status}`);
            const name = file.split('/').pop();
            app.openSchema(parseSchemaText(await response.text(), name), {kind: 'file', name, server: null});
        }catch(err){
            showStatus(`Cannot open ${file}: ${err.message}`, {error: true});
        }
    }
    const select = params.get('select');
    if(select){
        const [type, attribute = null] = select.split('.');
        if(editor.schema.types.has(type)) editor.select({type, attribute});
    }
    app.canvas.render({fit: true});
    app.updateTitle();
}

main();
