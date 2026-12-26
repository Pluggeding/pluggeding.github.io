/**
 * @file AwesomeIndexedDB.mjs
 * @description IndexedDB CRUD wrapper with schema-based upgrades and transactional operations.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/subversivo58.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2018 - 2026 Lauro Moraes - [https://github.com/subversivo58]
 * @version 0.1.0 [development stage]
 */
const CRUD_METHODS = new Set(['count', 'like', 'one', 'all', 'getAll', 'keys']);
const WRITE_METHODS = new Set(['put', 'add']);
const CRUD_ERROR = 'No database connection is available for this operation.';
const CHANNEL_PROTOCOL = 'AwesomeIndexedDB';
const CHANNEL_PROTOCOL_VERSION = 1;

/**
 * Creates a unique identifier for an IndexedDB wrapper instance.
 * @returns {void} No value is returned.
 */
function createInstanceId() {
    try {
        if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    } catch (_) { /* use fallback */ }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Checks whether IndexedDB is available in the current global scope.
 * @return {boolean}
 */
const hasIndexedDB = () => typeof globalThis !== 'undefined' && !!globalThis.indexedDB;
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
 * Creates an Error object and attaches an optional cause.
 * @param {*} message Message to display.
 * @param {*} cause Input value.
 * @returns {void} No value is returned.
 */
function makeError(message, cause) {
    const error = new Error(message);
    if (cause !== undefined) error.cause = cause;
    return error;
}

/**
 * Converts an IndexedDB request into a promise.
 * @param {*} request IndexedDB request.
 * @returns {void} No value is returned.
 */
function requestResult(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
    });
}

/**
 * Converts an IndexedDB transaction lifecycle into a promise.
 * @param {*} transaction IndexedDB transaction.
 * @returns {void} No value is returned.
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
 * @returns {void} No value is returned.
 */
function normalizeSchema(schema) {
    if (schema === false || schema == null) return [];
    if (!Array.isArray(schema)) throw new TypeError('The schema must be an array of Object Store definitions.');
    return schema.map((item, index) => {
        if (!isObject(item) || typeof item.tbn !== 'string' || !item.tbn.trim()) {
            throw new TypeError(`Invalid schema at index ${index}: each entry requires a non-empty "tbn" string.`);
        }
        return item;
    });
}

