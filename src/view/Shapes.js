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

/** Colors of the canvas in the light and the dark theme (after CANVAS_THEMES of webWE). */
export const CANVAS_THEMES = {
    light: {
        paper: '#f7f8fa', grid: '#c9ced6', body: '#ffffff', stroke: '#8c959f', header: '#8fd3f4', headerText: '#1f2328',
        text: '#1f2328', muted: '#57606a', link: '#555555', linkRow: '#0b5394', portStroke: '#ffffff', addLink: '#1a7f37',
        selected: '#e36209', selectedRow: '#fff1e5', error: '#cf222e', errorRow: '#ffebe9', dataWarning: '#ffb3ab',
        inspected: '#0969da', badge: '#57606a', badgeText: '#ffffff', shadow: 0.15,
    },
    dark: {
        paper: '#0d1117', grid: '#2d333b', body: '#1c2128', stroke: '#545d68', header: '#1f4e6e', headerText: '#e6edf3',
        text: '#e6edf3', muted: '#9aa5b1', link: '#9aa5b1', linkRow: '#79c0ff', portStroke: '#1c2128', addLink: '#2ea043',
        selected: '#f0883e', selectedRow: '#3d2a1a', error: '#f85149', errorRow: '#3c1618', dataWarning: '#8b2c26',
        inspected: '#58a6ff', badge: '#0d1117', badgeText: '#e6edf3', shadow: 0.5,
    },
};

/** Colors of the canvas in use (the current theme, see ``setCanvasTheme``). */
export const COLORS = {...CANVAS_THEMES.light};

/**
 * Select the colors of the canvas; it must be redrawn afterwards (the colors are given to every cell when it is
 * created).
 *
 * @param {string} name - 'light' or 'dark'
 */
export function setCanvasTheme(name){
    Object.assign(COLORS, CANVAS_THEMES[name] ?? CANVAS_THEMES.light);
}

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

/** Geometry of the count badge in the header (right of it is the "+" port). */
export const BADGE = {H: 16, RIGHT: 14, FONT: 10};

/**
 * @param {number} count
 * @returns {string} the count as shown: ``999``, ``1k``, ``1.2k``, ``35k``, ``1.3M``, ``34M`` (one decimal below 10,
 *     the next unit from 999.5 on)
 */
export function formatCount(count){
    if(count < 1000) return String(count);
    for(const [d, unit] of [[1e3, 'k'], [1e6, 'M'], [1e9, 'G']]){
        const v = count / d;
        if(v < 999.5 || unit === 'G') return (v < 9.95 ? v.toFixed(1).replace(/\.0$/, '') : String(Math.round(v))) + unit;
    }
}

/**
 * @param {number} count
 * @returns {number} width of the count badge
 */
