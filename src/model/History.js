/**
 * Undo / redo by snapshots of the edited document (after ``EditHistory`` of the MuPIF workflow editor, webWE).
 *
 * The history stores snapshots of the whole document as strings, obtained from ``capture()``; undo and redo give
 * them back to ``restore()``. ``record()`` is called after every edit: it stores a snapshot only when the
 * document differs from the current one, so edit actions need no knowledge of the history and re-renders without
 * a change create no step. The editor captures the schema and the positions of the types, so moving a type is a
 * step too; view state (zoom, selection) is not part of it.
 *
 * The module has no DOM dependency.
 */
export class History{
    /**
     * @param {Object} options
     * @param {function(): string} options.capture - snapshot of the current document
     * @param {function(string): void} options.restore - make a snapshot the current document
     * @param {number} [options.limit=100] - maximal number of stored snapshots (the oldest are dropped)
     */
    constructor({capture, restore, limit = 100}){
        this.capture = capture;
        this.restore = restore;
        this.limit = limit;
        /** Snapshots, oldest first. @type {string[]} */
        this.states = [];
        /** Index of the snapshot equal to the current document; -1 before the first record. @type {number} */
        this.index = -1;
        /** Called after every change of the history (record, undo, redo, reset). @type {?function(): void} */
        this.onChange = null;
    }

    /** Start a new history with the current document (e.g. after opening another schema). */
    reset(){
        this.states = [this.capture()];
        this.index = 0;
        this.onChange?.();
    }

    /**
     * Store the current document as a new step, if it differs from the current snapshot; the steps which were
     * undone are dropped.
     *
     * @returns {boolean} whether a step was stored
     */
    record(){
        const state = this.capture();
        if(this.index >= 0 && this.states[this.index] === state) return false;
        this.states = this.states.slice(0, this.index + 1);
        this.states.push(state);
        if(this.states.length > this.limit) this.states.splice(0, this.states.length - this.limit);
        this.index = this.states.length - 1;
        this.onChange?.();
        return true;
    }

    /**
     * Update the current step to the current document without adding a step: for changes which complete the
     * last edit rather than being edits of their own (e.g. the automatic placement of a type added by it).
     */
    amend(){
        if(this.index < 0) return this.reset();
        this.states[this.index] = this.capture();
    }

    /** @returns {boolean} whether there is a step to undo */
    canUndo(){
        return this.index > 0;
    }

    /** @returns {boolean} whether there is a step to redo */
    canRedo(){
        return this.index >= 0 && this.index < this.states.length - 1;
    }

    /** Go back one step (nothing if there is none). */
    undo(){
        if(!this.canUndo()) return;
        this.index--;
        this.restore(this.states[this.index]);
        this.onChange?.();
    }

    /** Go forward one step (nothing if there is none). */
    redo(){
        if(!this.canRedo()) return;
        this.index++;
        this.restore(this.states[this.index]);
        this.onChange?.();
    }
}
