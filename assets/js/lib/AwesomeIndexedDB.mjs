/**
 * @file AwesomeIndexedDB.mjs
 * @description IndexedDB CRUD wrapper with schema-based upgrades and transactional operations.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/subversivo58.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2018 - 2026 Lauro Moraes - [https://github.com/subversivo58]
 * @version 0.3.0 [development stage]
 */
const CRUD_METHODS = new Set(['count', 'like', 'one', 'all', 'getAll', 'keys', 'many', 'index', 'indexCount', 'indexKeys', 'cursor']);
const WRITE_METHODS = new Set(['put', 'add']);
const CRUD_ERROR = 'No database connection is available for this operation.';
const CHANNEL_PROTOCOL = 'AwesomeIndexedDB';
const CHANNEL_PROTOCOL_VERSION = 1;

/**
 * Creates a unique identifier for an IndexedDB wrapper instance.
 * @returns {string} A UUID or timestamp-based fallback identifier.
 */
function createInstanceId() {
    try {
        if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    } catch (_) { /* use fallback */ }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Checks whether an IndexedDB factory is available.
 * @param {IDBFactory|null|undefined} indexedDBFactory - Factory to validate.
 * @return {boolean} True when a factory is provided.
 */
const hasIndexedDB = indexedDBFactory => !!indexedDBFactory;
/**
 * Checks whether a value is a plain object (not null and not an array).
 * @param {*} value
 * @return {boolean}
 */
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
/**
 * Returns the unique values of an array, preserving insertion order.
 * @param {Array} values
 * @return {Array}
 */
const unique = values => [...new Set(values)];

/**
 * Builds an IDBKeyRange from a { lower, upper, lowerOpen, upperOpen } spec.
 * @param {Object} spec
 * @return {IDBKeyRange|undefined} Undefined when no bound is given.
 */
function buildKeyRange(spec) {
    if (!isObject(spec)) return undefined;
    const hasLower = spec.lower !== undefined;
    const hasUpper = spec.upper !== undefined;
    if (hasLower && hasUpper) return IDBKeyRange.bound(spec.lower, spec.upper, !!spec.lowerOpen, !!spec.upperOpen);
    if (hasLower) return IDBKeyRange.lowerBound(spec.lower, !!spec.lowerOpen);
    if (hasUpper) return IDBKeyRange.upperBound(spec.upper, !!spec.upperOpen);
    return undefined;
}

/**
 * Creates an Error object and attaches an optional cause.
 * @param {*} message Message to display.
 * @param {*} cause Original error or cause value.
 * @returns {Error} The created error.
 */
function makeError(message, cause) {
    const error = new Error(message);
    if (cause !== undefined) error.cause = cause;
    return error;
}

/**
 * Converts an IndexedDB request into a promise.
 * @param {IDBRequest} request IndexedDB request.
 * @returns {Promise<*>} Resolves with the request result or rejects with its error.
 */
function requestResult(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
    });
}

/**
 * Converts an IndexedDB transaction lifecycle into a promise.
 * @param {IDBTransaction} transaction IndexedDB transaction.
 * @returns {Promise<boolean>} Resolves when the transaction completes.
 */
function transactionResult(transaction) {
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve(true);
        transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted.'));
        transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed.'));
    });
}

/**
 * Validates and normalizes the object-store schema.
 * @param {*} schema Object-store schema.
 * @returns {Array<Object>} Validated store definitions.
 * @throws {TypeError} If the schema or any store/index definition is invalid.
 */
function normalizeSchema(schema) {
    if (schema === false || schema == null) return [];
    if (!Array.isArray(schema)) throw new TypeError('The schema must be an array of Object Store definitions.');
    return schema.map((item, index) => {
        if (!isObject(item) || typeof item.tbn !== 'string' || !item.tbn.trim()) {
            throw new TypeError(`Invalid schema at index ${index}: each entry requires a non-empty "tbn" string.`);
        }
        if (item.indexes !== undefined) {
            if (!Array.isArray(item.indexes)) throw new TypeError(`Invalid schema at index ${index}: "indexes" must be an array.`);
            item.indexes.forEach((idx, position) => {
                if (!isObject(idx) || typeof idx.name !== 'string' || !idx.name.trim()) {
                    throw new TypeError(`Invalid index at schema ${index}, position ${position}: each index requires a non-empty "name".`);
                }
                if (typeof idx.keyPath !== 'string' && !Array.isArray(idx.keyPath)) {
                    throw new TypeError(`Invalid index "${idx.name}": "keyPath" must be a string or an array.`);
                }
            });
        }
        return item;
    });
}

/**
 * Minimalistic IndexedDB wrapper managing database upgrades, transactions, and BroadcastChannel notifications.
 */
