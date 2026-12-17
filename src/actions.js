/**
 * Editing actions of the user interface (inspector, context menus, keyboard, dragging links on the canvas).
 *
 * Each action changes the schema through ``EdmEditor.edit`` (one undo step) and selects what it created, so that
 * the inspector shows it right away (e.g. to rename it). New types and attributes get free default names. The
 * module has no DOM dependency: confirmations are asked through a function given by the caller.
 */
import {Attribute, DTYPES} from './model/Schema.js';
import {linkName} from './view/forms.js';

/** Grid of positions (canvas units). */
const GRID = 10;

/**
 * Add an entity type without attributes.
 *
 * @param {import('./EdmEditor.js').EdmEditor} editor
 * @param {?{x: number, y: number}} [position] - where to place it (e.g. where a context menu was opened);
 *     default: placed by the layout
 * @returns {string} name of the new type
 */
export function addType(editor, position = null){
    const name = editor.schema.freeName('NewType');
    if(position) editor.positions.set(name, {x: Math.round(position.x / GRID) * GRID, y: Math.round(position.y / GRID) * GRID});
    editor.edit(s => s.addType(name));
    editor.select({type: name, attribute: null});
    return name;
}

/**
 * Add a value attribute (a float by default) to a type.
 *
 * @param {import('./EdmEditor.js').EdmEditor} editor
 * @param {string} type
 * @param {Object} [props] - properties of the attribute (see ``Attribute``)
 * @returns {string} name of the new attribute
 */
export function addValueAttribute(editor, type, props = {}){
    const name = editor.schema.freeName('value', type);
    editor.edit(s => s.addAttribute(type, name, new Attribute(props)));
    editor.select({type, attribute: name});
    return name;
}

/**
 * Add a link attribute from a type to another (or the same) type.
 *
 * @param {import('./EdmEditor.js').EdmEditor} editor
 * @param {string} type - type holding the link
 * @param {string} target - linked type
 * @param {boolean} [list=false] - a list of links (shape [-1])
 * @returns {string} name of the new attribute (from the target name, see ``linkName``)
 */
export function addLink(editor, type, target, list = false){
    const name = editor.schema.freeName(linkName(target, list), type);
    editor.edit(s => s.addAttribute(type, name, new Attribute({link: target, shape: list ? [-1] : []})));
    editor.select({type, attribute: name});
    return name;
}

/**
 * Change properties of an attribute. Switching between a value and a link clears what the other kind does not
 * have (a link has no unit, implicit keys nor dtype; a value has no link target).
 *
 * @param {import('./EdmEditor.js').EdmEditor} editor
 * @param {string} type
 * @param {string} name
 * @param {Object} changes - properties to set: dtype, unit, shape, link, implicit, extra
 */
export function updateAttribute(editor, type, name, changes){
    editor.edit(s => {
        const attr = s.attribute(type, name).clone();
        Object.assign(attr, changes);
        if(changes.link !== undefined && changes.link !== null){
            attr.unit = null;
            attr.implicit = {};
            attr.dtype = 'f';
            if(attr.shape.length > 1) attr.shape = [-1];
        }
        if(attr.link === null && !DTYPES.includes(attr.dtype)) attr.dtype = 'f';
        s.setAttribute(type, name, attr);
    });
}

/**
 * Make an attribute a link to *target*, or a value (target null).
 *
 * @param {import('./EdmEditor.js').EdmEditor} editor
 * @param {string} type
 * @param {string} name
 * @param {?string} target
 */
export function setLinkTarget(editor, type, name, target){
    if(target === null) updateAttribute(editor, type, name, {link: null, shape: []});
    else updateAttribute(editor, type, name, {link: target});
}

/**
 * Rename the selected item (type or attribute); the selection follows it.
 *
 * @param {import('./EdmEditor.js').EdmEditor} editor
 * @param {string} type
 * @param {?string} attribute - null to rename the type
 * @param {string} newName
 * @throws {import('./model/Schema.js').SchemaEditError} for an empty or existing name
 */
export function rename(editor, type, attribute, newName){
    if(attribute === null){
        const position = editor.positions.get(type);
        const collapsed = editor.collapsed.has(type);
        editor.edit(s => s.renameType(type, newName));
        if(collapsed && type !== newName) editor.setCollapsed([newName], true);
        if(position && type !== newName){
            editor.positions.set(newName, position);
            editor.history.amend();
        }
        editor.select({type: newName, attribute: null});
    }else{
        editor.edit(s => s.renameAttribute(type, attribute, newName));
        editor.select({type, attribute: newName});
    }
}

/**
 * Delete a type or an attribute. Deleting a type other types link to asks for confirmation first, then deletes
 * those links too.
 *
 * @param {import('./EdmEditor.js').EdmEditor} editor
 * @param {string} type
 * @param {?string} attribute - null to delete the type
 * @param {function(string): boolean} confirm - asks the user (message) whether to go on
 * @returns {boolean} whether it was deleted
 */
export function deleteItem(editor, type, attribute, confirm){
    if(attribute !== null){
        editor.edit(s => s.deleteAttribute(type, attribute));
        editor.select({type, attribute: null});
        return true;
    }
    const incoming = editor.schema.incomingLinks(type).filter(l => l.type !== type);
    if(incoming.length > 0 &&
        !confirm(`${type} is linked from ${incoming.map(l => `${l.type}.${l.attribute}`).join(', ')}. Delete these links as well?`))
        return false;
    editor.edit(s => s.deleteType(type, {removeIncomingLinks: true}));
    editor.select(null);
    return true;
}

/**
 * Move an attribute up or down within its type.
 *
 * @param {import('./EdmEditor.js').EdmEditor} editor
 * @param {string} type
 * @param {string} name
 * @param {number} delta - -1 up, +1 down
 */
export function moveAttribute(editor, type, name, delta){
    const names = [...editor.schema.attributes(type).keys()];
    const index = names.indexOf(name) + delta;
    if(index < 0 || index >= names.length) return;
    editor.edit(s => s.moveAttribute(type, name, index));
}
