/**
 * JointJS cell types of the canvas: the box of an entity type and the edge of a link attribute.
 *
 * ``edm.Type`` is a box with a header (type name) and one row per attribute (see ``describe.js``); its markup is
 * built per instance, one ``rowBg<i>``/``rowText<i>`` pair per row, so that a click can tell the row from the
 * ``joint-selector`` attribute of the clicked SVG element. Ports: one ``out`` port per link row, at the right end
 * of the row (the source of the edge, and the handle to re-target the link), the ``add`` port (a "+" at the right
 * of the header, the handle to add a link) and the ``head`` port at the left of the header (the target of edges;
 * links can be dropped onto it).
 *
 * ``edm.Link`` is the edge from a link row to the linked type: an arrow for a single entity, a crow's foot for a
 * list of entities (as the ``schema/graphviz`` output of MuPIF DB).
 *
 * The browser globals ``joint`` (JointJS) and ``document`` are used.
 */
import {BOX, rowCenter} from './describe.js';

/** Font of the canvas texts. */
export const FONT_FAMILY = 'Helvetica, Arial, sans-serif';

/** Colors of the canvas. */
export const COLORS = {
    paper: '#f7f8fa', grid: '#c9ced6', body: '#ffffff', stroke: '#8c959f', header: '#8fd3f4', text: '#1f2328',
    muted: '#57606a', link: '#555555', linkRow: '#0b5394', addLink: '#1a7f37', selected: '#e36209', selectedRow: '#fff1e5',
    error: '#cf222e', errorRow: '#ffebe9', dataWarning: '#ffb3ab',
};

/** Marker at the target of a single link (arrow) and of a list of links (crow's foot). */
const MARKERS = {
    single: {type: 'path', d: 'M 9 -5 0 0 9 5 z'},
    list: {type: 'path', fill: 'none', 'stroke-width': 1.5, d: 'M 11 0 L 0 -6 M 11 0 L 0 0 M 11 0 L 0 6 M 11 -6 L 11 6'},
};

let defined = false;

/** Define the cell types (once). */
export function defineShapes(){
    if(defined) return;
    defined = true;
    joint.dia.Element.define('edm.Type', {
        attrs: {
            body: {width: 'calc(w)', height: 'calc(h)', rx: 6, ry: 6, fill: COLORS.body, stroke: COLORS.stroke, strokeWidth: 1,
                filter: {name: 'dropShadow', args: {dx: 0, dy: 1, blur: 3, color: '#000000', opacity: 0.15}}},
            header: {width: 'calc(w)', height: BOX.HEADER_H, rx: 6, ry: 6, fill: COLORS.header},
            headerBase: {y: BOX.HEADER_H - 6, width: 'calc(w)', height: 6, fill: COLORS.header},
            title: {x: BOX.PAD, y: BOX.HEADER_H / 2, textVerticalAnchor: 'middle', fontSize: BOX.TITLE_FONT, fontWeight: 'bold',
                fontFamily: FONT_FAMILY, fill: COLORS.text, cursor: 'move'},
        },
        ports: {
            groups: {
                out: {
                    position: {name: 'absolute'},
                    markup: [{tagName: 'circle', selector: 'portBody'}],
                    attrs: {portBody: {r: BOX.PORT_R, magnet: true, fill: COLORS.linkRow, stroke: '#ffffff', strokeWidth: 1.5, cursor: 'crosshair'}},
                },
                // the "+" at the right of the header: dragging from it onto a type adds a link to it
                add: {
                    position: {name: 'absolute'},
                    markup: [{tagName: 'circle', selector: 'portBody'}, {tagName: 'text', selector: 'portLabel'},
                        {tagName: 'title', selector: 'portTitle'}],
                    attrs: {
                        portBody: {r: 7, magnet: true, fill: COLORS.addLink, stroke: '#ffffff', strokeWidth: 1.5, cursor: 'crosshair'},
                        portLabel: {text: '+', fill: '#ffffff', fontSize: 12, fontWeight: 'bold', fontFamily: FONT_FAMILY,
                            textAnchor: 'middle', textVerticalAnchor: 'middle', pointerEvents: 'none'},
                        portTitle: {text: 'Drag onto an entity type to add a link to it'},
                    },
                },
                head: {
                    position: {name: 'absolute'},
                    markup: [{tagName: 'circle', selector: 'portBody'}],
                    // passive: links can end here but not start here
                    attrs: {portBody: {r: 4, magnet: 'passive', fill: COLORS.stroke, stroke: '#ffffff', strokeWidth: 1}},
                },
            },
        },
    });
    joint.shapes.standard.Link.define('edm.Link', {
        attrs: {line: {stroke: COLORS.link, strokeWidth: 1.5, targetMarker: MARKERS.single}},
        connector: {name: 'curve', args: {sourceDirection: 'right', targetDirection: 'left'}},
        z: -1,
    });
}

