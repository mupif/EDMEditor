/**
 * The SVG canvas of the editor (JointJS): a box per entity type, an edge per link attribute.
 *
 * Model -> view
 * -------------
 * The editor (``EdmEditor``) is the source of truth. On its ``change`` event the canvas is rebuilt from the model
 * in one ``graph.resetCells``: the rows and sizes of the boxes come from ``describe.js``, the positions from
 * ``EdmEditor.layout`` (which places types without a position). On ``selection`` the cells are rebuilt too (the
 * selected box, row and edge are highlighted), keeping the zoom and pan. Validation errors are shown in red.
 *
 * View -> model
 * -------------
 * - clicking a row selects the attribute, clicking the header or the body of a box selects the type, clicking an
 *   edge selects its link attribute, clicking the blank canvas clears the selection; the ▾/▸ toggle of the header
 *   collapses or expands a type (a collapsed type shows its links and a summary row of its values, which expands it
 *   when clicked);
 * - dropping a dragged box stores its position (``EdmEditor.setPosition``, an undo step);
 * - the zoom, pan and fit are in ``ZoomPan.js``.
 *
 * - dragging from the "+" of a type, or from the dot of a link row, onto a type (its header port or its body;
 *   available targets are highlighted) calls the ``onLinkDrop`` hook (add a link, or change the target);
 * - right clicks call the ``onContextMenu`` hook.
 *
 * What the hooks do (actions, menus) is set up by the application (``main.js``).
 */
import {describeType, measureType, BOX} from './describe.js';
import {defineShapes, createTypeCell, createLinkCell, measureText, COLORS, setCanvasTheme, badgeWidth, BADGE} from './Shapes.js';
import {CanvasZoomPan} from './ZoomPan.js';
import {CanvasMinimap} from './Minimap.js';
import {validateSchema} from '../model/validate.js';

/**
 * @param {Event} evt - a pointer event on a cell
 * @returns {string} the ``joint-selector`` of the clicked part of the cell (texts are rendered in ``<tspan>``
 *     children, which have none: the nearest ancestor with one counts)
 */
function selectorOf(evt){
    return evt.target?.closest?.('[joint-selector]')?.getAttribute('joint-selector') ?? '';
}

export class CanvasView{
    /**
     * @param {import('../EdmEditor.js').EdmEditor} editor
     * @param {HTMLElement} el - element the paper fills
     */
    constructor(editor, el){
        defineShapes();
        this.editor = editor;
        this.graph = new joint.dia.Graph({}, {cellNamespace: joint.shapes});
        this.paper = new joint.dia.Paper({
            el,
            model: this.graph,
            cellViewNamespace: joint.shapes,
            width: '100%',
            height: '100%',
            gridSize: 10,
            drawGrid: {name: 'dot', args: {color: COLORS.grid}},
            background: {color: COLORS.paper},
            async: false,
            interactive: {elementMove: true, linkMove: false, labelMove: false, addLinkFromMagnet: true},
            defaultConnectionPoint: {name: 'boundary', args: {offset: 1}},
            // links are drawn from the "+" of a type (new link) or the dot of a link row (new target) onto a type
            defaultLink: () => new joint.shapes.edm.Link({attrs: {line: {stroke: COLORS.addLink, strokeDasharray: '5 3'}}}),
            // the port group is an attribute of the port's root element, which may be an ancestor of the magnet
            validateMagnet: (view, magnet) => ['add', 'out'].includes(view.findAttribute('port-group', magnet)),
            validateConnection: (sourceView, sourceMagnet, targetView, targetMagnet) =>
                targetView?.model?.isElement() === true && (!targetMagnet || targetView.findAttribute('port-group', targetMagnet) === 'head'),
            linkPinning: false,
            markAvailable: true,
            snapLinks: {radius: 30},
        });
        this.zoom = new CanvasZoomPan(this.paper);
        this.minimap = new CanvasMinimap(this);
        /** Hook: called with (type, attribute or null, event) on a right click of a box or an edge; null type for the
         * blank canvas. */
        this.onContextMenu = null;
        /** Hook: called with (type, attribute or null, target type) when a link is dragged from a type's "+"
         * (attribute null: a new link) or from a link row (its new target) and dropped onto a type. */
        this.onLinkDrop = null;
        /** Problems of the stored data per type (from the data check), marked on the boxes. @type {Map<string, string>} */
        this.dataMarks = new Map();
        /** Stored entities per type (from the data check or a count), shown as badges. @type {Map<string, number>} */
        this.dataCounts = new Map();
        /** Type of the entity open in the data inspection (outlined), or null. @type {?string} */
        this.inspectedType = null;

        this.paper.on('element:pointerclick', (view, evt) => this.onElementClick(view, evt));
        this.paper.on('link:pointerclick', view => this.editor.select({type: view.model.get('edmType'), attribute: view.model.get('edmAttribute')}));
        this.paper.on('blank:pointerclick', () => this.editor.select(null));
        this.paper.on('element:pointerup', view => this.onElementDrop(view));
        this.paper.on('element:contextmenu', (view, evt) => {
            evt.preventDefault();
            this.onContextMenu?.(view.model.get('edmType'), this.rowOfEvent(view, evt), evt);
        });
        this.paper.on('link:contextmenu', (view, evt) => {
            evt.preventDefault();
            const type = view.model.get('edmType');
            this.onContextMenu?.(type, view.model.get('edmAttribute'), evt);
        });
        this.paper.on('link:connect', view => this.onConnect(view.model));
        this.paper.on('blank:contextmenu', evt => {
            evt.preventDefault();
            this.onContextMenu?.(null, null, evt);
        });

        editor.on('change', opts => this.render({fit: !!opts?.fit}));
        editor.on('selection', () => this.render());
        editor.on('view', () => this.render());
    }

