/**
 * Items of the context menus of the canvas (blank canvas, entity type, attribute row or link edge).
 */
import * as actions from '../actions.js';

/**
 * @param {import('../EdmEditor.js').EdmEditor} editor
 * @param {?string} type - right-clicked type, null for the blank canvas
 * @param {?string} attribute - right-clicked attribute row or link edge, null for the type itself
 * @param {{x: number, y: number}} point - canvas point of the click (where a new type is placed)
 * @param {function(string): boolean} confirm - asks the user to confirm (message)
 * @returns {import('./ContextMenu.js').MenuItem[]}
 */
export function canvasMenuItems(editor, type, attribute, point, confirm){
    if(type === null)
        return [{label: 'Add entity type here', action: () => actions.addType(editor, point)}];
    if(attribute !== null){
        const attr = editor.schema.attribute(type, attribute);
        const names = [...editor.schema.attributes(type).keys()];
        return [
            {label: `Edit ${attribute}`, action: () => editor.select({type, attribute})},
            ...(attr.isLink() ? [{label: `Go to ${attr.link}`, action: () => editor.select({type: attr.link, attribute: null}),
                disabled: !editor.schema.types.has(attr.link)}] : []),
            {label: 'Move up', action: () => actions.moveAttribute(editor, type, attribute, -1), disabled: names[0] === attribute, separator: true},
            {label: 'Move down', action: () => actions.moveAttribute(editor, type, attribute, 1), disabled: names.at(-1) === attribute},
            {label: `Delete ${attribute}`, action: () => actions.deleteItem(editor, type, attribute, confirm), danger: true, separator: true},
        ];
    }
    const collapsed = editor.collapsed.has(type);
    return [
        {label: `Edit ${type}`, action: () => editor.select({type, attribute: null})},
        {label: collapsed ? 'Expand (show all attributes)' : 'Collapse (show only the links)', action: () => editor.toggleCollapsed(type)},
        {label: 'Add value attribute', action: () => actions.addValueAttribute(editor, type), separator: true},
        {label: `Add link to ${type} itself`, action: () => actions.addLink(editor, type, type)},
        {label: `Delete ${type}`, action: () => actions.deleteItem(editor, type, null, confirm), danger: true, separator: true},
    ];
}