class IDBStorage {
    /**
     * Create a new IDBStorage instance bound to a specific database name and version.
     * @param {string} name - Database name.
     * @param {number} [version=1] - Database version; invalid values fall back to 1.
     * @param {Function|boolean} [logging=false] - Logger function, or false to disable logs.
     * @param {IDBFactory} [indexedDBFactory] - IndexedDB factory for this instance; defaults to the current global factory.
     * @throws {TypeError} If the name is empty.
     * @throws {Error} If IndexedDB is not available.
     * @description Each instance opens its own connection. A BroadcastChannel, when available, only shares state and change notifications between instances of the same database.
     */
    constructor(name, version = 1, logging = false, indexedDBFactory) {
        if (typeof name !== 'string' || !name.trim()) {
            throw new TypeError('[IDBStorage] A non-empty database name is required.');
        }

        this.indexedDB = indexedDBFactory || (typeof globalThis !== 'undefined' ? globalThis.indexedDB : null);
        if (!hasIndexedDB(this.indexedDB) || typeof this.indexedDB.open !== 'function') {
            throw new Error('[IDBStorage] IndexedDB is not available in this environment.');
        }

        this.name = name;
        this.version = Number.isInteger(version) && version > 0 ? version : 1;
        this.log = typeof logging === 'function' ? logging : () => {};
        this.opened = false;
        this.db = null;
        this._opening = null;
        this._disposed = false;
        this._schema = [];
        this._instanceId = createInstanceId();
        this._changeListeners = new Set();
        this._peers = new Map();
        this.broadCaster = null;
        this._visibilityHandler = null;
        this._messageHandler = null;

        // Each page/instance has an independent IndexedDB connection.
        // BroadcastChannel only coordinates state and data-change notifications;
        // it never acts as a lock and never closes another page's connection.
        if (typeof window !== 'undefined' && typeof document !== 'undefined' &&
            typeof globalThis.BroadcastChannel === 'function') {
            try {
                this.broadCaster = new globalThis.BroadcastChannel(this.name);
                this._messageHandler = event => this._handleBroadcastMessage(event.data);
                this.broadCaster.addEventListener('message', this._messageHandler);

                this._visibilityHandler = () => {
                    this._broadcast(document.hidden ? 'page-hidden' : 'page-visible');
                };
                document.addEventListener('visibilitychange', this._visibilityHandler);
                this._broadcast('instance-ready');
            } catch (error) {
                this.broadCaster?.close();
                this.broadCaster = null;
                this._report('BroadcastChannel', error);
            }
        }
    }

    /**
     * Sends a protocol message to other instances of the same database through the BroadcastChannel.
     * @private
     * @param {string} type - Message type (e.g. 'instance-ready', 'db-change').
     * @param {Object} [details={}] - Extra fields merged into the message.
     * @return {void}
     */
    _broadcast(type, details = {}) {
        if (!this.broadCaster || this._disposed) return;
        const message = {
            protocol: CHANNEL_PROTOCOL,
            protocolVersion: CHANNEL_PROTOCOL_VERSION,
            database: this.name,
            version: this.version,
            instanceId: this._instanceId,
            type,
            opened: this.opened,
            visible: typeof document !== 'undefined' ? !document.hidden : true,
            timestamp: Date.now(),
            ...details
        };
        try {
            this.broadCaster.postMessage(message);
        } catch (error) {
            this._report('BroadcastChannel.postMessage', error);
        }
    }

    /**
     * Processes a message received from another instance and updates the peer map.
     * @private
     * @param {Object} message - Message received from the BroadcastChannel.
     * @return {void}
     */
    _handleBroadcastMessage(message) {
        if (!message || typeof message !== 'object' ||
            message.protocol !== CHANNEL_PROTOCOL ||
            message.protocolVersion !== CHANNEL_PROTOCOL_VERSION ||
            message.database !== this.name ||
            message.instanceId === this._instanceId) return;

        const peerId = message.instanceId;
        if (typeof peerId !== 'string' || !peerId) return;

        switch (message.type) {
            case 'instance-ready':
                this._peers.set(peerId, {
                    visible: Boolean(message.visible),
                    opened: Boolean(message.opened),
                    lastSeen: message.timestamp || Date.now()
                });
                // Handshake: tell a newly discovered instance our current state.
                this._broadcast('instance-state');
                break;
            case 'instance-state':
                this._peers.set(peerId, {
                    visible: Boolean(message.visible),
                    opened: Boolean(message.opened),
                    lastSeen: message.timestamp || Date.now()
                });
                break;
            case 'db-open':
            case 'page-visible':
            case 'page-hidden':
                this._peers.set(peerId, {
                    visible: Boolean(message.visible),
                    opened: message.type === 'db-open' || this._peers.get(peerId)?.opened === true,
                    lastSeen: message.timestamp || Date.now()
                });
                break;
            case 'db-close':
            case 'instance-disposed':
                this._peers.delete(peerId);
                break;
            case 'db-versionchange':
                this._peers.set(peerId, {
                    visible: Boolean(message.visible),
                    opened: false,
                    lastSeen: message.timestamp || Date.now()
                });
                break;
            case 'db-change':
                this._emitChange({
                    type: 'change',
                    source: 'remote',
                    database: this.name,
                    operation: message.operation,
                    stores: Array.isArray(message.stores) ? message.stores.slice() : [],
                    instanceId: peerId,
                    timestamp: message.timestamp || Date.now()
                });
                break;
            case 'db-deleted':
                this._emitChange({
                    type: 'deleted',
                    source: 'remote',
                    database: this.name,
                    instanceId: peerId,
                    timestamp: message.timestamp || Date.now()
                });
                break;
            default:
                // Ignore unknown message types for forward compatibility.
                break;
        }
    }

    /**
     * Dispatches a change event to every registered change listener.
     * @private
     * @param {Object} change - Change event object.
     * @return {void}
     */
    _emitChange(change) {
        for (const listener of this._changeListeners) {
            try { listener(change); }
            catch (error) { this._report('onChange', error); }
        }
    }