class IDBStorage {
    /**
     * function Object() { [native code] }
     * @param {string} name - Database name.
     * @param {number} [version=1] - Database version; invalid values fall back to 1.
     * @param {Function|boolean} [logging=false] - Logger function, or false to disable logs.
     * @throws {TypeError} If the name is empty.
     * @throws {Error} If IndexedDB is not available.
     * @description Each instance opens its own connection. A BroadcastChannel, when available, only shares state and change notifications between instances of the same database.
     */
    constructor(name, version = 1, logging = false) {
        if (typeof name !== 'string' || !name.trim()) {
            throw new TypeError('[IDBStorage] A non-empty database name is required.');
        }
        if (!hasIndexedDB()) throw new Error('[IDBStorage] IndexedDB is not available in this environment.');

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
 * @returns {*} Return value.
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
 * @returns {*} Return value.
     */
    _assertStore(name) {
        if (typeof name !== 'string' || !name.trim()) throw new TypeError('A non-empty "tbn" Object Store name is required.');
        if (!this.db.objectStoreNames.contains(name)) {
            throw makeError(`Object Store "${name}" does not exist. Reopen the database with a higher version and include this store in the schema.`);
        }
    }

    /**
     * Opens the database and creates or upgrades its object stores.
     * @param {Array<Object>} [schema=[]] - Store definitions. Each entry requires a "tbn" name and may include "keyPath", "autoIncrement" and "tbk"/"tbv" seed data.
     * @return {Promise<Object>} Resolves with the connection object (read, create, update, delete, close, onChange).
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
            const request = globalThis.indexedDB.open(this.name, this.version);

            request.onupgradeneeded = event => {
                const db = event.target.result;
                try {
                    for (const item of definitions) {
                        if (!db.objectStoreNames.contains(item.tbn)) {
                            const options = {};
                            if (typeof item.keyPath === 'string' || Array.isArray(item.keyPath)) options.keyPath = item.keyPath;
                            if (typeof item.autoIncrement === 'boolean') options.autoIncrement = item.autoIncrement;
                            db.createObjectStore(item.tbn, options);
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
 * Finish open.
 * @returns {*} Return value.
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
     * @return {Object} Object with close, create, read, update, delete, onChange and a read-only objects getter.
     */
    _connection() {
        const handler = this;
        return {
/**
 * Close.
 * @returns {*} Return value.
 */
            close() { return handler.close(); },
/**
 * Create.
 * @param {*} data - Parameter value.
 * @returns {*} Return value.
 */
            create(data) { return handler.create(data); },
/**
 * Read.
 * @param {*} data - Parameter value.
 * @returns {*} Return value.
 */
            read(data) { return handler.read(data); },
/**
 * Update.
 * @param {*} data - Parameter value.
 * @param {*} method - Parameter value.
 * @returns {*} Return value.
 */
            update(data, method) { return handler.update(data, method); },
/**
 * Delete.
 * @param {*} data - Parameter value.
 * @returns {*} Return value.
 */
            delete(data) { return handler.delete(data); },
/**
 * Modify.
 * @param {*} data - Parameter value.
 * @param {*} mutate - Parameter value.
 * @returns {*} Return value.
 */
            modify(data, mutate) { return handler.modify(data, mutate); },
/**
 * On change.
 * @param {*} callback - Parameter value.
 * @returns {*} Return value.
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
     * Reads records from an object store using the requested lookup method.
     * @param {Object} data - Query object with "tbn" (store name), "tbk" (key) and optional "method".
     * @param {string} [data.method='one'] - 'one' returns one value, 'all' or 'getAll' return every value, 'count' returns the number of records, and 'like' returns {key, value} for keys that start with "tbk", and 'keys' returns only the keys (optionally those that start with "tbk") without loading the values.
     * @return {Promise<*>} The result, depending on the method. Returns false when 'one' finds nothing.
     * @throws {TypeError} If the query is invalid.
     */
    async read(data) {
        try {
            this._assertOpen('read');
            if (!isObject(data)) throw new TypeError('"read" expects an object.');
            this._assertStore(data.tbn);
            const method = typeof data.method === 'string' && CRUD_METHODS.has(data.method) ? data.method : 'one';
            const transaction = this.db.transaction([data.tbn], 'readonly');
            const store = transaction.objectStore(data.tbn);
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
     * Checks whether a database with the supplied name exists.
     * @param {string} [dbname=this.name] - Database name.
     * @return {Promise<boolean>}
     * @description Uses indexedDB.databases() when available. Otherwise it opens the database and aborts the upgrade to detect whether it was created.
     */
    async exists(dbname = this.name) {
        if (typeof dbname !== 'string' || !dbname.trim()) dbname = this.name;
        const idb = globalThis.indexedDB;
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
            const request = globalThis.indexedDB.deleteDatabase(dbname);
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
     * @return {Promise<boolean|string[]>} A boolean when a single name is given, otherwise the array of deleted names.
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
        if (typeof globalThis.indexedDB.databases !== 'function') {
            throw new Error('eraseAll() is not supported by this browser because indexedDB.databases() is unavailable.');
        }
        const databases = await globalThis.indexedDB.databases();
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
 * @param {number} two Database version (positive integer).
 * @param {Function} tree Optional logging callback.
 * @returns {object} Public database storage API.
 */
export default function MISH(one, two, tree) {
    if (!(this instanceof MISH)) return new MISH(one, two, tree);
    const handler = new IDBStorage(one, two, tree);
    return {
/**
 * Open.
 * @param {*} schema - Parameter value.
 * @returns {*} Return value.
 */
        open(schema) { return handler.open(schema); },
/**
 * Close.
 * @returns {*} Return value.
 */
        close() { return handler.close(); },
/**
 * Erase.
 * @param {*} list - Parameter value.
 * @returns {*} Return value.
 */
        erase(list) { return handler.erase(list); },
/**
 * Erase all.
 * @returns {*} Return value.
 */
        eraseAll() { return handler.eraseAll(); },
/**
 * Exists.
 * @param {*} name - Parameter value.
 * @returns {*} Return value.
 */
        exists(name) { return handler.exists(name); },
/**
 * On change.
 * @param {*} callback - Parameter value.
 * @returns {*} Return value.
 */
        onChange(callback) { return handler.onChange(callback); },
/**
 * Modify.
 * @param {*} data - Parameter value.
 * @param {*} mutate - Parameter value.
 * @returns {*} Return value.
 */
        modify(data, mutate) { return handler.modify(data, mutate); },
        // Explicit cleanup for listeners and BroadcastChannel resources.
/**
 * Dispose.
 * @returns {*} Return value.
 */
        dispose() { return handler.dispose(); }
    };
}
