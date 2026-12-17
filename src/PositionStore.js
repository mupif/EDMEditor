/**
 * Positions of entity types remembered between sessions.
 *
 * A schema has no place for the positions of its types on the canvas, so the editor keeps them in the browser
 * (``localStorage``), per source: a file name, or a MuPIF DB server and database. Opening the same source again
 * shows the types where the user left them; types without a remembered position are placed by the layout. Which
 * types are collapsed on the canvas is remembered the same way.
 *
 * The storage is passed in (``localStorage`` in the browser, a ``Map``-like fake in the tests); failures of the
 * storage (full, disabled) are ignored: positions are a convenience.
 */

/** Prefix of the storage keys of the positions. */
export const KEY_PREFIX = 'edm-editor:positions:';

/** Prefix of the storage keys of the collapsed types. */
export const COLLAPSED_PREFIX = 'edm-editor:collapsed:';

/**
 * @param {import('./EdmEditor.js').Source} source
 * @returns {?string} storage key of a source; null for a new, unsaved schema
 */
export function sourceKey(source){
    if(source.kind === 'file') return `${KEY_PREFIX}file:${source.name}`;
    if(source.kind === 'db') return `${KEY_PREFIX}db:${source.server}|${source.name}`;
    return null;
}

export class PositionStore{
    /**
     * @param {{getItem(k: string): ?string, setItem(k: string, v: string): void}} storage
     */
    constructor(storage){
        this.storage = storage;
    }

    /**
     * @param {import('./EdmEditor.js').Source} source
     * @returns {Map<string, {x: number, y: number}>} remembered positions (empty if none)
     */
    load(source){
        const key = sourceKey(source);
        if(key === null) return new Map();
        try{
            const data = JSON.parse(this.storage.getItem(key) ?? '{}');
            return new Map(Object.entries(data).filter(([, p]) => Number.isFinite(p?.x) && Number.isFinite(p?.y)));
        }catch{
            return new Map();
        }
    }

    /**
     * @param {import('./EdmEditor.js').Source} source
     * @param {Map<string, {x: number, y: number}>} positions
     */
    save(source, positions){
        const key = sourceKey(source);
        if(key === null) return;
        try{
            this.storage.setItem(key, JSON.stringify(Object.fromEntries(positions)));
        }catch{
            // storage full or disabled: positions are not essential
        }
    }

    /**
     * @param {import('./EdmEditor.js').Source} source
     * @returns {?Set<string>} the remembered collapsed types; null if nothing is remembered for the source
     */
    loadCollapsed(source){
        const key = sourceKey(source);
        if(key === null) return null;
        try{
            const data = JSON.parse(this.storage.getItem(key.replace(KEY_PREFIX, COLLAPSED_PREFIX)) ?? 'null');
            return Array.isArray(data) ? new Set(data.filter(t => typeof t === 'string')) : null;
        }catch{
            return null;
        }
    }

    /**
     * @param {import('./EdmEditor.js').Source} source
     * @param {Set<string>} collapsed
     */
    saveCollapsed(source, collapsed){
        const key = sourceKey(source);
        if(key === null) return;
        try{
            this.storage.setItem(key.replace(KEY_PREFIX, COLLAPSED_PREFIX), JSON.stringify([...collapsed]));
        }catch{
            // storage full or disabled: not essential
        }
    }
}