    /**
     * Notifies local listeners and other instances that stores were changed.
     * @private
     * @param {string} operation - Operation name ('create', 'update' or 'delete').
     * @param {string[]} stores - Names of the stores that were changed.
     * @return {void}
     */
    _announceChange(operation, stores) {
        const event = {
            type: 'change',
            source: 'local',
            database: this.name,
            operation,
            stores: Array.isArray(stores) ? stores.slice() : [],
            instanceId: this._instanceId,
            timestamp: Date.now()
        };
        this._emitChange(event);
        this._broadcast('db-change', { operation, stores: event.stores });
    }

    /**
     * Registers a listener for database changes.
     * @param {Function} callback - Receives an event with type, operation, stores and timestamp.
     * @return {Function} A function that removes the listener.
     * @throws {TypeError} If callback is not a function.
     * @throws {Error} If the instance has been disposed.
     */
    onChange(callback) {
        if (typeof callback !== 'function') throw new TypeError('onChange() expects a callback function.');
        if (this._disposed) throw new Error('This AwesomeIndexedDB instance has been disposed.');
        this._changeListeners.add(callback);
        return () => this._changeListeners.delete(callback);
    }

    /**
     * Reports an error to the logger without throwing.
     * @private
     * @param {string} method - Name of the method where the error happened.
     * @param {Error|string} error - The error or message.
     * @return {void}
     */
    _report(method, error) {
        try { this.log(`[IDBStorage.${method} Error]: ${error?.message || error}`); } catch (_) { /* logging must not break storage */ }
    }

    /**
     * Ensures that the database connection is open.
     * @private
     * @param {string} method - Name of the calling method, used in the error message.
     * @throws {Error} If there is no open connection.
     * @returns {void}
     */
    _assertOpen(method) {
        if (!this.db) throw makeError(`[IDBStorage.${method}]: ${CRUD_ERROR}`);
    }

    /**
     * Ensures that an Object Store exists in the open database.
     * @private
     * @param {string} name - Object Store name.
     * @throws {TypeError} If the name is empty.
     * @throws {Error} If the store does not exist; it must be included in the schema and the version increased.
     * @returns {void}
     */
    _assertStore(name) {
        if (typeof name !== 'string' || !name.trim()) throw new TypeError('A non-empty "tbn" Object Store name is required.');
        if (!this.db.objectStoreNames.contains(name)) {
            throw makeError(`Object Store "${name}" does not exist. Reopen the database with a higher version and include this store in the schema.`);
        }
    }

    /**
     * Opens the database and creates or upgrades its object stores.
     * @param {Array<Object>} [schema=[]] - Store definitions. Each entry requires a "tbn" name and may include "keyPath", "autoIncrement", "indexes" and "tbk"/"tbv" seed data.
     * @return {Promise<Object>} Resolves with the connection handle (create, read, update, delete, modify, hasIndex, deleteRange, close, onChange, objects and opened).
     * @throws {TypeError} If the schema is invalid.
     * @description If the connection is already open, the method only checks the stores in the schema. Entries with "tbk" are used as initial data after the stores are created.
     */
    open(schema = []) {
        if (this._disposed) return Promise.reject(new Error('This AwesomeIndexedDB instance has been disposed.'));
        if (this._opening) return this._opening;

        let definitions;
        try { definitions = normalizeSchema(schema); }
        catch (error) { return Promise.reject(error); }
        this._schema = definitions;

        if (this.db) {
            try {
                for (const item of definitions) this._assertStore(item.tbn);
                return Promise.resolve(this._connection());
            } catch (error) { return Promise.reject(error); }
        }

        this._opening = new Promise((resolve, reject) => {
            let settled = false;
            const request = this.indexedDB.open(this.name, this.version);

            request.onupgradeneeded = event => {
                const db = event.target.result;
                try {
                    for (const item of definitions) {
                        if (!db.objectStoreNames.contains(item.tbn)) {
                            const options = {};
                            if (typeof item.keyPath === 'string' || Array.isArray(item.keyPath)) options.keyPath = item.keyPath;
                            if (typeof item.autoIncrement === 'boolean') options.autoIncrement = item.autoIncrement;
                            const createdStore = db.createObjectStore(item.tbn, options);
                            for (const idx of item.indexes || []) {
                                createdStore.createIndex(idx.name, idx.keyPath, { unique: Boolean(idx.unique), multiEntry: Boolean(idx.multiEntry) });
                            }
                        }
                    }
                } catch (error) {
                    try { event.target.transaction.abort(); } catch (_) { /* transaction may already be inactive */ }
                    if (!settled) { settled = true; reject(error); }
                }
            };

            request.onsuccess = event => {
                const db = event.target.result;
                if (this._disposed) {
                    db.close();
                    if (!settled) { settled = true; reject(new Error('This AwesomeIndexedDB instance has been disposed.')); }
                    return;
                }
                if (settled) {
                    db.close();
                    return;
                }

                this.db = db;
                this.opened = true;
                db.onversionchange = versionEvent => {
                    this._broadcast('db-versionchange', {
                        oldVersion: versionEvent.oldVersion,
                        newVersion: versionEvent.newVersion
                    });
                    this.close('versionchange');
                };
                db.onclose = () => {
                    if (this.db === db) {
                        this.db = null;
                        this.opened = false;
                        this._broadcast('db-close', { reason: 'connection-closed' });
                    }
                };

                try {
                    for (const item of definitions) this._assertStore(item.tbn);
                    // Preserve the original open(schema) behavior: entries that
                    // contain `tbk` also seed records after the stores exist.
                    const seedData = definitions.filter(item => Object.prototype.hasOwnProperty.call(item, 'tbk'));
                    /**
                     * Finish opening the database connection and emit the `db-open` event.
                     * @returns {void}
                     */
                    const finishOpen = () => {
                        if (settled) return;
                        settled = true;
                        this._broadcast('db-open');
                        resolve(this._connection());
                    };

                    if (seedData.length) {
                        this.create(seedData).then(finishOpen).catch(error => {
                            this.close('seed-failed');
                            if (!settled) { settled = true; reject(error); }
                        });
                    } else {
                        finishOpen();
                    }
                } catch (error) {
                    this.close('open-validation-failed');
                    if (!settled) { settled = true; reject(error); }
                }
            };

            request.onerror = () => {
                if (!settled) {
                    settled = true;
                    reject(request.error || makeError(`Could not open database "${this.name}".`));
                }
            };
            request.onblocked = () => {
                const message = `Opening "${this.name}" is blocked by another connection. Close old-version connections in other pages.`;
                this._report('open', message);
                if (!settled) {
                    settled = true;
                    reject(makeError(message));
                }
            };
        }).finally(() => { this._opening = null; });

        return this._opening;
    }

