/**
 * Browser test of the editor: real mouse and keyboard input in headless Chromium, driven through the Chrome
 * DevTools Protocol (no dependencies: Node's ``http`` serves the repository, its global ``WebSocket`` talks to the
 * browser).
 *
 * Run: ``CHROME=/path/to/chrome-headless-shell npm run test:browser`` (Node 22+; any Chromium-based browser
 * started with ``--headless`` works). ``SCREENSHOT_DIR=dir`` also saves screenshots of the steps. Exits with a
 * non-zero status when a check fails.
 */
import {spawn} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROME = process.env.CHROME;
const SHOTS = process.env.SCREENSHOT_DIR ?? null;
if(!CHROME){
    console.error('Set CHROME to the path of a Chromium-based browser (e.g. chrome-headless-shell).');
    process.exit(2);
}

/** MIME types of the served files. */
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png'};

/** @returns {Promise<http.Server>} a static server of the repository on a free port */
function serve(){
    const server = http.createServer((req, res) => {
        const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if(!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()){ res.writeHead(404); res.end(); return; }
        res.writeHead(200, {'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream'});
        fs.createReadStream(file).pipe(res);
    });
    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** A minimal DevTools protocol client of one page. */
class Page{
    /** @param {string} wsUrl */
    constructor(wsUrl){
        this.ws = new WebSocket(wsUrl);
        this.id = 0;
        this.pending = new Map();
        this.events = [];
        /** Handler of native dialogs (alert, confirm, prompt); they block the page until answered. */
        this.onDialog = null;
        this.ws.onmessage = msg => {
            const data = JSON.parse(msg.data);
            if(data.id && this.pending.has(data.id)){
                const {resolve, reject} = this.pending.get(data.id);
                this.pending.delete(data.id);
                if(data.error) reject(new Error(`${data.error.message} ${data.error.data ?? ''}`));
                else resolve(data.result);
            }else if(data.method === 'Page.javascriptDialogOpening' && this.onDialog) this.onDialog(data.params);
            else if(data.method) this.events.push(data);
        };
    }
    open(){
        return new Promise((resolve, reject) => { this.ws.onopen = resolve; this.ws.onerror = reject; });
    }
    /** @param {string} method @param {Object} [params] @returns {Promise<Object>} */
    send(method, params = {}){
        const id = ++this.id;
        this.ws.send(JSON.stringify({id, method, params}));
        return new Promise((resolve, reject) => this.pending.set(id, {resolve, reject}));
    }
    /** @param {string} expression - JS evaluated in the page (awaited) @returns {Promise<*>} its value */
    async eval(expression){
        const r = await this.send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
        if(r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
        return r.result.value;
    }
    /**
     * Wait until an expression is truthy, then let the page settle (the inspector is rebuilt at the next turn of
     * the event loop after a change: an element clicked before that would be replaced).
     */
    async until(expression, timeout = 5000){
        const end = Date.now() + timeout;
        while(Date.now() < end){
            if(await this.eval(expression)){
                await this.eval('new Promise(r => setTimeout(r, 50))');
                return;
            }
            await new Promise(r => setTimeout(r, 50));
        }
        throw new Error(`Timed out waiting for ${expression}`);
    }
    /** @param {string} selector @returns {Promise<{x: number, y: number}>} center of an element */
    async center(selector){
        const c = await this.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)});
            if(!e) return null; const r = e.getBoundingClientRect(); return {x: r.x + r.width / 2, y: r.y + r.height / 2}; })()`);
        assert.ok(c, `no element ${selector}`);
        return c;
    }
    mouse(type, x, y, extra = {}){
        return this.send('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1, ...extra});
    }
    async click(selector, extra = {}){
        const {x, y} = await this.center(selector);
        await this.mouse('mousePressed', x, y, extra);
        await this.mouse('mouseReleased', x, y, extra);
    }
    /** Drag with intermediate moves (JointJS needs them to start a link). */
    async drag(from, to){
        const a = await this.center(from), b = await this.center(to);
        await this.mouse('mousePressed', a.x, a.y);
        for(let i = 1; i <= 10; i++) await this.mouse('mouseMoved', a.x + (b.x - a.x) * i / 10, a.y + (b.y - a.y) * i / 10);
        await this.mouse('mouseReleased', b.x, b.y);
    }
    async key(key, code, keyCode, modifiers = 0){
        await this.send('Input.dispatchKeyEvent', {type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, modifiers});
        await this.send('Input.dispatchKeyEvent', {type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, modifiers});
    }
    async shot(name){
        if(!SHOTS) return;
        const {data} = await this.send('Page.captureScreenshot', {format: 'png'});
        fs.mkdirSync(SHOTS, {recursive: true});
        fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
    }
}

/** Selector of the box of a type, of one of its ports, of its attribute row. */
const box = type => `[model-id="type:${type}"]`;
const port = (type, id) => `${box(type)} [port="${id}"]`;
const row = (type, i) => `${box(type)} [joint-selector="rowBg${i}"]`;
const schema = 'edmEditor.schema.toJSON()';

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}/`;
const chrome = spawn(CHROME, ['--headless', '--no-sandbox', '--remote-debugging-port=0', '--window-size=1400,820',
    '--hide-scrollbars', 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
let failed = false;
try{
    const wsBrowser = await new Promise((resolve, reject) => {
        let err = '';
        chrome.stderr.on('data', d => {
            err += d;
            const m = /DevTools listening on (ws:\/\/\S+)/.exec(err);
            if(m) resolve(m[1]);
        });
        chrome.on('exit', code => reject(new Error(`browser exited (${code}): ${err}`)));
    });
    const list = await (await fetch(new URL('/json/list', wsBrowser.replace('ws:', 'http:')))).json();
    const page = new Page(list.find(t => t.type === 'page').webSocketDebuggerUrl);
    await page.open();
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', {width: 1400, height: 820, deviceScaleFactor: 1, mobile: false});
    /** Answers to native dialogs (confirm, prompt), in order; each is {accept, text?}. */
    const dialogAnswers = [];
    const dialogs = [];
    page.onDialog = async params => {
        dialogs.push(params.message);
        const answer = dialogAnswers.shift() ?? {accept: false};
        await page.send('Page.handleJavaScriptDialog', {accept: answer.accept, promptText: answer.text ?? ''});
    };
    const downloads = fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'edm-downloads-'));
    await page.send('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: downloads}).catch(() =>
        page.send('Page.setDownloadBehavior', {behavior: 'allow', downloadPath: downloads}));
    const errors = [];
    const checkErrors = () => {
        for(const e of page.events.splice(0))
            if(e.method === 'Runtime.exceptionThrown') errors.push(e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
        assert.deepEqual(errors, [], 'errors in the page');
    };

    await page.send('Page.navigate', {url: `${base}index.html?file=examples/bridge.json`});
    await page.until(`globalThis.edmEditor?.schema.types.size === 6 && !!document.querySelector('${box('Segment')}')`);
    checkErrors();
    console.log('ok - the example is shown');

    // a link from the "+" of Segment onto Material: a new link attribute, selected
    await page.drag(port('Segment', 'add'), `${box('Material')} [joint-selector="header"]`);
    await page.until(`'material2' in ${schema}.Segment`);
    assert.deepEqual(await page.eval(`${schema}.Segment.material2`), {link: 'Material'});
    assert.deepEqual(await page.eval('edmEditor.selection'), {type: 'Segment', attribute: 'material2'});
    await page.shot('1-link-added');
    console.log('ok - dragging from + onto a type adds a link');

    // its dot dragged onto CrossSection: new target
    await page.drag(port('Segment', 'link:material2'), `${box('CrossSection')} [joint-selector="header"]`);
    await page.until(`${schema}.Segment.material2.link === 'CrossSection'`);
    console.log('ok - dragging the dot of a link row onto a type changes the target');

    // rename it in the inspector (type, Enter)
    await page.click('[data-field="attr:Segment.material2:name"]');
    await page.eval(`document.querySelector('[data-field="attr:Segment.material2:name"]').select()`);
    await page.send('Input.insertText', {text: 'section2'});
    await page.key('Enter', 'Enter', 13);
    await page.until(`'section2' in ${schema}.Segment`);
    assert.deepEqual(await page.eval('edmEditor.selection'), {type: 'Segment', attribute: 'section2'});
    console.log('ok - renaming an attribute in the inspector');

    // a row click selects the attribute; a unit typed in the inspector is applied
    await page.click(row('Segment', 1));
    assert.deepEqual(await page.eval('edmEditor.selection'), {type: 'Segment', attribute: 'length'});
    await page.until(`!!document.querySelector('[data-field="attr:Segment.length:unit"]')`);
    await page.click('[data-field="attr:Segment.length:unit"]');
    await page.eval(`document.querySelector('[data-field="attr:Segment.length:unit"]').select()`);
    await page.send('Input.insertText', {text: 'mm'});
    await page.key('Tab', 'Tab', 9);
    await page.until(`${schema}.Segment.length.unit === 'mm'`);
    console.log('ok - clicking a row selects it; the unit field is applied');

    // an invalid shape stays in the field with the reason
    await page.click('[data-field="attr:Segment.length:shape"]');
    await page.send('Input.insertText', {text: '3, a'});
    await page.key('Enter', 'Enter', 13);
    await page.until(`!!document.querySelector('.insp-field.invalid .insp-error')`);
    assert.equal(await page.eval(`document.querySelector('[data-field="attr:Segment.length:shape"]').value`), '3, a');
    assert.ok(!('shape' in await page.eval(`${schema}.Segment.length`)));
    await page.shot('2-invalid-field');
    console.log('ok - an invalid value stays in its field with the reason');

    // right click on the blank canvas: add a type there
    const blank = {x: 300, y: 650};
    await page.mouse('mousePressed', blank.x, blank.y, {button: 'right'});
    await page.mouse('mouseReleased', blank.x, blank.y, {button: 'right'});
    await page.until(`!!document.querySelector('.context-menu')`);
    await page.click('.context-menu button');
    await page.until(`'NewType' in ${schema}`);
    const p = await page.eval(`edmEditor.positions.get('NewType')`);
    assert.ok(p.y > 300, `placed where clicked: ${JSON.stringify(p)}`);
    console.log('ok - adding a type from the context menu of the canvas');

    // Delete removes the selected type (focus on the canvas), Ctrl+Z brings it back
    await page.click(`${box('NewType')} [joint-selector="title"]`);
    assert.deepEqual(await page.eval('edmEditor.selection'), {type: 'NewType', attribute: null});
    await page.eval('document.activeElement.blur()');
    await page.key('Delete', 'Delete', 46);
    await page.until(`!('NewType' in ${schema})`);
    await page.key('z', 'KeyZ', 90, 2 /* Ctrl */);
    await page.until(`'NewType' in ${schema}`);
    console.log('ok - Delete removes the selected type, Ctrl+Z restores it');

    // Ctrl+S saves the edited file (download) with the same name; the result is the edited schema
    await page.key('s', 'KeyS', 83, 2);
    const saved = path.join(downloads, 'bridge.json');
    for(let i = 0; i < 50 && !fs.existsSync(saved); i++) await new Promise(r => setTimeout(r, 100));
    assert.ok(fs.existsSync(saved), 'file downloaded');
    const doc = JSON.parse(fs.readFileSync(saved, 'utf8'));
    assert.deepEqual(doc.Segment.section2, {link: 'CrossSection'});
    assert.deepEqual(doc.Segment.length, {unit: 'mm'});
    assert.deepEqual(doc.NewType, {});
    assert.equal(await page.eval('edmEditor.isDirty()'), false);
    console.log('ok - Ctrl+S downloads the edited schema and marks it saved');

    // moving a box (drag its header) is remembered for the file across a reload
    const before = await page.eval(`edmEditor.positions.get('Bridge')`);
    const title = await page.center(`${box('Bridge')} [joint-selector="title"]`);
    await page.mouse('mousePressed', title.x, title.y);
    for(let i = 1; i <= 5; i++) await page.mouse('mouseMoved', title.x, title.y + 40 * i);
    await page.mouse('mouseReleased', title.x, title.y + 200);
    await page.until(`edmEditor.positions.get('Bridge').y !== ${before.y}`);
    const moved = await page.eval(`edmEditor.positions.get('Bridge')`);
    await page.send('Page.navigate', {url: `${base}index.html?file=examples/bridge.json`});
    await page.until(`globalThis.edmEditor?.schema.types.size === 6 && !!document.querySelector('${box('Bridge')}')`);
    assert.deepEqual(await page.eval(`edmEditor.positions.get('Bridge')`), moved);
    console.log('ok - positions are remembered per file');

    // open a file through the file chooser; with unsaved changes the user is asked first
    await page.eval(`edmApp.run('addType')`);
    const other = path.join(downloads, 'other.json');
    fs.writeFileSync(other, JSON.stringify({A: {b: {link: 'B'}}, B: {x: {unit: 'm'}}}));
    dialogAnswers.push({accept: false});
    await page.eval(`edmApp.run('open')`);
    assert.match(dialogs.at(-1), /unsaved changes/);
    assert.equal(await page.eval(`'NewType' in ${schema}`), true);
    dialogAnswers.push({accept: true});
    await page.eval(`edmApp.run('open')`);
    const {root} = await page.send('DOM.getDocument');
    const {nodeId} = await page.send('DOM.querySelector', {nodeId: root.nodeId, selector: 'input[type=file]'});
    await page.send('DOM.setFileInputFiles', {nodeId, files: [other]});
    await page.until(`edmEditor.source.name === 'other.json'`);
    assert.deepEqual(await page.eval(schema), {A: {b: {link: 'B'}}, B: {x: {unit: 'm'}}});
    assert.equal(dialogs.filter(m => /unsaved changes/.test(m)).length, 2, 'asked once per attempt');
    console.log('ok - opening a file asks about unsaved changes first (once)');

    checkErrors();
    await page.shot('3-final');
    console.log('all browser checks passed');
}catch(err){
    failed = true;
    console.error('not ok -', err.message);
}finally{
    chrome.kill();
    server.close();
}
process.exit(failed ? 1 : 0);
