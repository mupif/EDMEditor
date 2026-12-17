/**
 * Browser test of opening and saving schemas in MuPIF DB: real input in headless Chromium against a running
 * MuPIF DB REST API.
 *
 * Needs (environment): ``CHROME`` (see cdp.mjs); ``API_URL`` (e.g. ``http://127.0.0.1:8005/api/``), ``API_USER``
 * and ``API_PASSWORD`` of an administrator; ``EDM_DB``, an EDM database with the example schema
 * ``examples/dms-schema.json`` and at least one stored BeamState whose beam has a length and a height (the
 * entities of MuPIF DB's tests), with a CrossSectionState storing a bendingMoment and a CTScan storing an attribute
 * ``stray`` the schema does not have. With ``DT_EXPLORER_SERVED`` set, the server must also serve DT Explorer
 * (``DT_EXPLORER_PATH``), which the link of the Data panel opens. The test changes the schema of that database. Run:
 * ``npm run test:browser-db``.
 */
import assert from 'node:assert/strict';
import {serve, launch, errorCheck, box, row, schema, clickButton, apiRequests} from './cdp.mjs';

const {API_URL, API_USER, API_PASSWORD, EDM_DB} = process.env;
if(!API_URL || !API_USER || !API_PASSWORD || !EDM_DB){
    console.error('Set API_URL, API_USER, API_PASSWORD and EDM_DB (see the header of this file).');
    process.exit(2);
}

/** @returns {Promise<Object>} the schema stored in EDM_DB, read directly from the API */
async function storedSchema(){
    const login = await fetch(new URL('login', API_URL), {method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams({username: API_USER, password: API_PASSWORD}).toString()});
    const {access_token: token} = await login.json();
    const r = await fetch(new URL(`EDM/${encodeURIComponent(EDM_DB)}/schema`, API_URL), {headers: {Authorization: `Bearer ${token}`}});
    return r.json();
}