    /**
     * Returns the public connection object used by consumers of this instance.
     * @private
     * @return {Object} Connection handle exposing CRUD, modify, index inspection, range deletion, change notifications and connection state.
     */
    _connection() {
        const handler = this;
        return {
            /**
             * Close the open database connection.
             * @returns {void}
             */
            close() { return handler.close(); },
            /**
             * Create one or more initial records in the database.
             * @param {*} data - Record payload or array of store items.
             * @returns {Promise<*>} Result of the write operation.
             */
            create(data) { return handler.create(data); },
            /**
             * Read records from an object store or index.
             * @param {*} data - Query descriptor.
             * @returns {Promise<*>} Retrieved record(s) or count.
             */
            read(data) { return handler.read(data); },
            /**
             * Insert or replace records in one or more object stores.
             * @param {*} data - Write item or array of items.
             * @param {string} [method] - Update method (`put` or `add`).
             * @returns {Promise<*>} Result of the write transaction.
             */
            update(data, method) { return handler.update(data, method); },
            /**
             * Delete one or more records by key.
             * @param {*} data - Delete descriptor.
             * @returns {Promise<*>} Result of the delete transaction.
             */
            delete(data) { return handler.delete(data); },
            /**
             * Read and update a record atomically inside a read-write transaction.
             * @param {*} data - Query descriptor with store name and key.
             * @param {Function} mutate - Synchronous transformation function.
             * @returns {Promise<*>} Stored record after commit.
             */
            modify(data, mutate) { return handler.modify(data, mutate); },
            /**
             * Check whether an index exists on an object store.
             * @param {string} tbn - Object store name.
             * @param {string} name - Index name.
             * @returns {boolean} True when the index exists; otherwise false.
             * @throws {Error} If the database connection is not open.
             */
            hasIndex(tbn, name) { return handler.hasIndex(tbn, name); },
            /**
             * Delete records matching a primary-key or index-value range.
             * @param {Object} data - Range deletion descriptor containing `tbn` and optional `tbi`, `tbk` or `range`.
             * @returns {Promise<number>} Number of deleted records.
             */
            deleteRange(data) { return handler.deleteRange(data); },
            /**
             * Register a listener for database mutation events.
             * @param {Function} callback - Listener callback.
             * @returns {Function} Unsubscribe function.
             */
            onChange(callback) { return handler.onChange(callback); },
            get objects() { return handler.db ? handler.db.objectStoreNames : []; },
            get opened() { return handler.opened; }
        };
    }

    /**
     * Closes the current database connection.
     * @param {string} [reason='manual'] - Reason sent with the close notification.
     * @return {void}
     */
    close(reason = 'manual') {
        const db = this.db;
        if (!db) return;
        this.db = null;
        this.opened = false;
        try { db.close(); }
        finally { this._broadcast('db-close', { reason }); }
    }

    /**
     * Runs a write transaction over one or more Object Stores.
     * @private
     * @param {Array<Object>} data - Entries with "tbn", "tbk" and "tbv". "tbk" and "tbv" may be arrays for bulk writes.
     * @param {string} operation - 'create', 'update' or 'delete'.
     * @param {string} [method='put'] - IndexedDB method used for updates: 'put' or 'add'.
     * @return {Promise<boolean>} Resolves with true after the transaction commits.
     * @throws {TypeError} If the data is invalid.
     * @description The transaction is aborted if any write fails. Changes are announced only after the commit.
     */
    async _writeBatch(data, operation, method = 'put') {
        this._assertOpen(operation);
        if (!Array.isArray(data) || data.length === 0) throw new TypeError(`"${operation}" expects a non-empty Array.`);
        if (operation === 'update' && !WRITE_METHODS.has(method)) {
            throw new TypeError(`Unsupported update method "${method}". Use "put" or "add".`);
        }

        const stores = unique(data.map(item => item?.tbn).filter(name => typeof name === 'string' && name));
        if (stores.length !== unique(data.map(item => item?.tbn)).length) throw new TypeError('Every entry must contain a valid "tbn" Object Store name.');
        for (const name of stores) this._assertStore(name);

        const transaction = this.db.transaction(stores, 'readwrite');
        const done = transactionResult(transaction);
        try {
            for (const item of data) {
                if (!isObject(item)) throw new TypeError('Each write entry must be an object.');
                if (!('tbk' in item) || item.tbk === undefined) throw new TypeError(`A key "tbk" is required for Object Store "${item.tbn}".`);
                const store = transaction.objectStore(item.tbn);
                const keys = Array.isArray(item.tbk) ? item.tbk : [item.tbk];
                const values = Array.isArray(item.tbv) ? item.tbv : null;
                for (let index = 0; index < keys.length; index++) {
                    const key = keys[index];
                    const value = values ? (index < values.length ? values[index] : {}) : item.tbv;
                    if (operation === 'delete') store.delete(key);
                    else if (store.keyPath !== null && store.keyPath !== undefined) store[method](value);
                    else store[method](value, key);
                }
            }
            await done;
            this._announceChange(operation, stores);
            return true;
        } catch (error) {
            try { transaction.abort(); } catch (_) { /* transaction may already be inactive */ }
            await done.catch(() => {});
            throw error;
        }
    }