/** @type {?CanvasRenderingContext2D} */
let measureContext = null;

/**
 * Width of a text in the canvas font (browser text metrics).
 *
 * @param {string} text
 * @param {number} size - font size
 * @param {boolean} bold
 * @returns {number}
 */
export function measureText(text, size, bold){
    measureContext ??= document.createElement('canvas').getContext('2d');
    measureContext.font = `${bold ? 'bold ' : ''}${size}px ${FONT_FAMILY}`;
    return measureContext.measureText(text).width;
}

/** @param {string} type @returns {string} cell id of a type box */
export function typeCellId(type){
    return `type:${type}`;
}

/** @param {string} attribute - link attribute @returns {string} id of the out port of its row */
export function linkPortId(attribute){
    return `link:${attribute}`;
}

/**
 * Create the box of an entity type.
 *
 * @param {string} type
 * @param {import('./describe.js').Row[]} rows
 * @param {{x: number, y: number}} position
 * @param {{w: number, h: number}} size
 * @param {Object} [marks]
 * @param {?string} [marks.selectedAttribute] - attribute row to highlight
 * @param {boolean} [marks.selected] - whether the type is selected
 * @param {Set<string>} [marks.errorAttributes] - rows with errors (red)
 * @param {boolean} [marks.error] - whether the type itself has an error
 * @param {?string} [marks.dataWarning] - problem of the stored data of the type (data check): red header with ⚠
 * @returns {joint.dia.Element}
 */
export function createTypeCell(type, rows, position, size, marks = {}){
    const {selectedAttribute = null, selected = false, errorAttributes = new Set(), error = false, dataWarning = null} = marks;
    const markup = [
        {tagName: 'rect', selector: 'body'},
        {tagName: 'rect', selector: 'header'},
        {tagName: 'rect', selector: 'headerBase'},
        {tagName: 'text', selector: 'title'},
    ];
    const attrs = {
        body: {stroke: selected && selectedAttribute === null ? COLORS.selected : (error ? COLORS.error : COLORS.stroke),
            strokeWidth: selected && selectedAttribute === null ? 2.5 : 1},
        title: {text: dataWarning ? `${type} ⚠` : type},
        ...(dataWarning ? {header: {fill: COLORS.dataWarning}, headerBase: {fill: COLORS.dataWarning}} : {}),
    };
    rows.forEach((row, i) => {
        markup.push({tagName: 'rect', selector: `rowBg${i}`}, {tagName: 'text', selector: `rowText${i}`});
        const fill = row.name === selectedAttribute ? COLORS.selectedRow : (errorAttributes.has(row.name) ? COLORS.errorRow : 'transparent');
        attrs[`rowBg${i}`] = {x: 1, y: BOX.HEADER_H + i * BOX.ROW_H, width: size.w - 2, height: BOX.ROW_H, fill, cursor: 'pointer'};
        attrs[`rowText${i}`] = {x: BOX.PAD, y: rowCenter(i), text: row.text, textVerticalAnchor: 'middle', fontSize: BOX.FONT,
            fontFamily: FONT_FAMILY, fill: errorAttributes.has(row.name) ? COLORS.error : (row.link ? COLORS.linkRow : COLORS.text),
            pointerEvents: 'none'};
    });
    const ports = [{id: 'head', group: 'head', args: {x: 0, y: BOX.HEADER_H / 2}},
        {id: 'add', group: 'add', args: {x: size.w, y: BOX.HEADER_H / 2}}];
    rows.forEach((row, i) => {
        if(row.link !== null) ports.push({id: linkPortId(row.name), group: 'out', args: {x: size.w, y: rowCenter(i)}});
    });
    return new joint.shapes.edm.Type({
        id: typeCellId(type),
        position: {x: position.x, y: position.y},
        size: {width: size.w, height: size.h},
        markup,
        attrs,
        ports: {items: ports},
        edmType: type,
        edmRows: rows.map(r => r.name),
    });
}

/**
 * Create the edge of a link attribute.
 *
 * @param {string} type - type holding the link
 * @param {import('./describe.js').Row} row - the link row
 * @param {boolean} selected - whether the link attribute is selected
 * @returns {joint.dia.Link}
 */
export function createLinkCell(type, row, selected){
    return new joint.shapes.edm.Link({
        id: `edge:${type}.${row.name}`,
        source: {id: typeCellId(type), port: linkPortId(row.name)},
        target: {id: typeCellId(row.link), port: 'head'},
        attrs: {line: {targetMarker: row.list ? MARKERS.list : MARKERS.single,
            stroke: selected ? COLORS.selected : COLORS.link, strokeWidth: selected ? 2.5 : 1.5}},
        edmType: type,
        edmAttribute: row.name,
    });
}
