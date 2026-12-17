/**
 * Schema files: reading a file chosen (or dropped) by the user, writing a schema for download.
 *
 * ``parseSchemaText`` and ``schemaFileText`` have no DOM dependency (tested in Node); ``readSchemaFile`` and
 * ``downloadText`` use the browser's ``File`` and download link.
 */
import {Schema, formatSchemaJSON} from './model/Schema.js';

/**
 * Read a schema document from the text of a file.
 *
 * @param {string} text
 * @param {string} name - file name, for error messages
 * @returns {Schema}
 * @throws {Error} naming the file: invalid JSON (with the position), or not a schema
 */
export function parseSchemaText(text, name){
    let doc;
    try{
        doc = JSON.parse(text);
    }catch(err){
        throw new Error(`${name} is not valid JSON: ${err.message}`);
    }
    try{
        return Schema.fromJSON(doc);
    }catch(err){
        throw new Error(`${name} is not an EDM schema: ${err.message}`);
    }
}

/**
 * @param {Schema} schema
 * @returns {string} the file contents: the minimal form, one attribute per line
 */
export function schemaFileText(schema){
    return formatSchemaJSON(schema.toJSON());
}

/**
 * @param {string} name - a file name chosen by the user
 * @returns {string} the name with a ``.json`` extension
 */
export function jsonFileName(name){
    const base = (name || 'schema').trim() || 'schema';
    return /\.json$/i.test(base) ? base : `${base}.json`;
}

/**
 * Read a schema file chosen or dropped by the user.
 *
 * @param {File} file
 * @returns {Promise<Schema>}
 */
export async function readSchemaFile(file){
    return parseSchemaText(await file.text(), file.name);
}

/**
 * Let the browser download a text as a file.
 *
 * @param {string} name - file name
 * @param {string} text
 * @param {string} [mime='application/json']
 */
export function downloadText(name, text, mime = 'application/json'){
    const url = URL.createObjectURL(new Blob([text], {type: mime}));
    const a = Object.assign(document.createElement('a'), {href: url, download: name});
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