    /**
     * Adds one or more records to the configured object stores.
     * @param {Array<Object>} data - Entries with "tbn", "tbk" and "tbv".
     * @return {Promise<boolean>}
     */
    create(data) {
        return this._writeBatch(data, 'create', 'put').catch(error => { this._report('create', error); throw error; });
    }

    /**
     * Updates or inserts records in the configured object stores.
     * @param {Array<Object>} data - Entries with "tbn", "tbk" and "tbv".
     * @param {string} [method='put'] - 'put' replaces or inserts; 'add' only inserts.
     * @return {Promise<boolean>}
     */
    update(data, method = 'put') {
        return this._writeBatch(data, 'update', method).catch(error => { this._report('update', error); throw error; });
    }

    /**
     * Reads records from an object store or index using the requested lookup method.
     * @param {Object} data - Query descriptor. `tbn` is required; `tbk`, `tbi`, `range`, `direction`, `skip`, `visit` and `write` depend on the selected method.
     * @param {string} [data.method='one'] - Supported methods: `one`, `all`, `getAll`, `count`, `like`, `keys`, `many`, `index`, `indexCount`, `indexKeys` and `cursor`.
     * @returns {Promise<*>} The method result: a record, array, count, key list, cursor visit count, or `false` when `one` finds no record.
     * @description `many` accepts an array of keys in `tbk`; index methods require `tbi`; `cursor` requires a synchronous `visit(value, cursor)` callback and can update records only with `write: true`.
     * @throws {TypeError} If the query is invalid.
     */
    async read(data) {
        try {
            this._assertOpen('read');
            if (!isObject(data)) throw new TypeError('"read" expects an object.');
            this._assertStore(data.tbn);
            const method = typeof data.method === 'string' && CRUD_METHODS.has(data.method) ? data.method : 'one';
            const writeMode = method === 'cursor' && data.write === true;
            const transaction = this.db.transaction([data.tbn], writeMode ? 'readwrite' : 'readonly');
            const store = transaction.objectStore(data.tbn);
            const writeDone = writeMode ? transactionResult(transaction) : null;
            if (writeDone) writeDone.catch(() => {}); // errors surface through the awaited cursor flow
            let result;

            switch (method) {
                case 'count': result = await requestResult(store.count()); break;
                case 'one': result = await requestResult(store.get(data.tbk)); break;
                case 'getAll': result = await requestResult(store.getAll()); break;
                case 'all': {
                    result = [];
                    await new Promise((resolve, reject) => {
                        const request = store.openCursor();
                        request.onerror = () => reject(request.error || new Error('Cursor request failed.'));
                        request.onsuccess = event => {
                            const cursor = event.target.result;
                            if (cursor) { result.push(cursor.value); cursor.continue(); }
                            else resolve();
                        };
                    });
                    break;
                }
                case 'keys': {
                    // Reads only the keys, so large values (such as audio) are never loaded into memory.
                    if (data.tbk !== undefined && typeof data.tbk !== 'string') throw new TypeError('The "keys" method accepts only a string key prefix.');
                    const range = typeof data.tbk === 'string' && data.tbk !== ''
                        ? IDBKeyRange.bound(data.tbk, `${data.tbk}\uffff`)
                        : undefined;
                    result = await requestResult(store.getAllKeys(range));
                    break;
                }
                case 'many': {
                    if (!Array.isArray(data.tbk)) throw new TypeError('The "many" method requires an array of keys in "tbk".');
                    // Requests are issued synchronously in one transaction. Missing keys yield undefined.
                    result = await Promise.all(data.tbk.map(key => requestResult(store.get(key))));
                    break;
                }
                case 'index':
                case 'indexCount':
                case 'indexKeys': {
                    const index = this._resolveIndex(store, data.tbi);
                    const range = buildKeyRange(data.range) ?? data.tbk;
                    if (method === 'indexCount') { result = await requestResult(index.count(range)); break; }
                    if (method === 'indexKeys') { result = await requestResult(index.getAllKeys(range)); break; }
                    if (data.direction === 'prev') {
                        result = [];
                        await new Promise((resolve, reject) => {
                            const request = index.openCursor(range, 'prev');
                            request.onerror = () => reject(request.error || new Error('Cursor request failed.'));
                            request.onsuccess = event => {
                                const cursor = event.target.result;
                                if (cursor) { result.push(cursor.value); cursor.continue(); }
                                else resolve();
                            };
                        });
                    } else {
                        result = await requestResult(index.getAll(range));
                    }
                    break;
                }
                case 'cursor': {
                    // Iterates an Object Store or index in order, calling data.visit(value, cursor) for each record.
                    // visit returns false to stop; returning { update: value } rewrites the record (requires write: true).
                    // data.skip: primary keys to ignore. data.range or data.tbk limit the iteration.
                    if (typeof data.visit !== 'function') throw new TypeError('The "cursor" method requires a "visit" function.');
                    const source = data.tbi !== undefined ? this._resolveIndex(store, data.tbi) : store;
                    const range = buildKeyRange(data.range) ?? data.tbk;
                    const direction = data.direction === 'prev' ? 'prev' : 'next';
                    const skip = data.skip instanceof Set ? data.skip : (Array.isArray(data.skip) ? new Set(data.skip) : null);
                    let visited = 0;
                    await new Promise((resolve, reject) => {
                        const request = source.openCursor(range, direction);
                        request.onerror = () => reject(request.error || new Error('Cursor request failed.'));
                        request.onsuccess = event => {
                            const cursor = event.target.result;
                            if (!cursor) { resolve(); return; }
                            if (skip && skip.has(cursor.primaryKey)) { cursor.continue(); return; }
                            visited++;
                            const outcome = data.visit(cursor.value, cursor);
                            if (outcome === false) { resolve(); return; }
                            if (outcome && typeof outcome === 'object' && 'update' in outcome) {
                                if (!data.write) { reject(new TypeError('Cursor updates require write: true.')); return; }
                                cursor.update(outcome.update);
                            }
                            cursor.continue();
                        };
                    });
                    if (writeDone) {
                        await writeDone;
                        this._announceChange('update', [data.tbn]);
                    }
                    result = visited;
                    break;
                }
                case 'like': {
                    if (typeof data.tbk !== 'string') throw new TypeError('The "like" method requires a string key prefix.');
                    result = [];
                    const range = IDBKeyRange.bound(data.tbk, `${data.tbk}\uffff`);
                    await new Promise((resolve, reject) => {
                        const request = store.openCursor(range, 'next');
                        request.onerror = () => reject(request.error || new Error('Cursor request failed.'));
                        request.onsuccess = event => {
                            const cursor = event.target.result;
                            if (cursor) { result.push({ key: cursor.key, value: cursor.value }); cursor.continue(); }
                            else resolve();
                        };
                    });
                    break;
                }
            }
            if (method === 'one' && result === undefined) return false;
            return result;
        } catch (error) { this._report('read', error); throw error; }
    }

