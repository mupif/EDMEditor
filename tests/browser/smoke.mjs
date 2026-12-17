/**
 * Browser test of the editor: real mouse and keyboard input in headless Chromium, driven through the Chrome
 * DevTools Protocol (no dependencies: Node's ``http`` serves the repository, its global ``WebSocket`` talks to the
 * browser).
 *
 * Run: ``CHROME=/path/to/chrome-headless-shell npm run test:browser`` (Node 22+; any Chromium-based browser
 * started with ``--headless`` works). ``SCREENSHOT_DIR=dir`` also saves screenshots of the steps. Exits with a
 * non-zero status when a check fails.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {serve, launch, errorCheck, box, port, row, schema} from './cdp.mjs';

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}/`;
let failed = false;
let browser = null;
try{
    browser = await launch();
    const {page} = browser;
    const checkErrors = errorCheck(page);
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

    await page.send('Page.navigate', {url: `${base}index.html?file=examples/bridge.json`});
    await page.until(`globalThis.edmEditor?.schema.types.size === 6 && !!document.querySelector('${box('Segment')}')`);
    checkErrors();
    console.log('ok - the example is shown');

    // collapsing a type: its links and a summary row stay, the edges keep their rows; the summary expands it
    const edges = () => page.eval('edmCanvas.graph.getLinks().length');
    const nEdges = await edges();
    await page.click(`${box('Segment')} [joint-selector="toggle"]`);
    await page.until(`edmEditor.collapsed.has('Segment')`);
    assert.deepEqual(await page.eval(`edmCanvas.graph.getCell('type:Segment').get('edmRows')`), ['crossSection', 'material', null]);
    assert.equal(await page.eval(`edmCanvas.graph.getCell('type:Segment').attr('rowText2/text')`), '… 2 values');
    assert.equal(await edges(), nEdges);
    await page.click(row('Segment', 2));
    await page.until(`!edmEditor.collapsed.has('Segment')`);
    assert.equal(await page.eval(`edmCanvas.graph.getCell('type:Segment').get('edmRows').length`), 4);
    // a hidden value chosen in the inspector expands the type
    await page.click(`${box('Segment')} [joint-selector="toggle"]`);
    await page.click(`${box('Segment')} [joint-selector="title"]`);
    await page.until(`!!document.querySelector('.insp-attrs')`);
    await page.eval(`[...document.querySelectorAll('.insp-attrs a')].find(a => a.textContent.startsWith('length')).click()`);
    await page.until(`!edmEditor.collapsed.has('Segment') && edmEditor.selection?.attribute === 'length'`);
    await page.eval('edmEditor.select(null)');
    console.log('ok - collapsing a type keeps its links; the summary row or selecting a value expands it');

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

    // View › Dark theme: the page and the canvas switch colors (remembered); back to light
    const menu = async (title, command) => {
        await page.eval(`[...document.querySelectorAll('.menu-title')].find(b => b.textContent === ${JSON.stringify(title)}).setAttribute('data-test-menu', '')`);
        await page.click('[data-test-menu]');
        await page.eval(`document.querySelector('[data-test-menu]').removeAttribute('data-test-menu')`);
        await page.click(`.menu-panel [data-command="${command}"]`);
    };
    await menu('View', 'theme:dark');
    await page.until(`document.documentElement.dataset.theme === 'dark'`);
    assert.equal(await page.eval(`edmCanvas.graph.getCell('type:A').attr('body/fill')`), '#1c2128');
    assert.equal(await page.eval(`getComputedStyle(document.body).backgroundColor`), 'rgb(13, 17, 23)');
    assert.equal(await page.eval(`localStorage.getItem('edm-editor:theme')`), 'dark');
    await page.shot('4-dark');
    await menu('View', 'theme:light');
    await page.until(`document.documentElement.dataset.theme === 'light'`);
    assert.equal(await page.eval(`edmCanvas.graph.getCell('type:A').attr('body/fill')`), '#ffffff');
    console.log('ok - the dark theme switches the page and the canvas');

    // the minimap: a click moves the view; View › Minimap hides and shows it
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('.canvas-minimap')).display`), 'block');
    const t0 = await page.eval('JSON.stringify(edmCanvas.paper.translate())');
    const mm = await page.eval(`(() => { const r = document.querySelector('.canvas-minimap').getBoundingClientRect(); return {x: r.x + 10, y: r.y + 10}; })()`);
    await page.mouse('mousePressed', mm.x, mm.y);
    await page.mouse('mouseReleased', mm.x, mm.y);
    assert.notEqual(await page.eval('JSON.stringify(edmCanvas.paper.translate())'), t0);
    await menu('View', 'minimap');
    await page.until(`getComputedStyle(document.querySelector('.canvas-minimap')).display === 'none'`);
    await menu('View', 'minimap');
    await page.until(`getComputedStyle(document.querySelector('.canvas-minimap')).display === 'block'`);
    console.log('ok - the minimap moves the view and can be hidden');

    // the sidebar: collapse to its rail, reopen on a tab, resize (a width per tab, remembered), View › Sidebar
    const width = sel => page.eval(`Math.round(document.querySelector('${sel}').getBoundingClientRect().width)`);
    const canvasW = await width('#canvas');
    await page.click('.sidebar-tabs .panel-collapse');
    await page.until(`document.querySelector('#sidebar').classList.contains('collapsed')`);
    assert.equal(await width('#sidebar'), 32);
    assert.ok(await width('#canvas') > canvasW + 250, 'the canvas takes the room');
    await page.click('.panel-rail-button[title="Show the Data tab"]');
    await page.until(`!document.querySelector('#sidebar').classList.contains('collapsed') && !document.querySelector('#data-pane').hidden`);
    const dataW = await width('#sidebar');
    const r = await page.eval(`(() => { const b = document.querySelector('.panel-resizer').getBoundingClientRect(); return {x: b.x + 3, y: b.y + 200}; })()`);
    await page.mouse('mousePressed', r.x, r.y);
    for(let i = 1; i <= 5; i++) await page.mouse('mouseMoved', r.x - 20 * i, r.y);
    await page.mouse('mouseReleased', r.x - 100, r.y);
    await page.until(`Math.round(document.querySelector('#sidebar').getBoundingClientRect().width) === ${dataW + 100}`);
    await page.click('.sidebar-tabs button[data-tab=schema]');
    assert.notEqual(await width('#sidebar'), dataW + 100, 'the schema tab keeps its own width');
    assert.equal(JSON.parse(await page.eval(`localStorage.getItem('edm-editor:panels')`)).widths.data, dataW + 100);
    await menu('View', 'sidebar');
    await page.until(`document.querySelector('#sidebar').classList.contains('collapsed')`);
    await menu('View', 'sidebar');
    await page.until(`!document.querySelector('#sidebar').classList.contains('collapsed')`);
    await page.eval('window.beforeReload = true');   // to wait for the new page, not the old one
    await page.send('Page.reload');
    await page.until(`!window.beforeReload && !!globalThis.edmApp && !!document.querySelector('.sidebar-tabs button[data-tab=data]')`);
    await page.click('.sidebar-tabs button[data-tab=data]');
    assert.equal(await width('#sidebar'), dataW + 100, 'remembered across a reload');
    console.log('ok - the sidebar collapses, reopens on a tab and is resized per tab');

    checkErrors();
    await page.shot('3-final');
    console.log('all browser checks passed');
}catch(err){
    failed = true;
    console.error('not ok -', err.message);
}finally{
    browser?.close();
    server.close();
}
process.exit(failed ? 1 : 0);