/** Type a text into a field (replacing its value). */
async function type(page, selector, text){
    await page.click(selector);
    await page.eval(`document.querySelector(${JSON.stringify(selector)}).select()`);
    await page.send('Input.insertText', {text});
}

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}/`;
let failed = false;
let browser = null;
try{
    browser = await launch();
    const {page} = browser;
    const checkErrors = errorCheck(page);
    await page.send('Network.enable');
    // a server given in the page's URL is not proposed (a link must not choose where the password goes)
    await page.send('Page.navigate', {url: `${base}index.html?api=${encodeURIComponent('https://elsewhere.example/api/')}`});
    await page.until('!!globalThis.edmApp');

    // log in and choose the database
    await page.eval(`edmApp.run('openDb')`);
    await page.until(`!!document.querySelector('.dialog input[name=username]')`);
    assert.equal(await page.eval(`document.querySelector('.dialog input[name=api]').value`), `${base}api/`);
    await type(page, '.dialog input[name=api]', API_URL);
    await type(page, '.dialog input[name=username]', API_USER);
    await type(page, '.dialog input[name=password]', 'wrong password');
    await page.click('.dialog button[data-value=ok]');
    await page.until(`document.querySelector('.dialog .dialog-error')?.textContent.includes('Incorrect')`);
    await type(page, '.dialog input[name=password]', API_PASSWORD);
    await page.click('.dialog button[data-value=ok]');
    await page.until(`!!document.querySelector('.dialog select[name=database]')`);
    assert.ok(await page.eval(`[...document.querySelectorAll('.dialog select[name=database] option')].some(o => o.value === ${JSON.stringify(EDM_DB)})`));
    await page.eval(`document.querySelector('.dialog select[name=database]').value = ${JSON.stringify(EDM_DB)}`);
    await page.click('.dialog button[data-value=ok]');
    await page.until(`edmEditor.source.kind === 'db' && edmEditor.source.name === ${JSON.stringify(EDM_DB)} && !!document.querySelector('${box('Beam')}')`);
    assert.equal(await page.eval(`'meta' in ${schema}.Beam`), false);
    console.log('ok - logging in (a wrong password is reported) and opening a database');

    // data inspection: nothing is loaded until asked
    await page.click(`${box('BeamState')} [joint-selector="title"]`);
    await page.click('.sidebar-tabs button[data-tab=data]');
    await page.until(`!!document.querySelector('#data-pane button')`);
    await page.eval('new Promise(r => setTimeout(r, 300))');
    const sent = apiRequests(page, API_URL);
    assert.deepEqual(sent.filter(r => !/^(POST login|GET EDM\/|GET EDM\/[^/]+\/schema)$/.test(r)), [], `only login, list and schema requests: ${sent}`);
    console.log('ok - opening the database and selecting a type load no data');

    // entities of a type, an entity, its links, a path, a find
    await clickButton(page, '#data-pane', 'Load entities');
    await page.until(`document.querySelectorAll('#data-pane .data-table tbody tr').length === 1`);
    assert.deepEqual(apiRequests(page, API_URL).map(r => r.split(' ')[0]).filter(m => m !== 'GET' && m !== 'POST'), []);
    await page.click('#data-pane .data-table .entity-chip');
    await page.until(`document.querySelector('#data-pane h3')?.textContent.startsWith('BeamState')`);
    const outlined = type => page.eval(`edmCanvas.inspectedType === ${JSON.stringify(type)} &&
        edmCanvas.graph.getCell('type:${type}').attr('inspectOutline/display') !== 'none'`);
    assert.ok(await outlined('BeamState'), 'the type of the open entity is outlined');
    // the link to DT Explorer, served by MuPIF DB next to the API (when installed: DT_EXPLORER_PATH)
    const explorer = await page.eval(`[...document.querySelectorAll('#data-pane a')].find(a => a.textContent === 'Open in DT Explorer')?.href`);
    const stateId = await page.eval(`document.querySelector('#data-pane h3').textContent.split(' ').pop()`);
    assert.equal(explorer, new URL(`../dt_explorer/?db=${encodeURIComponent(EDM_DB)}&type=BeamState&id=${stateId}`, API_URL).toString());
    if(process.env.DT_EXPLORER_SERVED){
        const r = await fetch(explorer);
        assert.ok(r.ok && (await r.text()).includes('DT Explorer'), `DT Explorer not served at ${explorer}`);
    }
    const stateRows = await page.eval(`Object.fromEntries([...document.querySelectorAll('#data-pane .data-table.entity tr')].map(tr => [tr.cells[0].textContent, tr.cells[1].textContent]))`);
    assert.match(stateRows.beam, /^Beam …/);
    assert.match(stateRows.csState, /CrossSectionState …/);
    assert.equal(stateRows.npointz, '—');
    await page.click('#data-pane .data-table.entity tr:first-child .entity-chip');
    await page.until(`document.querySelector('#data-pane h3')?.textContent.startsWith('Beam ')`);
    assert.ok(await outlined('Beam'), 'following a link moves the outline');
    const lengthText = await page.eval(`[...document.querySelectorAll('#data-pane .data-table.entity tr')].find(tr => tr.cells[0].textContent === 'length').cells[1].textContent`);
    assert.equal(lengthText, '2.5 m');
    await page.shot('data-entity');
    await clickButton(page, '#data-pane', '‹ Back');
    await page.until(`document.querySelector('#data-pane h3')?.textContent.startsWith('BeamState')`);
    await type(page, '#data-pane .data-path', 'csState[:].bendingMoment');
    await page.key('Enter', 'Enter', 13);
    await page.until(`document.querySelector('#data-pane .data-json')?.textContent.includes('kN m')`);
    await clickButton(page, '#data-pane', '‹ Back to the list');
    await clickButton(page, '#data-pane', 'Find');
    await page.until(`document.querySelector('#data-pane .insp-sub:last-of-type')?.textContent === '1 found' || [...document.querySelectorAll('#data-pane .insp-sub')].some(p => p.textContent === '1 found')`);
    // with an entity open, clicking the box of another type shows that type
    await page.click('#data-pane .data-chips .entity-chip');
    await page.until(`edmCanvas.inspectedType === 'BeamState'`);
    await page.click(`${box('CrossSection')} [joint-selector="title"]`);
    await page.until(`document.querySelector('#data-pane h3')?.textContent === 'Entities of CrossSection'`);
    assert.equal(await page.eval('edmCanvas.inspectedType'), null);
    console.log('ok - listing entities, opening one, following a link, a path and a find');

    // the data check marks the type storing an attribute the schema does not have
    await page.mouse('mousePressed', 300, 700);
    await page.mouse('mouseReleased', 300, 700);
    await page.until('edmEditor.selection === null');
    await clickButton(page, '#data-pane', 'Check data against schema');
    await page.until(`[...document.querySelectorAll('#data-pane .insp-problems li')].some(li => li.textContent.includes('CTScan') && li.textContent.includes('stray'))`);
    assert.equal(await page.eval(`edmCanvas.graph.getCell('type:CTScan').attr('title/text')`), 'CTScan ⚠');
    // the stored entities of every type as badges
    const badge = type => page.eval(`edmCanvas.graph.getCell('type:${type}').attr('countText/text') ?? null`);
    assert.deepEqual([await badge('BeamState'), await badge('CrossSectionState'), await badge('CTScan'), await badge('MaterialRecord')], ['1', '1', '1', '0']);
    await page.shot('data-check');
    await page.click('.sidebar-tabs button[data-tab=schema]');
    console.log('ok - the data check reports and marks stored attributes not in the schema');

    // delete Beam.length (stored in entities), change the unit of Beam.height
    const beamRows = await page.eval(`edmCanvas.graph.getCell('type:Beam').get('edmRows')`);
    await page.click(row('Beam', beamRows.indexOf('length')));
    await page.eval('document.activeElement.blur()');
    await page.key('Delete', 'Delete', 46);
    await page.until(`!('length' in ${schema}.Beam)`);
    await page.click(row('Beam', (await page.eval(`edmCanvas.graph.getCell('type:Beam').get('edmRows')`)).indexOf('height')));
    await page.until(`!!document.querySelector('[data-field="attr:Beam.height:unit"]')`);
    await type(page, '[data-field="attr:Beam.height:unit"]', 'mm');
    await page.key('Enter', 'Enter', 13);
    await page.until(`${schema}.Beam.height.unit === 'mm'`);

    // save: the review shows the affected stored entities
    await page.eval('document.activeElement.blur()');
    await page.key('s', 'KeyS', 83, 2);
    await page.until(`!!document.querySelector('.review-table')`, 10000);
    const rows = await page.eval(`[...document.querySelectorAll('.review-table tbody tr')].map(tr => ({cls: tr.className, cells: [...tr.cells].map(c => c.textContent)}))`);
    const removed = rows.find(r => r.cells[1].startsWith('Beam.length'));
    const changed = rows.find(r => r.cells[1].startsWith('Beam.height'));
    assert.ok(removed && /danger/.test(removed.cls) && Number(removed.cells[2]) > 0, JSON.stringify(rows));
    assert.ok(changed && changed.cells[1].includes('unit: m → mm') && /not converted/.test(changed.cells[3]), JSON.stringify(rows));
    await page.shot('db-review');
    await page.click('.dialog button[data-value=save]');
    await page.until('!document.querySelector(".dialog") && !edmEditor.isDirty()', 10000);
    const stored = await storedSchema();
    assert.ok(!('length' in stored.Beam));
    assert.equal(stored.Beam.height.unit, 'mm');
    console.log('ok - saving shows the affected entities and replaces the stored schema');

    // a unit MuPIF DB does not know: the dry run refuses the schema, nothing is saved
    await type(page, '[data-field="attr:Beam.height:unit"]', 'parsecs per fortnight');
    await page.key('Enter', 'Enter', 13);
    await page.until(`${schema}.Beam.height.unit === 'parsecs per fortnight'`);
    await page.eval('document.activeElement.blur()');
    await page.key('s', 'KeyS', 83, 2);
    await page.until(`document.querySelector('.dialog .dialog-error')?.textContent.includes('parsecs')`, 10000);
    await page.shot('db-refused');
    await page.click('.dialog button');
    assert.equal((await storedSchema()).Beam.height.unit, 'mm');
    console.log('ok - a unit unknown to MuPIF DB is refused before saving');

    checkErrors();
    console.log('all database checks passed');
}catch(err){
    failed = true;
    console.error('not ok -', err.message);
}finally{
    browser?.close();
    server.close();
}
process.exit(failed ? 1 : 0);