    /**
     * Reads and modifies records within a transaction.
     * @param {Object} data - Query with "tbn" (store name) and "tbk" (key).
     * @param {Function} mutate - Receives the current value (undefined when absent) and returns the new value. Must be synchronous.
     * @return {Promise<*>} Resolves with the stored value after the transaction commits.
     * @throws {TypeError} If the query or mutate function is invalid.
     * @description The transaction aborts if mutate throws or any write fails. The change is announced only after the commit.
     */
    async modify(data, mutate) {
        this._assertOpen('modify');
        if (!isObject(data)) throw new TypeError('"modify" expects an object with "tbn" and "tbk".');
        if (typeof mutate !== 'function') throw new TypeError('"modify" expects a mutate function.');
        this._assertStore(data.tbn);

        const transaction = this.db.transaction([data.tbn], 'readwrite');
        const store = transaction.objectStore(data.tbn);
        const done = transactionResult(transaction);
        try {
            const previous = await requestResult(store.get(data.tbk));
            const next = mutate(previous);
            if (next === undefined) throw new TypeError('"mutate" must return the new value.');
            if (store.keyPath !== null && store.keyPath !== undefined) store.put(next);
            else store.put(next, data.tbk);
            await done;
            this._announceChange('update', [data.tbn]);
            return next;
        } catch (error) {
            try { transaction.abort(); } catch (_) { /* transaction may already be inactive */ }
            await done.catch(() => {});
            this._report('modify', error);
            throw error;
        }
    }

    /**
     * Deletes records identified by their store and key.
     * @param {Object|Object[]} data - An entry or array of entries with "tbn" and "tbk".
     * @return {Promise<Array|boolean>} Array of deleted keys when an array was passed, otherwise true.
     * @throws {TypeError} If an entry lacks "tbn" or "tbk".
     */
    delete(data) {
        const entries = Array.isArray(data) ? data : [data];
        if (!entries.length) return Promise.resolve([]);
        let normalized;
        try {
            normalized = entries.map(item => {
                if (!isObject(item) || !('tbk' in item)) throw new TypeError('Each delete entry requires "tbn" and "tbk".');
                return { tbn: item.tbn, tbk: item.tbk, tbv: undefined };
            });
        } catch (error) {
            this._report('delete', error);
            return Promise.reject(error);
        }
        return this._writeBatch(normalized, 'delete').then(() => Array.isArray(data) ? normalized.map(item => item.tbk) : true)
            .catch(error => { this._report('delete', error); throw error; });
    }