export function badgeWidth(count){
    return Math.max(BADGE.H, formatCount(count).length * 6.2 + 10);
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
 * @param {?number} [marks.count] - number of stored entities (data check or count): a badge in the header
 * @param {boolean} [marks.inspected] - an entity of this type is open in the data inspection: dashed outline
 * @param {boolean} [marks.collapsed] - the type is collapsed (the toggle shows ▸ instead of ▾)
 * @returns {joint.dia.Element}
 */
export function createTypeCell(type, rows, position, size, marks = {}){
    const {selectedAttribute = null, selected = false, errorAttributes = new Set(), error = false, dataWarning = null,
        count = null, inspected = false, collapsed = false} = marks;
    const markup = [
        {tagName: 'rect', selector: 'inspectOutline'},
        {tagName: 'rect', selector: 'body'},
        {tagName: 'rect', selector: 'header'},
        {tagName: 'rect', selector: 'headerBase'},
        {tagName: 'text', selector: 'title'},
        {tagName: 'text', selector: 'toggle', children: [{tagName: 'title', selector: 'toggleTitle'}]},
    ];
    const headerFill = dataWarning ? COLORS.dataWarning : COLORS.header;
    // the colors of the theme are given to every cell (the defaults of the shape are those of the light theme)
    const attrs = {
        body: {fill: COLORS.body, stroke: selected && selectedAttribute === null ? COLORS.selected : (error ? COLORS.error : COLORS.stroke),
            strokeWidth: selected && selectedAttribute === null ? 2.5 : 1,
            filter: {name: 'dropShadow', args: {dx: 0, dy: 1, blur: 3, color: '#000000', opacity: COLORS.shadow}}},
        header: {fill: headerFill},
        headerBase: {fill: headerFill},
        title: {x: BOX.PAD + BOX.TOGGLE_W, text: dataWarning ? `${type} ⚠` : type, fill: COLORS.headerText},
        // ▾ expanded, ▸ collapsed (only the links and a summary of the values are shown)
        toggle: {x: BOX.PAD - 2, y: BOX.HEADER_H / 2, text: collapsed ? '▸' : '▾', textVerticalAnchor: 'middle', fontSize: 11,
            fontFamily: FONT_FAMILY, fill: COLORS.headerText, cursor: 'pointer'},
        toggleTitle: {text: collapsed ? 'Expand: show all attributes' : 'Collapse: show only the links'},
        // outline around the box of the type of the entity open in the data inspection
        inspectOutline: {x: -5, y: -5, width: size.w + 10, height: size.h + 10, rx: 9, ry: 9, fill: 'none',
            stroke: COLORS.inspected, strokeWidth: 2.5, strokeDasharray: '6 3', display: inspected ? null : 'none', pointerEvents: 'none'},
    };
    if(count !== null){
        const w = badgeWidth(count);
        markup.push({tagName: 'rect', selector: 'countBody', children: [{tagName: 'title', selector: 'countTitle'}]},
            {tagName: 'text', selector: 'countText'});
        attrs.countBody = {x: size.w - BADGE.RIGHT - w, y: (BOX.HEADER_H - BADGE.H) / 2, width: w, height: BADGE.H, rx: BADGE.H / 2,
            ry: BADGE.H / 2, fill: COLORS.badge};
        attrs.countTitle = {text: `${count} stored ${count === 1 ? 'entity' : 'entities'}`};
        attrs.countText = {x: size.w - BADGE.RIGHT - w / 2, y: BOX.HEADER_H / 2, text: formatCount(count), textAnchor: 'middle',
            textVerticalAnchor: 'middle', fontSize: BADGE.FONT, fontFamily: FONT_FAMILY, fill: COLORS.badgeText, pointerEvents: 'none'};
    }
    rows.forEach((row, i) => {
        markup.push({tagName: 'rect', selector: `rowBg${i}`}, {tagName: 'text', selector: `rowText${i}`});
        // the summary row of a collapsed type stands for its values: an error in one of them shows on it
        const hasError = row.summary ? row.hidden.some(a => errorAttributes.has(a)) : errorAttributes.has(row.name);
        const fill = row.name !== null && row.name === selectedAttribute ? COLORS.selectedRow : (hasError ? COLORS.errorRow : 'transparent');
        attrs[`rowBg${i}`] = {x: 1, y: BOX.HEADER_H + i * BOX.ROW_H, width: size.w - 2, height: BOX.ROW_H, fill, cursor: 'pointer'};
        attrs[`rowText${i}`] = {x: BOX.PAD, y: rowCenter(i), text: row.text, textVerticalAnchor: 'middle', fontSize: BOX.FONT,
            fontFamily: FONT_FAMILY, fill: hasError ? COLORS.error : (row.link ? COLORS.linkRow : (row.summary ? COLORS.muted : COLORS.text)),
            fontStyle: row.summary ? 'italic' : 'normal', pointerEvents: 'none'};
    });
    const ports = [
        {id: 'head', group: 'head', args: {x: 0, y: BOX.HEADER_H / 2}, attrs: {portBody: {fill: COLORS.stroke, stroke: COLORS.portStroke}}},
        {id: 'add', group: 'add', args: {x: size.w, y: BOX.HEADER_H / 2}, attrs: {portBody: {fill: COLORS.addLink, stroke: COLORS.portStroke}}},
    ];
    rows.forEach((row, i) => {
        if(row.link !== null) ports.push({id: linkPortId(row.name), group: 'out', args: {x: size.w, y: rowCenter(i)},
            attrs: {portBody: {fill: COLORS.linkRow, stroke: COLORS.portStroke}}});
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
        edmSummaryRow: rows.findIndex(r => r.summary),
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
