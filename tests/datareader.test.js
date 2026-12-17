/**
 * Tests of the read-only data access (src/api/DataReader.js).
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MupifDbClient} from '../src/api/MupifDbClient.js';
import {DataReader} from '../src/api/DataReader.js';

/** A client whose requests are recorded; logged in, every answer is ``{}``. */
function recordingClient(){
    const requests = [];
    const fetch = async (url, init = {}) => {
        const u = new URL(url);
        if(u.pathname.endsWith('/login'))
            return new Response(JSON.stringify({access_token: 't', expires_at: '2999-01-01T00:00:00+00:00'}), {status: 200});
        requests.push({method: init.method ?? 'GET', path: u.pathname.replace(/^\/api\//, ''), query: Object.fromEntries(u.searchParams),
            body: init.body ? JSON.parse(init.body) : undefined});
        return new Response('{}', {status: 200});
    };
    return {client: new MupifDbClient('http://h/api/', {fetch}), requests};
}

test('creating a reader requests nothing; each read is one GET (find: PUT of a query)', async () => {
    const {client, requests} = recordingClient();
    await client.login('u', 'p');
    const r = new DataReader(client, 'my db');
    assert.equal(requests.length, 0);
    await r.listEntities('BeamState', 2, 50);
    await r.getEntity('BeamState', 'abc');
    await r.getPath('BeamState', 'abc', 'csState[:|eps_axial["value"]<800].bendingMoment');
    await r.find('BeamState', {'meta.execution': 'E1'});
    await r.usage();
    assert.deepEqual(requests.map(q => [q.method, q.path]), [
        ['GET', 'EDM/my%20db/BeamState'],
        ['GET', 'EDM/my%20db/BeamState/abc'],
        ['GET', 'EDM/my%20db/BeamState/abc'],
        ['PUT', 'EDM/my%20db/BeamState/find'],
        ['GET', 'EDM/my%20db/schema/usage'],
    ]);
    assert.deepEqual(requests[0].query, {page: '2', pageSize: '50'});
    assert.deepEqual(requests[1].query, {max_level: '1', meta: 'true'});
    assert.equal(requests[2].query.path, 'csState[:|eps_axial["value"]<800].bendingMoment');
    assert.deepEqual(requests[3].body, {filter: {'meta.execution': 'E1'}});
});

test('the reader has no writing method', () => {
    const methods = Object.getOwnPropertyNames(DataReader.prototype);
    assert.deepEqual(methods.sort(), ['constructor', 'find', 'getEntity', 'getPath', 'listEntities', 'path', 'usage'].sort());
});