    /**
     * Sizes of the boxes of all types (browser text metrics).
     *
     * @returns {{rows: Map<string, import('./describe.js').Row[]>, sizes: Map<string, {w: number, h: number}>}}
     */
    measure(){
        const rows = new Map(), sizes = new Map();
        for(const type of this.editor.schema.typeNames()){
            const r = describeType(this.editor.schema, type, {collapsed: this.editor.collapsed.has(type)});
            rows.set(type, r);
            const size = measureType(type, r, measureText);
            // room for the count badge right of the type name
            const count = this.dataCounts.get(type);
            if(count !== undefined){
                const need = BOX.PAD + BOX.TOGGLE_W + measureText(type + ' ⚠', BOX.TITLE_FONT, true) + 8 + badgeWidth(count) + BADGE.RIGHT;
                size.w = Math.max(size.w, Math.ceil(need / BOX.GRID) * BOX.GRID);
            }
            sizes.set(type, size);
        }
        return {rows, sizes};
    }

    /**
     * Rebuild the canvas from the editor.
     *
     * @param {Object} [options]
     * @param {boolean} [options.fit=false] - fit the view to the schema (after opening one)
     * @param {boolean} [options.arrange=false] - place every type anew (View › Arrange)
     */
    render({fit = false, arrange = false} = {}){
        const {schema, selection} = this.editor;
        const {rows, sizes} = this.measure();
        const positions = this.editor.layout(sizes, {all: arrange});
        const errorAttributes = new Map(), errorTypes = new Set();
        for(const p of validateSchema(schema)){
            if(p.level !== 'error') continue;
            if(p.attribute === null) errorTypes.add(p.type);
            else{
                if(!errorAttributes.has(p.type)) errorAttributes.set(p.type, new Set());
                errorAttributes.get(p.type).add(p.attribute);
            }
        }
        const cells = [];
        for(const type of schema.typeNames()){
            const selected = selection?.type === type;
            cells.push(createTypeCell(type, rows.get(type), positions.get(type), sizes.get(type), {
                selected, selectedAttribute: selected ? selection.attribute : null,
                errorAttributes: errorAttributes.get(type) ?? new Set(), error: errorTypes.has(type),
                dataWarning: this.dataMarks.get(type) ?? null,
                count: this.dataCounts.get(type) ?? null,
                inspected: this.inspectedType === type,
                collapsed: this.editor.collapsed.has(type),
            }));
        }
        for(const type of schema.typeNames())
            for(const row of rows.get(type))
                if(row.link !== null && schema.types.has(row.link))
                    cells.push(createLinkCell(type, row, selection?.type === type && selection?.attribute === row.name));
        this.graph.resetCells(cells);
        if(fit) this.zoom.fit();
    }

