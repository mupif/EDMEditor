/**
 * Tests of the MuPIF DB API client (src/api/MupifDbClient.js) against a fake API.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MupifDbClient, ApiError, tokenExpiration} from '../src/api/MupifDbClient.js';

/**
 * A fake of the MuPIF DB API: one account, tokens valid for an hour of the fake clock, EDM schemas in memory.
 *
 * @returns {{fetch: function, calls: string[], clock: {t: number}, state: Object}}
 */
function fakeApi(){
    const clock = {t: Date.parse('2026-01-01T00:00:00Z')};
    const state = {tokens: new Set(), n: 0, schemas: {dms1: {T: {meta: {dtype: 'object'}}}}, revoke: false};
    const calls = [];
    const json = (status, body) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
    const issue = () => {
        const token = `tok${++state.n}`;
        state.tokens.add(token);
        return json(200, {access_token: token, token_type: 'bearer', expires_at: new Date(clock.t + 3600e3).toISOString().replace('Z', '123+00:00')});
    };
    const fetch = async (url, init = {}) => {
        const u = new URL(url);
        const path = u.pathname.replace(/^\/api\//, '');
        calls.push(`${init.method ?? 'GET'} ${path}${u.search}`);
        if(path === 'login'){
            const form = new URLSearchParams(init.body);
            return form.get('username') === 'a@b' && form.get('password') === 'pw' ? issue() : json(400, {detail: 'Incorrect username or password'});
        }
        const auth = init.headers?.Authorization?.replace('Bearer ', '');
        if(path === 'refresh_token') return state.tokens.has(auth) ? issue() : json(401, {detail: 'Invalid token'});
        if(!state.tokens.has(auth) || state.revoke){ state.revoke = false; return json(401, {detail: 'Not authenticated'}); }
        if(path === 'EDM/') return json(200, Object.keys(state.schemas));
        const m = /^EDM\/([^/]+)\/schema(\/usage)?$/.exec(path);
        if(!m) return json(404, {detail: 'Not Found'});
        const db = decodeURIComponent(m[1]);
        if(m[2]) return json(200, {types: {}, collectionsWithoutType: {}});
        if((init.method ?? 'GET') === 'GET') return db in state.schemas ? json(200, state.schemas[db]) : json(404, {detail: `schema not found in db='${db}'`});
        const body = JSON.parse(init.body);
        if(JSON.stringify(body).includes('parsec')) return json(422, {status_code: 422, message: "Value error, 'parsec per day' did not parse", data: null});
        if(u.searchParams.get('dry_run') === 'true') return json(200, body);
        state.schemas[db] = body;
        return json(200, null);
    };
    return {fetch, calls, clock, state};
}

/** @returns {{api: ReturnType<typeof fakeApi>, client: MupifDbClient}} */
function setup(){
    const api = fakeApi();
    return {api, client: new MupifDbClient('http://h/api', {fetch: api.fetch, now: () => api.clock.t})};
}

test('login, then requests with the token; wrong credentials give the API reason', async () => {
    const {api, client} = setup();
    await assert.rejects(client.listDatabases(), err => err instanceof ApiError && err.status === 401);
    await assert.rejects(client.login('a@b', 'wrong'), {name: 'ApiError', status: 400, message: 'Incorrect username or password'});
    await client.login('a@b', 'pw');
    assert.deepEqual(await client.listDatabases(), ['dms1']);
    assert.deepEqual(await client.getSchema('dms1'), {T: {meta: {dtype: 'object'}}});
    assert.deepEqual(api.calls, ['POST login', 'POST login', 'GET EDM/', 'GET EDM/dms1/schema']);
});

test('the token is refreshed near its expiry and renewed after it; a 401 is retried once after a login', async () => {
    const {api, client} = setup();
    await client.login('a@b', 'pw');
    api.clock.t += 50 * 60e3;   // 10 minutes before expiry: refresh
    await client.listDatabases();
    assert.equal(api.calls.at(-2), 'POST refresh_token');
    api.clock.t += 2 * 3600e3;  // expired: login
    await client.listDatabases();
    assert.equal(api.calls.at(-2), 'POST login');
    api.state.revoke = true;     // the server dropped the session: 401, new login, repeated request
    assert.deepEqual(await client.listDatabases(), ['dms1']);
    assert.deepEqual(api.calls.slice(-3), ['GET EDM/', 'POST login', 'GET EDM/']);
    // concurrent requests share one login
    client.token = null;
    const before = api.calls.filter(c => c === 'POST login').length;
    await Promise.all([client.listDatabases(), client.listDatabases(), client.getSchema('dms1')]);
    assert.equal(api.calls.filter(c => c === 'POST login').length, before + 1);
});

test('schema: validate (dry run), save (force), usage; errors with the API reason', async () => {
    const {api, client} = setup();
    await client.login('a@b', 'pw');
    const doc = {A: {x: {unit: 'm'}}};
    assert.deepEqual(await client.validateSchema('new db', doc), doc);
    assert.ok(api.calls.at(-1).startsWith('POST EDM/new%20db/schema?dry_run=true'));
    assert.ok(!('new db' in api.state.schemas));
    await client.saveSchema('new db', doc);
    assert.equal(api.calls.at(-1), 'POST EDM/new%20db/schema?force=true');
    assert.deepEqual(api.state.schemas['new db'], doc);
    assert.deepEqual(await client.getUsage('dms1'), {types: {}, collectionsWithoutType: {}});
    await assert.rejects(client.validateSchema('dms1', {A: {x: {unit: 'parsec per day'}}}), {status: 422, message: /parsec per day/});
    await assert.rejects(client.getSchema('nope'), {status: 404, message: "schema not found in db='nope'"});
});

test('unreachable server and token expiry formats', async () => {
    const client = new MupifDbClient('http://h/api/', {fetch: async url => {
        if(url.endsWith('login')) return new Response(JSON.stringify({access_token: 'x'}), {status: 200});
        throw new TypeError('Failed to fetch');
    }});
    await client.login('a', 'b');
    await assert.rejects(client.listDatabases(), {status: 0, message: /cannot be reached/});
    assert.equal(tokenExpiration({access_token: 'x', expires_at: '2026-01-01T00:00:00.123456+00:00'}), Date.parse('2026-01-01T00:00:00.123Z'));
    const jwt = 'h.' + btoa(JSON.stringify({exp: 1700000000})) + '.s';
    assert.equal(tokenExpiration({access_token: jwt}), 1700000000e3);
    assert.equal(tokenExpiration({access_token: 'opaque'}), 0);
});
