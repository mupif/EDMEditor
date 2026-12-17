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
 *   edge selects its link attribute, clicking the blank canvas clears the selection;
 * - dropping a dragged box stores its position (``EdmEditor.setPosition``, an undo step);
 * - the zoom, pan and fit are in ``ZoomPan.js``.
 *
 * Other interactions (creating links by dragging, context menus) are added by the editing layer through the
 * ``paper`` and the hooks of this class.
 */
import {describeType, measureType} from './describe.js';
import {defineShapes, createTypeCell, createLinkCell, measureText, COLORS} from './Shapes.js';
import {CanvasZoomPan} from './ZoomPan.js';
import {validateSchema} from '../model/validate.js';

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
            interactive: {elementMove: true, linkMove: false, labelMove: false, addLinkFromMagnet: false},
            defaultConnectionPoint: {name: 'boundary', args: {offset: 1}},
            linkPinning: false,
        });
        this.zoom = new CanvasZoomPan(this.paper);
        /** Hook: called with (type, row index or null, event) on a right click of a box; null type for the blank canvas. */
        this.onContextMenu = null;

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
        this.paper.on('blank:contextmenu', evt => {
            evt.preventDefault();
            this.onContextMenu?.(null, null, evt);
        });

        editor.on('change', opts => this.render({fit: !!opts?.fit}));
        editor.on('selection', () => this.render());
    }

    /**
     * Sizes of the boxes of all types (browser text metrics).
     *
     * @returns {{rows: Map<string, import('./describe.js').Row[]>, sizes: Map<string, {w: number, h: number}>}}
     */
    measure(){
        const rows = new Map(), sizes = new Map();
        for(const type of this.editor.schema.typeNames()){
            const r = describeType(this.editor.schema, type);
            rows.set(type, r);
            sizes.set(type, measureType(type, r, measureText));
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
        const selector = evt.target?.getAttribute?.('joint-selector') ?? '';
        const m = /^row(?:Bg|Text)(\d+)$/.exec(selector);
        return m ? view.model.get('edmRows')[Number(m[1])] ?? null : null;
    }

    /**
     * @param {joint.dia.ElementView} view - clicked box
     * @param {Event} evt
     */
    onElementClick(view, evt){
        this.editor.select({type: view.model.get('edmType'), attribute: this.rowOfEvent(view, evt)});
    }

    /** @param {joint.dia.ElementView} view - box dropped after a drag (or clicked) */
    onElementDrop(view){
        const p = view.model.position();
        this.editor.setPosition(view.model.get('edmType'), {x: p.x, y: p.y});
    }

    /** Re-arrange all types (View › Arrange) and show them. */
    arrange(){
        this.render({arrange: true, fit: true});
    }
}