    /**
     * Attribute row under a pointer event on a box.
     *
     * @param {joint.dia.ElementView} view
     * @param {Event} evt
     * @returns {?string} attribute name, or null for the header or body
     */
    rowOfEvent(view, evt){
        const selector = selectorOf(evt);
        const m = /^row(?:Bg|Text)(\d+)$/.exec(selector);
        return m ? view.model.get('edmRows')[Number(m[1])] ?? null : null;
    }

    /**
     * @param {joint.dia.ElementView} view - clicked box
     * @param {Event} evt
     */
    onElementClick(view, evt){
        const type = view.model.get('edmType');
        const selector = selectorOf(evt);
        const summary = view.model.get('edmSummaryRow');
        // the toggle in the header collapses or expands the type; the summary row of a collapsed type expands it
        if(selector === 'toggle' || (summary >= 0 && (selector === `rowBg${summary}` || selector === `rowText${summary}`))){
            this.editor.toggleCollapsed(type);
            return;
        }
        this.editor.select({type, attribute: this.rowOfEvent(view, evt)});
    }

    /** @param {joint.dia.ElementView} view - box dropped after a drag (or clicked) */
    onElementDrop(view){
        const p = view.model.position();
        this.editor.setPosition(view.model.get('edmType'), {x: p.x, y: p.y});
    }

    /**
     * A link was dragged onto a type: report it (the temporary link is removed by the re-render).
     *
     * @param {joint.dia.Link} link
     */
    onConnect(link){
        const source = link.source(), target = link.target();
        const sourceCell = this.graph.getCell(source.id), targetCell = this.graph.getCell(target.id);
        link.remove();
        if(!sourceCell || !targetCell) return;
        const attribute = source.port?.startsWith('link:') ? source.port.slice('link:'.length) : null;
        this.onLinkDrop?.(sourceCell.get('edmType'), attribute, targetCell.get('edmType'));
    }

    /**
     * The canvas point of a pointer event (e.g. where to place a type added from the context menu).
     *
     * @param {MouseEvent} evt
     * @returns {{x: number, y: number}}
     */
    localPoint(evt){
        return this.paper.clientToLocalPoint(evt.clientX, evt.clientY);
    }

    /**
     * Show what the stored data are (result of the data check or a count): the number of entities of every type
     * as a badge, and the types whose stored data do not match the schema; or clear both.
     *
     * @param {?{types: Object}} usage - answer of ``schema/usage``; null to clear
     */
    setDataMarks(usage){
        this.dataMarks = new Map();
        this.dataCounts = new Map();
        for(const [type, u] of Object.entries(usage?.types ?? {})){
            this.dataCounts.set(type, u.entities);
            const unknown = Object.keys(u.unknownAttributes ?? {});
            if(unknown.length > 0) this.dataMarks.set(type, `stored attributes not in the schema: ${unknown.join(', ')}`);
        }
        this.render();
    }

    /**
     * Outline the type of the entity open in the data inspection.
     *
     * @param {?string} type - null for none
     */
    setInspected(type){
        if(type === this.inspectedType) return;
        this.inspectedType = type;
        this.render();
    }

    /**
     * Switch the colors of the canvas (see ``ThemeManager``) and redraw it, keeping the view.
     *
     * @param {string} name - 'light' or 'dark'
     */
    applyTheme(name){
        setCanvasTheme(name);
        this.paper.drawBackground({color: COLORS.paper});
        this.paper.setGrid({name: 'dot', args: {color: COLORS.grid}});   // redraws the grid
        this.minimap.paper.drawBackground({color: COLORS.paper});
        this.render();
    }

    /** Re-arrange all types (View › Arrange) and show them. */
    arrange(){
        this.render({arrange: true, fit: true});
    }
}