    /**
     * Resolves an index of an Object Store, failing with a clear message if it does not exist.
     * @private
     * @param {IDBObjectStore} store
     * @param {string} name - Index name ("tbi").
     * @return {IDBIndex}
     */
    _resolveIndex(store, name) {
        if (typeof name !== 'string' || !name.trim()) throw new TypeError('A non-empty "tbi" index name is required.');
        if (!store.indexNames.contains(name)) throw makeError(`Index "${name}" does not exist on Object Store "${store.name}".`);
        return store.index(name);
    }

    /**
     * Checks whether an Object Store has an index with the given name.
     * @param {string} tbn - Object Store name.
     * @param {string} name - Index name.
     * @return {boolean} True when the index exists; false when the store or index does not exist.
     * @throws {Error} If this instance has no open database connection.
     */
    hasIndex(tbn, name) {
        this._assertOpen('hasIndex');
        if (typeof tbn !== 'string' || !this.db.objectStoreNames.contains(tbn)) return false;
        if (typeof name !== 'string' || !name.trim()) return false;
        return this.db.transaction([tbn], 'readonly').objectStore(tbn).indexNames.contains(name);
    }

    /**
     * Deletes every record whose key (or index value) falls in a range, in one transaction.
     * @param {Object} data
     * @param {string} data.tbn - Object Store name.
     * @param {string} [data.tbi] - Optional index name; the range then applies to the index values.
     * @param {*} [data.tbk] - A string prefix for primary keys when no index is selected; with `tbi`, an exact index key or an IndexedDB key range.
     * @param {Object} [data.range] - Explicit bounds: `{ lower, upper, lowerOpen, upperOpen }`. Takes precedence over `tbk`.
     * @return {Promise<number>} Number of deleted records.
     * @throws {TypeError} If the descriptor is invalid.
     * @throws {Error} If the database is not open or the requested index does not exist.
     * @description Without `tbk` or `range`, every record in the store is deleted. When `tbi` is supplied, matching index entries are deleted by their primary keys.
     */
    async deleteRange(data) {
        this._assertOpen('deleteRange');
        if (!isObject(data)) throw new TypeError('"deleteRange" expects an object with "tbn".');
        this._assertStore(data.tbn);
        const useIndex = data.tbi !== undefined;
        let range;
        if (isObject(data.range)) range = buildKeyRange(data.range);
        else if (typeof data.tbk === 'string' && !useIndex) range = IDBKeyRange.bound(data.tbk, `${data.tbk}\uffff`);
        else if (data.tbk !== undefined) range = data.tbk;

        const transaction = this.db.transaction([data.tbn], 'readwrite');
        const store = transaction.objectStore(data.tbn);
        const done = transactionResult(transaction);
        let deleted = 0;
        try {
            const source = useIndex ? this._resolveIndex(store, data.tbi) : store;
            await new Promise((resolve, reject) => {
                const request = source.openCursor(range);
                request.onerror = () => reject(request.error || new Error('Cursor request failed.'));
                request.onsuccess = event => {
                    const cursor = event.target.result;
                    if (cursor) { store.delete(cursor.primaryKey); deleted++; cursor.continue(); }
                    else resolve();
                };
            });
            await done;
            if (deleted) this._announceChange('delete', [data.tbn]);
            return deleted;
        } catch (error) {
            try { transaction.abort(); } catch (_) { /* transaction may already be inactive */ }
            await done.catch(() => {});
            this._report('deleteRange', error);
            throw error;
        }
    }

    /**
     * Checks whether a database with the supplied name exists.
     * @param {string} [dbname=this.name] - Database name.
     * @return {Promise<boolean>}
     * @description Uses indexedDB.databases() when available. Otherwise it opens the database and aborts the upgrade to detect whether it was created.
     */
    async exists(dbname = this.name) {
        if (typeof dbname !== 'string' || !dbname.trim()) dbname = this.name;
        const idb = this.indexedDB;
        if (typeof idb.databases === 'function') {
            const databases = await idb.databases();
            return databases.some(database => database.name === dbname);
        }
        return new Promise((resolve, reject) => {
            let wasCreated = false;
            const request = idb.open(dbname);
            request.onupgradeneeded = event => {
                wasCreated = true;
                try { event.target.transaction.abort(); } catch (_) { /* expected for a new database */ }
            };
            request.onsuccess = event => {
                event.target.result.close();
                resolve(!wasCreated);
            };
            request.onerror = () => {
                if (wasCreated && request.error?.name === 'AbortError') resolve(false);
                else reject(request.error || new Error(`Could not check database "${dbname}".`));
            };
            request.onblocked = () => this._report('exists', `Checking "${dbname}" is blocked by another connection.`);
        });
    }

    /**
     * Deletes a database by name, closing this instance's connection first when it is the same database.
     * @private
     * @param {string} dbname - Database name.
     * @return {Promise<boolean>} Resolves with true after the deletion succeeds.
     */
    async _deleteDatabase(dbname) {
        if (dbname === this.name) this.close('database-delete-requested');
        return new Promise((resolve, reject) => {
            const request = this.indexedDB.deleteDatabase(dbname);
            request.onsuccess = () => {
                if (dbname === this.name) this._broadcast('db-deleted');
                resolve(true);
            };
            request.onerror = () => reject(request.error || new Error(`Could not delete database "${dbname}".`));
            request.onblocked = () => this._report('deleteDatabase', `Deletion of "${dbname}" is waiting for connections in other pages to close.`);
        });
    }

