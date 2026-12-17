/**
 * Dialogs of MuPIF DB: connecting and choosing a database, and the review before saving a schema to it.
 */
import {openDialog, field, h} from './Dialogs.js';
import {MupifDbClient} from '../api/MupifDbClient.js';

/** Storage key of the last API URL (not the credentials, which are never stored). */
const LAST_URL_KEY = 'edm-editor:api-url';

/**
 * The API URL the login dialog proposes. It is never taken from the page's URL: a crafted link could otherwise
 * propose a server of its author, to which the user would send their password.
 *
 * @returns {string} the last one used (remembered by the browser), else ``/api/`` of the page's server
 */
export function defaultApiUrl(){
    try{
        const last = localStorage.getItem(LAST_URL_KEY);
        if(last) return last;
    }catch{ /* storage disabled */ }
    return new URL('/api/', location.href).toString();
}

/**
 * Log in to MuPIF DB (if not yet) and choose a database.
 *
 * @param {Object} options
 * @param {?MupifDbClient} options.client - a logged-in client to reuse, or null
 * @param {string} options.title - e.g. 'Open from MuPIF DB'
 * @param {string} options.action - label of the confirming button
 * @param {boolean} options.allowNew - a new database name may be typed (saving)
 * @param {?string} [options.current] - database to preselect
 * @returns {Promise<?{client: MupifDbClient, db: string}>} null if cancelled
 */
export async function chooseDatabase({client, title, action, allowNew, current = null}){
    if(!client?.isLoggedIn()){
        client = await connectDialog();
        if(!client) return null;
    }
    let databases = null, listError = null;
    try{
        databases = await client.listDatabases();
    }catch(err){
        listError = err.message;
    }
    const select = h('select', {name: 'database'});
    for(const db of databases ?? []) select.append(h('option', {value: db, textContent: db, selected: db === current}));
    const body = h('div', {className: 'dialog-body'},
        h('p', {className: 'dialog-note', textContent: `${client.apiUrl}`}));
    if(databases?.length) body.append(h('label', {className: 'dialog-field'}, h('span', {textContent: 'Database'}), select));
    else body.append(h('p', {className: 'dialog-note', textContent: listError ? `Databases cannot be listed: ${listError}` : 'There is no EDM database yet.'}));
    const typed = field(allowNew ? 'Or a new database' : 'Or a database name', {name: 'newDatabase', placeholder: 'name'});
    body.append(typed.row);
    const error = h('p', {className: 'dialog-error'});
    body.append(error);
    let chosen = null;
    const ok = await openDialog({title, body, buttons: [{label: 'Cancel', value: null}, {label: action, value: 'ok', primary: true}],
        onChoose: () => {
            chosen = typed.input.value.trim() || (databases?.length ? select.value : '');
            if(!chosen){ error.textContent = 'Choose or type a database.'; return false; }
            return true;
        }});
    return ok ? {client, db: chosen} : null;
}

/**
 * Ask for the API URL and the account, and log in.
 *
 * @returns {Promise<?MupifDbClient>} a logged-in client; null if cancelled
 */
export async function connectDialog(){
    const url = field('MuPIF DB API', {name: 'api', value: defaultApiUrl(), placeholder: 'https://server/api/'});
    const user = field('E-mail', {name: 'username', autocomplete: 'username'});
    const pass = field('Password', {name: 'password', type: 'password', autocomplete: 'current-password'});
    const error = h('p', {className: 'dialog-error'});
    const body = h('div', {className: 'dialog-body'}, url.row, user.row, pass.row,
        h('p', {className: 'dialog-note', textContent: 'The password is kept in this page only, for renewing the session.'}), error);
    let client = null;
    const ok = await openDialog({title: 'Log in to MuPIF DB', body, buttons: [{label: 'Cancel', value: null}, {label: 'Log in', value: 'ok', primary: true}],
        onChoose: async () => {
            error.textContent = '';
            try{
                client = new MupifDbClient(url.input.value.trim());
                await client.login(user.input.value.trim(), pass.input.value);
                try{ localStorage.setItem(LAST_URL_KEY, client.apiUrl); }catch{ /* storage disabled */ }
                return true;
            }catch(err){
                error.textContent = err.message;
                return false;
            }
        }});
    return ok ? client : null;
}

/**
 * Show the review before saving and ask for confirmation.
 *
 * @param {string} db
 * @param {string} server - API URL
 * @param {import('../review.js').SaveReview} review
 * @param {function(): Promise<void>} save - saves the schema; its error is shown in the dialog
 * @returns {Promise<boolean>} whether the schema was saved
 */
export async function reviewDialog(db, server, review, save){
    const body = h('div', {className: 'dialog-body review'});
    body.append(h('p', {className: 'dialog-note', textContent: `${db} at ${server}`}));
    if(review.refused){
        body.append(h('p', {className: 'dialog-error', textContent: review.refused}));
        await openDialog({title: 'The schema cannot be saved', body, buttons: [{label: 'Close', value: null, primary: true}]});
        return false;
    }
    if(review.changedSinceLoad)
        body.append(h('p', {className: 'dialog-warning', textContent: review.exists ?
            'The schema stored in the database changed since you opened it (saved by someone else?). Saving replaces those changes.' :
            'The database has no schema any more.'}));
    if(review.unchanged) body.append(h('p', {textContent: 'The schema is the same as the stored one.'}));
    else if(!review.exists) body.append(h('p', {textContent: `A new EDM database with ${review.items.length} entity types is created.`}));
    const items = review.items.filter(i => review.exists || i.kind !== 'added');
    if(items.length > 0){
        const table = h('table', {className: 'review-table'},
            h('thead', {}, h('tr', {}, ...['Change', 'Item', 'Stored entities', 'Effect'].map(t => h('th', {textContent: t})))));
        const tbody = h('tbody');
        for(const i of items){
            const tr = h('tr', {className: `${i.kind}${i.danger ? ' danger' : ''}`},
                h('td', {textContent: i.kind === 'note' ? 'note' : i.kind}),
                h('td', {}, h('b', {textContent: i.attribute === null ? i.type : `${i.type}.${i.attribute}`}), h('br'), i.text),
                h('td', {textContent: i.affected === null ? '' : String(i.affected)}),
                h('td', {textContent: i.impact ?? ''}));
            tbody.append(tr);
        }
        table.append(tbody);
        body.append(table);
    }
    const dangers = review.items.filter(i => i.danger).length;
    if(dangers > 0)
        body.append(h('p', {className: 'dialog-warning', textContent:
            `${dangers} change${dangers > 1 ? 's affect' : ' affects'} stored entities (highlighted). MuPIF DB does not convert stored data.`}));
    const error = h('p', {className: 'dialog-error'});
    body.append(error);
    const saved = await openDialog({
        title: review.exists ? `Replace the schema of ${db}?` : `Create ${db}?`, body,
        buttons: [{label: 'Cancel', value: null}, {label: dangers > 0 ? 'Save anyway' : 'Save', value: 'save', primary: dangers === 0, danger: dangers > 0}],
        onChoose: async () => {
            error.textContent = '';
            try{ await save(); return true; }catch(err){
                error.textContent = err.status === 403 ? 'Saving a schema needs administrator rights in MuPIF DB.' : err.message;
                return false;
            }
        }});
    return saved === 'save';
}