    /**
     * Deletes the requested database or databases.
     * @param {string|string[]|false} [list=false] - Database name, list of names, or false to delete the current database.
     * @return {Promise<boolean|string[]>} True when a single database is deleted; false when it does not exist; or the names deleted when an array is supplied.
     */
    async erase(list = false) {
        const names = Array.isArray(list) ? unique(list.filter(name => typeof name === 'string' && name.trim()))
            : [typeof list === 'string' && list.trim() ? list : this.name];
        const deleted = [];
        for (const name of names) {
            if (await this.exists(name)) {
                await this._deleteDatabase(name);
                deleted.push(name);
            }
        }
        if (deleted.length) this.log(`[IDBStorage.erase]: deleted database(s): "${deleted.join(', ')}"`);
        return Array.isArray(list) ? deleted : (deleted.length > 0);
    }

    /**
     * Deletes every database visible to the current origin.
     * @return {Promise<string[]>} Names of the deleted databases.
     * @throws {Error} If indexedDB.databases() is not supported by the browser.
     */
    async eraseAll() {
        if (typeof this.indexedDB.databases !== 'function') {
            throw new Error('eraseAll() is not supported by this browser because indexedDB.databases() is unavailable.');
        }
        const databases = await this.indexedDB.databases();
        const deleted = [];
        for (const database of databases) {
            if (database.name) {
                await this._deleteDatabase(database.name);
                deleted.push(database.name);
            }
        }
        if (deleted.length) this.log(`[IDBStorage.eraseAll]: deleted database(s): "${deleted.join(', ')}"`);
        return deleted;
    }

    /**
     * Closes the connection and releases listeners and BroadcastChannel resources.
     * @return {void}
     * @description After dispose(), the instance cannot be used again.
     */
    dispose() {
        if (this._disposed) return;
        this.close('dispose');
        this._broadcast('instance-disposed');
        this._disposed = true;
        if (this._visibilityHandler && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this._visibilityHandler);
        }
        if (this.broadCaster && this._messageHandler) {
            this.broadCaster.removeEventListener('message', this._messageHandler);
        }
        this.broadCaster?.close();
        this.broadCaster = null;
        this._visibilityHandler = null;
        this._messageHandler = null;
        this._changeListeners.clear();
        this._peers.clear();
    }

}

/**
 * Minimalistic IndexedDB Storage Handler (MISH).
 * @param {string} one Database name.
 * @param {number} [two=1] Database version (positive integer).
 * @param {Function|boolean} [tree=false] Optional logging callback, or false to disable logs.
 * @param {IDBFactory} [indexedDBFactory] Optional IndexedDB factory for this instance.
 * @returns {object} Public API for opening, inspecting and deleting databases, subscribing to changes and disposing the instance.
 * @description `open()` resolves to a connection handle that exposes `create`, `read`, `update`, `delete`, `modify`, `hasIndex`, `deleteRange`, `close`, `onChange`, `objects` and `opened`.
 */
export default function MISH(one, two, tree, indexedDBFactory) {
    if (!(this instanceof MISH)) return new MISH(one, two, tree, indexedDBFactory);
    const handler = new IDBStorage(one, two, tree, indexedDBFactory);
    return {
        /**
         * Open the database using the provided schema definitions.
         * @param {Array<object>} schema - Store and index definitions.
         * @returns {Promise<object>} Active database connection handle.
         */
        open(schema) { return handler.open(schema); },
        /**
         * Close the open database connection.
         * @returns {void}
         */
        close() { return handler.close(); },
        /**
         * Delete one database or a list of databases.
         * @param {string|string[]|false} [list=false] - Database name, names, or false for this instance's database.
         * @returns {Promise<boolean|string[]>} True/false for one database, or the names successfully deleted for an array.
         */
        erase(list) { return handler.erase(list); },
        /**
         * Delete every database visible to this origin.
         * @returns {Promise<string[]>} Names of the databases deleted.
         * @throws {Error} If the browser does not support `IDBFactory.databases()`.
         */
        eraseAll() { return handler.eraseAll(); },
        /**
         * Check whether a database exists.
         * @param {string} [name] - Database name; defaults to this instance's database.
         * @returns {Promise<boolean>} True when the database exists.
         */
        exists(name) { return handler.exists(name); },
        /**
         * Check whether an index exists on an object store.
         * @param {string} tbn - Object store name.
         * @param {string} name - Index name.
         * @returns {boolean} True when the index exists; otherwise false.
         * @throws {Error} If the database connection is not open.
         */
        hasIndex(tbn, name) { return handler.hasIndex(tbn, name); },
        /**
         * Delete records matching a primary-key or index-value range.
         * @param {Object} data - Range deletion descriptor containing `tbn` and optional `tbi`, `tbk` or `range`.
         * @returns {Promise<number>} Number of deleted records.
         */
        deleteRange(data) { return handler.deleteRange(data); },
        /**
         * Register a listener for database mutation events.
         * @param {Function} callback - Listener callback.
         * @returns {Function} Unsubscribe function.
         */
        onChange(callback) { return handler.onChange(callback); },
        /**
         * Read and update a record atomically inside a transaction.
         * @param {object} data - Target store and key descriptor.
         * @param {Function} mutate - Synchronous mutation callback.
         * @returns {Promise<*>} Updated record value.
         */
        modify(data, mutate) { return handler.modify(data, mutate); },
        // Explicit cleanup for listeners and BroadcastChannel resources.
        /**
         * Release listeners, BroadcastChannel handles, and close the connection.
         * @returns {void}
         */
        dispose() { return handler.dispose(); }
    };
}
