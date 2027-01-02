/**
 * @file pluggeding-sdk.mjs
 * @description Host side of the Pluggeding SDK for the portal: mounts a plugin in a sandboxed iframe (srcdoc) inside the slide panel, runs the handshake, enforces granted permissions, and bridges storage/audio/download RPCs.
 * @license The MIT License (MIT) - [https://github.com/Pluggeding/pluggeding.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
import MISH from '../lib/AwesomeIndexedDB.mjs';

/**
 * Time, in milliseconds, the host waits for the plugin's `ready` message before it ends the instance.
 */
const HANDSHAKE_TIMEOUT_MS = 10000;
/** Maximum time allowed for authorization in the portal. */
const AUTH_TIMEOUT_MS = 10 * 60 * 1000;
/** Official Pluggeding portal origin. */
const PORTAL_ORIGIN = 'https://pluggeding.github.io';
/** Authorization page opened by host applications. */
const PORTAL_AUTH_URL = PORTAL_ORIGIN + '/auth.html';
/**
 * Name of the IndexedDB database used by the portal.
 */
const DB_NAME = 'pluggeding';
/** Prefix for host-local plugin removal records. */
const HOST_UNINSTALLED_PREFIX = 'authchain:host-uninstalled:';
/**
 * Object stores created on first open: `plugins` (installed plugins), `preferences` (user settings) and `database` (plugin data, one row per key).
 */
const STORES = [{ tbn: 'plugins' }, { tbn: 'preferences' }, { tbn: 'database' }];
/**
 * Map of running plugin instances, keyed by instance id. Lives only in memory for the current page load.
 */
const instances = new Map();
/**
 * AwesomeIndexedDB instance bound to `DB_NAME` (version 1, fixed).
 */
const storage = MISH(DB_NAME, 1, false);
/**
 * Cached database connection, opened on first use.
 */
let dbConn = null;
/** Current authorization popup session, if one is active. */
let authorizationSession = null;
/** Subscribers notified after the host's installed plugin records change. */
const pluginChangeSubscribers = new Set();

/**
 * Notifies SDK consumers after a plugin installation record has been changed.
 * Subscriber failures do not roll back a completed storage operation.
 * @param {{action: string, keys: string[], plugins?: Array<object>}} detail Change information.
 * @returns {Promise<void>}
 */
async function notifyPluginsChanged(detail) {
    const eventDetail = {
        action: detail.action,
        keys: [...new Set(detail.keys || [])],
        plugins: Array.isArray(detail.plugins) ? detail.plugins : []
    };

    const notifications = [...pluginChangeSubscribers].map(async callback => {
        try {
            await callback(eventDetail);
        } catch (error) {
            console.error('Pluggeding plugin-change subscriber failed:', error);
        }
    });

    await Promise.allSettled(notifications);
    document.dispatchEvent(new CustomEvent('pluggeding:plugins-changed', {
        detail: eventDetail
    }));
}

/**
 * Subscribes to plugin installation, removal and permission changes.
 * The callback receives { action, keys, plugins } after the IndexedDB write completes.
 * @param {(detail: {action: string, keys: string[], plugins: Array<object>}) => void|Promise<void>} callback Change handler.
 * @returns {() => void} Function that removes the subscription.
 */
export function onPluginsChanged(callback) {
    if (typeof callback !== 'function') {
        throw new TypeError('Plugin-change callback must be a function.');
    }

    pluginChangeSubscribers.add(callback);
    return () => pluginChangeSubscribers.delete(callback);
}

/**
 * Returns the shared database connection, opening it on first use.
 * @returns {Promise<object>} Database connection from the storage library.
 */
async function getDb() {
    if (!dbConn) dbConn = await storage.open(STORES);
    return dbConn;
}

/**
 * Returns the plugin installations already stored by this host application.
 * Each record includes the installation key, manifest and granted permissions
 * required by `mountPlugin()`. Reading installations never opens the portal.
 * @returns {Promise<Array<{key: string, manifest: object, granted: string[], installation: object}>>}
 */
export async function getInstalledPlugins() {
    const conn = await getDb();
    const rows = await conn.read({ tbn: 'plugins', method: 'all' });
    return (Array.isArray(rows) ? rows : [])
        .filter(row => row && typeof row.key === 'string' && row.manifest && typeof row.manifest === 'object')
        .map(row => ({
            key: row.key,
            manifest: row.manifest,
            granted: Array.isArray(row.granted) ? [...row.granted] : [],
            installation: { ...row }
        }));
}

/**
 * Removes a plugin from this host and records the local removal independently
 * from the wallet authorization. The plugin can be added again from the host.
 * @param {string} key Plugin key.
 * @returns {Promise<void>}
 */
export async function uninstallPlugin(key) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9._:@/-]{1,160}$/.test(key)) {
        throw new TypeError('Invalid plugin installation key.');
    }

    const conn = await getDb();

    for (const [id, instance] of [...instances]) {
        if (instance.key === key) endInstance(id, null);
    }

    // Reads only the keys of this plugin's data, so stored values are never loaded.
    const dataKeys = await conn.read({ tbn: 'database', tbk: `${key}:`, method: 'keys' });

    await conn.delete([
        { tbn: 'plugins', tbk: key },
        ...(Array.isArray(dataKeys) ? dataKeys : []).map(tbk => ({ tbn: 'database', tbk }))
    ]);

    const removalKey = `${HOST_UNINSTALLED_PREFIX}${key}`;
    await conn.update([{
        tbn: 'preferences',
        tbk: removalKey,
        tbv: { key: removalKey, value: true }
    }]);

    await notifyPluginsChanged({
        action: 'uninstalled',
        keys: [key]
    });
}

/**
 * Returns plugin keys removed locally from this host.
 * @returns {Promise<string[]>} Locally removed plugin keys.
 */
export async function getUninstalledPluginKeys() {
    const conn = await getDb();
    const rows = await conn.read({ tbn: 'preferences', method: 'all' });
    const prefix = HOST_UNINSTALLED_PREFIX;
    return (Array.isArray(rows) ? rows : [])
        .filter(row => row && typeof row.key === 'string' && row.key.startsWith(prefix) && row.value === true)
        .map(row => row.key.slice(prefix.length));
}

/**
 * Restores a plugin previously removed from this host.
 * @param {string} key Plugin key.
 * @returns {Promise<void>}
 */
export async function restorePlugin(key) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9._:@/-]{1,160}$/.test(key)) {
        throw new TypeError('Invalid plugin installation key.');
    }

    const conn = await getDb();
    const removalKey = `${HOST_UNINSTALLED_PREFIX}${key}`;
    await conn.delete([{ tbn: 'preferences', tbk: removalKey }]);
}


/**
 * Opens the permission manager for an installed plugin.
 * Required permissions are always retained; only declared optional permissions can be changed.
 * @param {string} key Installation key returned by getInstalledPlugins().
 * @returns {Promise<string[]|null>} Updated grants, or null when the dialog is cancelled.
 */
export async function editPluginPermissions(key) {
    if (typeof key !== 'string' || !key.trim()) {
        throw new TypeError('Invalid plugin installation key.');
    }

    const conn = await getDb();
    const installation = await conn.read({
        tbn: 'plugins',
        tbk: key,
        method: 'one'
    });

    if (!installation?.manifest || typeof installation.manifest !== 'object') {
        throw new Error('Plugin installation or manifest not found.');
    }

    const manifest = installation.manifest;
    const permissions = manifest.permissions || {};
    const required = [...new Set(Array.isArray(permissions.required) ? permissions.required : [])]
        .filter(code => typeof code === 'string');
    const optional = [...new Set(Array.isArray(permissions.optional) ? permissions.optional : [])]
        .filter(code => typeof code === 'string' && !required.includes(code));
    const currentGranted = new Set(Array.isArray(installation.granted) ? installation.granted : []);
    const name = manifest.name || key;

    const descriptions = {
        'audio:record': ['Audio recording (microphone)', 'Allows microphone audio capture for recording voice notes.'],
        'storage:local': ['Local storage (IndexedDB)', 'Allows this plugin to save, list, and delete its files and data in this browser.'],
        'audio:download': ['Export recordings', 'Allows recorded audio files to be downloaded to the device.'],
        'files:image': ['Select images', 'Allows the user to select an image (PNG, JPEG, or WebP) filtered by the SDK.'],
        'image:download': ['Download images', 'Allows modified images to be exported to the device.'],
        'files:text': ['Select and read text files', 'Allows the user to select TXT, MD, JSON, CSV, XML, HTML, CSS, or JS files from the device.'],
        'files:download': ['Export files', 'Allows the plugin to generate and download text or data files.']
    };

/**
 * Describe.
 * @param {*} code - Parameter value.
 * @returns {*} Return value.
 */
    const describe = code => descriptions[code] || [code, 'Permission declared by the plugin.'];
/**
 * List.
 * @param {*} items - Parameter value.
 * @param {*} isRequired - Parameter value.
 * @returns {*} Return value.
 */
    const list = (items, isRequired) => items.map(code => {
        const [title, description] = describe(code);
        const checked = isRequired || currentGranted.has(code);
        return `
            <label class="permission ${isRequired ? 'required' : ''}">
                <input type="checkbox" data-permission="${escapeHtml(code)}" ${checked ? 'checked' : ''} ${isRequired ? 'disabled' : ''}>
                <span class="copy">
                    <strong>${escapeHtml(title)}</strong>
                    <small>${escapeHtml(description)}</small>
                    <small class="code">${escapeHtml(code)} · ${isRequired ? 'Required' : (checked ? 'Enabled' : 'Disabled')}</small>
                </span>
                ${isRequired ? '<span class="lock" aria-label="Required">Required</span>' : ''}
            </label>`;
    }).join('');

    const host = document.createElement('div');
    host.id = 'pluggeding-permissions-dialog';
    Object.assign(host.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '2147483647'
    });
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
        <style>
            :host { color-scheme: light; font-family: system-ui, sans-serif; }
            * { box-sizing: border-box; }
            .backdrop { position: fixed; inset: 0; display: grid; place-items: center; padding: 16px; background: rgba(12,18,28,.58); }
            .dialog { width: min(540px, 100%); max-height: min(82vh, 760px); display: flex; flex-direction: column; overflow: hidden; border: 1px solid #dfe3e8; border-radius: 16px; background: #fff; color: #202124; box-shadow: 0 18px 60px rgba(0,0,0,.24); }
            header, footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 15px 18px; }
            header { border-bottom: 1px solid #e8eaed; }
            header h2 { margin: 0; font-size: 17px; line-height: 1.35; }
            header p { margin: 4px 0 0; color: #68717d; font-size: 12px; }
            .close { border: 0; background: transparent; color: #5f6368; font-size: 25px; cursor: pointer; }
            main { overflow: auto; padding: 16px 18px; }
            h3 { margin: 0 0 9px; color: #56606c; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; }
            .group + .group { margin-top: 20px; }
            .permission { display: flex; align-items: flex-start; gap: 11px; padding: 12px 10px; border: 1px solid #e8eaed; border-radius: 10px; cursor: pointer; }
            .permission + .permission { margin-top: 8px; }
            .permission input { flex: 0 0 auto; width: 17px; height: 17px; margin: 2px 0 0; accent-color: #315fba; }
            .copy { display: grid; gap: 3px; min-width: 0; flex: 1; }
            .copy strong { font-size: 13px; }
            .copy small { color: #626b76; font-size: 12px; line-height: 1.4; }
            .copy .code { color: #87909a; font-size: 10px; }
            .lock { color: #657080; font-size: 10px; white-space: nowrap; }
            .empty { margin: 0; padding: 13px; border-radius: 9px; background: #f5f7fa; color: #697381; font-size: 13px; }
            footer { justify-content: flex-end; border-top: 1px solid #e8eaed; }
            footer button { min-height: 36px; padding: 7px 13px; border: 1px solid #d5d9df; border-radius: 8px; background: #fff; color: #30343a; font: 600 12px system-ui; cursor: pointer; }
            footer .save { border-color: #315fba; background: #315fba; color: #fff; }
            footer button:disabled { opacity: .55; cursor: wait; }
            @media (prefers-color-scheme: dark) {
                .dialog { border-color: #39414d; background: #202630; color: #edf0f4; }
                header, footer { border-color: #39414d; }
                header p, .copy small { color: #aab3bf; }
                .permission { border-color: #39414d; }
                .empty { background: #2a3441; color: #b7c0cb; }
                footer button { border-color: #4a5564; background: #28313d; color: #edf0f4; }
            }
        </style>
        <div class="backdrop">
            <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="permission-title">
                <header>
                    <div>
                        <h2 id="permission-title">Permissions for ${escapeHtml(name)}</h2>
                        <p>Required permissions cannot be disabled.</p>
                    </div>
                    <button class="close" type="button" aria-label="Close">&times;</button>
                </header>
                <main>
                    <section class="group">
                        <h3>Required permissions</h3>
                        ${required.length ? list(required, true) : '<p class="empty">This plugin does not request any required permissions.</p>'}
                    </section>
                    <section class="group">
                        <h3>Optional permissions</h3>
                        ${optional.length ? list(optional, false) : '<p class="empty">This plugin does not declare any optional permissions.</p>'}
                    </section>
                </main>
                <footer>
                    <button type="button" class="cancel">Cancel</button>
                    <button type="button" class="save">Save changes</button>
                </footer>
            </section>
        </div>`;

    document.body.append(host);

    return new Promise((resolve, reject) => {
        let finished = false;
/**
 * Close.
 * @param {*} value - Parameter value.
 * @returns {*} Return value.
 */
        const close = value => {
            if (finished) return;
            finished = true;
            document.removeEventListener('keydown', onKeydown);
            host.remove();
            resolve(value);
        };
/**
 * On keydown.
 * @param {*} event - Parameter value.
 * @returns {*} Return value.
 */
        const onKeydown = event => {
            if (event.key === 'Escape') close(null);
        };
        const closeButton = root.querySelector('.close');
        const cancelButton = root.querySelector('.cancel');
        const saveButton = root.querySelector('.save');
        const backdrop = root.querySelector('.backdrop');

        closeButton.addEventListener('click', () => close(null));
        cancelButton.addEventListener('click', () => close(null));
        backdrop.addEventListener('click', event => {
            if (event.target === backdrop) close(null);
        });
        document.addEventListener('keydown', onKeydown);

        saveButton.addEventListener('click', async () => {
            saveButton.disabled = true;
            cancelButton.disabled = true;
            closeButton.disabled = true;
            try {
                const selected = [...root.querySelectorAll('input[data-permission]:checked')]
                    .map(input => input.dataset.permission);
                const nextGranted = [...new Set([
                    ...required,
                    ...selected.filter(code => optional.includes(code))
                ])];
                const updated = { ...installation, granted: nextGranted };
                await conn.update([{
                    tbn: 'plugins',
                    tbk: key,
                    tbv: updated
                }]);
                document.dispatchEvent(new CustomEvent('pluggeding:permissions-updated', {
                    detail: { key, granted: nextGranted }
                }));
                await notifyPluginsChanged({
                    action: 'permissions-updated',
                    keys: [key]
                });
                close(nextGranted);
            } catch (error) {
                saveButton.disabled = false;
                cancelButton.disabled = false;
                closeButton.disabled = false;
                const message = root.querySelector('.save-error');
                if (message) message.textContent = error.message || 'Could not save permissions.';
                else {
                    const notice = document.createElement('p');
                    notice.className = 'empty save-error';
                    notice.textContent = error.message || 'Could not save permissions.';
                    root.querySelector('main').prepend(notice);
                }
            }
        });

        closeButton.focus();
    });
}


/**
 * Generates a URL-safe random token from the Web Crypto API.
 * @param {number} bytes Number of random bytes. Default 24.
 * @returns {string} Base64url token.
 */
function randomToken(bytes = 24) {
    const values = new Uint8Array(bytes);
    crypto.getRandomValues(values);
    return btoa(String.fromCharCode(...values)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Escapes text so it can be placed inside HTML attributes or elements.
 * @param {string} text Text to escape.
 * @returns {string} Escaped text.
 */
function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

/**
 * Builds the base URL of a plugin from its manifest `source` (host, protocol and path).
 * @param {object} manifest Plugin manifest.
 * @returns {string} Base URL that ends with `/`.
 */
function baseUrl(manifest) {
    const source = manifest?.source || {};
    if (!source.host || /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(source.host)) {
        const path = String(source.path || '/').replace(/^\/+/, '');
        return new URL(path, window.location.href).href;
    }
    const protocol = source.protocol || 'https';
    return `${protocol}://${source.host}${source.path}`;
}

/**
 * Tells whether a base URL belongs to the portal origin (used by local tests).
 * @param {string} base Base URL to check.
 * @returns {boolean} True when the base is on the same origin.
 */
function isSameOriginBase(base) {
    return base.startsWith(`${window.location.origin}/`) || base === window.location.origin;
}

/**
 * Downloads a text resource.
 * @param {string} url Absolute URL to download.
 * @returns {Promise<string>} Response body as text. Throws on HTTP errors.
 */
async function fetchText(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
}

/**
 * Converts a Blob into a `data:` URL.
 * @param {Blob} blob Blob to convert.
 * @returns {Promise<string>} Data URL.
 */
function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read the recorded audio.'));
        reader.readAsDataURL(blob);
    });
}

/**
 * Reads a Blob as text.
 * @param {Blob} blob Blob to read.
 * @returns {Promise<string>} File contents.
 */
function blobToText(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Failed to read the text file.'));
        reader.readAsText(blob, 'UTF-8');
    });
}

/**
 * Maximum size, in bytes, of a text file a plugin may pick (10 MB).
 */
const MAX_TEXT_FILE_BYTES = 10 * 1024 * 1024;
/**
 * Maximum size, in bytes, of a file a plugin may export (20 MB).
 */
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
/**
 * Map from allowed text file extensions to their MIME types.
 */
const TEXT_EXT_TO_MIME = {
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.markdown': 'text/markdown',
    '.json': 'application/json',
    '.csv': 'text/csv',
    '.xml': 'application/xml',
    '.html': 'text/html',
    '.htm': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript'
};
/**
 * Set of extensions accepted by the text file picker.
 */
const ALLOWED_TEXT_EXTENSIONS = new Set(Object.keys(TEXT_EXT_TO_MIME));
/**
 * Set of MIME types accepted for text files.
 */
const ALLOWED_TEXT_MIMES = new Set([
    'text/plain',
    'text/markdown',
    'text/x-markdown',
    'application/json',
    'text/json',
    'text/csv',
    'application/csv',
    'application/xml',
    'text/xml',
    'text/html',
    'text/css',
    'text/javascript',
    'application/javascript',
    'application/x-javascript'
]);
/**
 * Validates a MIME type string before it is used for a download.
 */
const MIME_TYPE_REGEX = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(\s*;\s*[a-z0-9-]+=(?:[a-z0-9._-]+|"[^"]*"))*$/i;

/**
 * Checks whether a file can be used as a text file, by extension and MIME type.
 * @param {File} file File to check.
 * @returns {boolean} True when the file is allowed.
 */
function isAllowedTextFile(file) {
    const rawMime = String(file?.type || '').split(';')[0].trim().toLowerCase();
    const extMatch = /\.([a-z0-9]+)$/i.exec(file?.name || '');
    const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '';
    if (
        rawMime.startsWith('image/') ||
        rawMime.startsWith('audio/') ||
        rawMime.startsWith('video/') ||
        rawMime === 'application/pdf' ||
        rawMime === 'application/zip' ||
        rawMime === 'application/x-zip-compressed'
    ) {
        return { ok: false, ext, mime: rawMime };
    }
    const ok = ALLOWED_TEXT_MIMES.has(rawMime) || (
        ALLOWED_TEXT_EXTENSIONS.has(ext) &&
        (!rawMime || rawMime.startsWith('text/') || rawMime === 'application/vnd.ms-excel')
    );
    return {
        ok,
        ext,
        mime: rawMime || TEXT_EXT_TO_MIME[ext] || 'text/plain'
    };
}

/**
 * Keeps only safe characters in a file name, so a plugin cannot choose a path.
 * @param {string} name Requested file name.
 * @param {string} fallback Name used when the requested one is empty. Default `file.txt`.
 * @returns {string} Safe file name.
 */
function sanitizeFilename(name, fallback = 'file.txt') {
    const base = String(name || fallback).split(/[\\/]/).pop() || fallback;
    const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
    return cleaned || fallback;
}


/** Shared plugin panel managed entirely by the SDK. */
const PANEL_MARKER = 'pluggeding-panel';
let panelOpen = false;
let sdkInitialized = false;
let panelHost = null;
let panelRoot = null;
let panelTitle = null;
let panelSlot = null;
let panelClose = null;

/**
 * Creates or retrieves the SDK-managed plugin panel.
 * @returns {void} No value is returned.
 */
function ensurePanel() {
    if (panelHost && panelRoot && panelSlot) return panelHost;

    panelHost = document.getElementById('pluggeding-panel-host') ||
        document.getElementById('plugin-panel');

    if (!panelHost) {
        panelHost = document.createElement('div');
        panelHost.id = 'pluggeding-panel-host';
        document.body.append(panelHost);
    } else {
        panelHost.id = 'pluggeding-panel-host';
    }

    panelHost.setAttribute('role', 'dialog');
    panelHost.setAttribute('aria-modal', 'true');
    panelHost.setAttribute('aria-hidden', 'true');
    panelHost.dataset.fullscreen = 'false';

    Object.assign(panelHost.style, {
        position: 'fixed',
        zIndex: '2147483000',
        top: '0',
        right: '0',
        bottom: '0',
        width: '50%',
        maxWidth: '100%',
        display: 'block',
        overflow: 'hidden',
        background: '#fff',
        transform: 'translateX(105%)',
        transition: 'transform .28s cubic-bezier(.16,1,.3,1)',
        boxSizing: 'border-box'
    });

    panelRoot = panelHost.shadowRoot || panelHost.attachShadow({ mode: 'open' });
    panelRoot.innerHTML = `
        <style>
            :host {
                color: #202124;
                border-left: 1px solid rgba(0,0,0,.12);
                box-shadow: -6px 0 24px rgba(32,33,36,.16);
                font-family: system-ui, sans-serif;
                contain: layout style paint;
            }
             .panel {
                width: 100%;
                height: 100%;
                display: flex;
                flex-direction: column;
                overflow: hidden;
                background: #fff;
                color: #202124;
                box-sizing: border-box;
            }
            .header {
                flex: 0 0 auto;
                min-height: 52px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding: 8px 16px;
                border-bottom: 1px solid #e3e7ec;
                background: #fff;
                box-sizing: border-box;
            }
            .title {
                min-width: 0;
                overflow: hidden;
                font: 600 15px/1.4 system-ui, sans-serif;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .close {
                flex: 0 0 auto;
                padding: 4px 10px;
                border: 1px solid #e3e7ec;
                border-radius: 8px;
                background: #fff;
                color: #202124;
                font: 22px/1 system-ui, sans-serif;
                cursor: pointer;
            }
            .slot {
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
                overflow: auto;
                background: #fff;
            }
            @media (max-width: 767.98px) {
                :host(:not([data-fullscreen="true"])) {
                    width: 88% !important;
                }
            }
            @media (prefers-reduced-motion: reduce) {
                :host { transition-duration: .01ms !important; }
            }
        </style>
        <section class="panel">
            <header class="header">
                <span id="plugin-panel-title" class="title"></span>
                <button id="plugin-panel-close" type="button" class="close" aria-label="Close plugin">&times;</button>
            </header>
            <div id="plugin-slot" class="slot"></div>
        </section>
    `;

    panelTitle = panelRoot.getElementById('plugin-panel-title');
    panelSlot = panelRoot.getElementById('plugin-slot');
    panelClose = panelRoot.getElementById('plugin-panel-close');

    return panelHost;
}

/**
 * Determines the plugin panel width from the manifest.
 * @param {*} manifest Plugin manifest.
 * @returns {void} No value is returned.
 */
function panelWidthFor(manifest) {
    if (manifest?.display === 'fullscreen') return 100;
    const size = Number(manifest?.panelSize);
    if (![25, 50, 75].includes(size)) return 50;
    return size;
}

/**
 * Opens the SDK-managed panel for the selected plugin.
 * @param {*} detail Plugin or authorization event details.
 * @returns {void} No value is returned.
 */
function showPanel(detail) {
    const node = ensurePanel();
    const { key, manifest } = detail || {};
    if (!manifest) return false;
    const width = panelWidthFor(manifest);
    const fullscreen = manifest.display === 'fullscreen';
    node.style.width = `${width}%`;
    node.dataset.fullscreen = String(fullscreen);
    if (panelTitle) panelTitle.textContent = manifest.name || key || 'Plugin';
    if (!panelOpen) history.pushState({ ...(history.state || {}), [PANEL_MARKER]: true }, '');
    node.classList.add('is-open');
    node.style.transform = 'translateX(0)';
    node.setAttribute('aria-hidden', 'false');
    panelOpen = true;
    return true;
}

/**
 * Closes the active plugin panel and ends its running instances.
 * @param {object} options - Destructured options object.
 * @param {boolean} [options.fromHistory=false] Whether the close was triggered by browser history navigation.
 *  * @returns {void} No value is returned.
 */
export function closePluginPanel({ fromHistory = false } = {}) {
    const node = ensurePanel();
    if (!node || !panelOpen) return;
    node.classList.remove('is-open');
    node.style.transform = 'translateX(105%)';
    node.setAttribute('aria-hidden', 'true');
    panelOpen = false;
    destroyAll();
    if (!fromHistory && history.state?.[PANEL_MARKER]) history.back();
}

/**
 * Opens an installed plugin after checking its required permissions.
 * @param {*} detail Plugin or authorization event details.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
export async function openPlugin(detail) {
    if (!showPanel(detail)) return;
    await mountPlugin(detail);
}

/**
 * Returns the panel element that holds the mounted plugin.
 * @returns {HTMLElement|null} The `#plugin-slot` element.
 */
function slot() {
    ensurePanel();
    return panelSlot;
}

/**
 * Replaces the panel content with a short message.
 * @param {string} text Message to show.
 * @returns {void}
 */
function showMessage(text) {
    const node = slot();
    if (!node) return;
    node.replaceChildren();
    const paragraph = document.createElement('p');
    paragraph.className = 'text-muted small p-3';
    paragraph.textContent = text;
    node.append(paragraph);
}

/**
 * Inline script placed in the plugin's `srcdoc`. It answers the handshake, exposes `window.pluggeding` to the plugin and forwards RPC calls. `__NONCE__` is replaced before use.
 */
const COMM_SCRIPT = `(() => {
    const NONCE = "__NONCE__";
    let nextRpc = 1;
    const pending = new Map();
    let activePort = null;

/**
 * Sends a remote procedure call to the plugin host.
 * @param {*} action RPC action name.
 * @param {object} payload Arguments sent with the RPC request.
 * @returns {void} No value is returned.
 */
    function callRpc(action, payload = {}) {
        return new Promise((resolve, reject) => {
            if (!activePort) {
                reject(new Error("Pluggeding channel unavailable."));
                return;
            }
            const id = "rpc-" + (nextRpc++);
            pending.set(id, { resolve, reject });
            activePort.postMessage({ type: "rpc", id, action, payload });
        });
    }

    window.parent.postMessage({ type: "pluggeding:hello", nonce: NONCE }, "*");
    window.addEventListener("message", event => {
        if (event.source !== window.parent || !event.data || event.data.type !== "pluggeding:port") return;
        const port = event.ports[0];
        if (!port) return;
        activePort = port;
        window.pluggeding = {
            initialized: false,
            granted: [],
            post: payload => port.postMessage({ type: "message", data: payload }),
            storage: {
                get: key => callRpc("storage:get", { key }),
                set: (key, value) => callRpc("storage:set", { key, value }),
                remove: key => callRpc("storage:remove", { key })
            },
            audio: {
                start: () => callRpc("audio:start"),
                stop: () => callRpc("audio:stop"),
                cancel: () => callRpc("audio:cancel")
            },
            files: {
                pickImage: () => callRpc("files:pick-image"),
                downloadImage: (filename, dataUrl) => callRpc("image:download", { filename, dataUrl }),
                pickText: () => callRpc("files:pick-text"),
                download: (filename, content, mimeType) => callRpc("files:download", { filename, content, mimeType })
            },
            download: (filename, dataUrl) => callRpc("audio:download", { filename, dataUrl })
        };
        port.onmessage = message => {
            const data = message.data || {};
            if (data.type === "init") {
                document.getElementById("pluggeding-mask")?.remove();
                const granted = data.granted || [];
                window.pluggeding.granted = granted;
                window.pluggeding.initialized = true;
                document.dispatchEvent(new CustomEvent("pluggeding:init", { detail: { granted } }));
            } else if (data.type === "permissions-updated") {
                const granted = data.granted || [];
                window.pluggeding.granted = granted;
                document.dispatchEvent(new CustomEvent("pluggeding:permissions-updated", { detail: { granted } }));
            } else if (data.type === "rpc-result") {
                const entry = pending.get(data.id);
                if (!entry) return;
                pending.delete(data.id);
                if (data.ok) entry.resolve(data.result);
                else entry.reject(new Error(data.error || "Operation denied."));
            }
        };
        port.postMessage({ type: "ready" });
    });
})();`;

/**
 * Builds the complete `srcdoc` document for a plugin: CSP, loading mask, communication script and the plugin entry.
 * @param {object} manifest Plugin manifest.
 * @param {string} instanceId Instance id used for the container.
 * @param {string} nonce One-time handshake nonce.
 * @param {object|null} inlineAssets Reserved. Always null: plugin code is loaded by URL.
 * @returns {string} HTML document.
 */
function buildSrcdoc(manifest, instanceId, nonce, inlineAssets = null) {
    const base = baseUrl(manifest);
    const title = escapeHtml(manifest?.name || 'Plugin');
    const external = manifest?.external && typeof manifest.external === 'object' ? manifest.external : {};
    const validSources = (values) => (Array.isArray(values) ? values : []).filter(value => {
        if (value === 'blob:') return true;
        try {
            const url = new URL(value);
            return url.protocol === 'https:' && url.origin === value.replace(/\\/$/, '');
        } catch {
            return false;
        }
    });
    const scripts = validSources(external.scripts);
    const styles = validSources(external.styles);
    const images = validSources(external.images);
    const fonts = validSources(external.fonts);
    const connections = validSources(external.connections);
    const workers = validSources(external.workers);
    const inlineStyles = external.inlineStyles === true ? " 'unsafe-inline'" : '';
    const wasm = external.wasm === true ? " 'wasm-unsafe-eval'" : '';
    const csp = `default-src 'none'; script-src 'nonce-${nonce}' ${base} ${scripts.join(' ')}${wasm}; style-src 'nonce-${nonce}' ${base} ${styles.join(' ')}${inlineStyles}; img-src ${base} data: ${images.join(' ')}; font-src ${base} ${fonts.join(' ')}; media-src ${base} data:; connect-src ${connections.join(' ')}; worker-src ${workers.join(' ')}`;
    const styleTag = inlineAssets?.css !== undefined
        ? (inlineAssets.css ? `<style nonce="${nonce}">${inlineAssets.css.replace(/<\/style/gi, '<\\/style')}</style>` : '')
        : (manifest?.style ? `<link rel="stylesheet" href="${escapeHtml(base + manifest.style)}">` : '');
    const entryTag = inlineAssets?.js !== undefined
        ? `<script type="module" nonce="${nonce}">${inlineAssets.js.replace(/<\/script/gi, '<\\/script')}</script>`
        : `<script type="module" src="${escapeHtml(base + (manifest?.entry || 'index.mjs'))}"></script>`;

    return `<!DOCTYPE html>
<html lang="en-US">
    <head>
        <meta charset="UTF-8">
        <meta http-equiv="Content-Security-Policy" content="${csp}">
        <title>${title}</title>
        ${styleTag}
        <style nonce="${nonce}">html,body{margin:0;height:100%}#pluggeding-mask{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#fff;z-index:9999}.pg-spinner{width:28px;height:28px;border:3px solid #e9ecef;border-top-color:#01875f;border-radius:50%;animation:pg-spin .8s linear infinite}@keyframes pg-spin{to{transform:rotate(360deg)}}</style>
    </head>
    <body>
        <div id="pluggeding-mask"><div class="pg-spinner"></div></div>
        <div id="app-${instanceId}"></div>
        <script nonce="${nonce}">${COMM_SCRIPT.replace('__NONCE__', nonce)}</script>
        ${entryTag}
    </body>
</html>`;
}

/**
 * Stops the microphone and the recorder of an instance, if they are running.
 * @param {object} instance Plugin instance.
 * @returns {void}
 */
function stopRecorderResources(instance) {
    if (!instance?.recording) return;
    const { recorder, stream } = instance.recording;
    try {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
    } catch (_) { /* ignore */ }
    try {
        stream?.getTracks().forEach(track => track.stop());
    } catch (_) { /* ignore */ }
    instance.recording = null;
}

/**
 * Ends a plugin instance: closes its port, removes its iframe and shows an optional message.
 * @param {string} id Instance id.
 * @param {string|null} reason Message to show in the panel, or null.
 * @returns {void}
 */
function endInstance(id, reason) {
    const instance = instances.get(id);
    if (!instance) return;
    clearTimeout(instance.timer);
    stopRecorderResources(instance);
    instance.port?.close();
    instance.iframe.remove();
    instances.delete(id);
    if (reason) showMessage(reason);
}

/**
 * Throws if the instance was not granted a permission.
 * @param {object} instance Plugin instance.
 * @param {string} perm Permission code, for example `storage:local`.
 * @returns {void}
 */
function requirePermission(instance, perm) {
    if (!instance.granted.includes(perm)) {
        throw new Error(`Permission "${perm}" not granted.`);
    }
}

/**
 * Like `requirePermission`, but asks the user first when the permission is not granted yet.
 * @param {object} instance Plugin instance.
 * @param {string} perm Permission code.
 * @returns {Promise<void>}
 */
async function ensurePermission(instance, perm) {
    requirePermission(instance, perm);
    const conn = await getDb();
    const row = await conn.read({ tbn: 'plugins', tbk: instance.key, method: 'one' });
    if (row && (!Array.isArray(row.granted) || !row.granted.includes(perm))) {
        instance.granted = Array.isArray(row.granted) ? [...row.granted] : [];
        throw new Error(`Permission "${perm}" not granted.`);
    }
}

/**
 * Handles one RPC request from a plugin and returns its result.
 * @param {object} instance Plugin instance.
 * @param {string} action RPC action, for example `storage:get`.
 * @param {object} payload Arguments sent by the plugin.
 * @returns {Promise<any>} Result sent back to the plugin.
 */
async function handleRpc(instance, action, payload = {}) {
    if (action === 'storage:get') {
        await ensurePermission(instance, 'storage:local');
        const conn = await getDb();
        const key = `${instance.key}:${String(payload.key || '')}`;
        const row = await conn.read({ tbn: 'database', tbk: key, method: 'one' });
        return row ? row.value : null;
    }

    if (action === 'storage:set') {
        await ensurePermission(instance, 'storage:local');
        const conn = await getDb();
        const key = `${instance.key}:${String(payload.key || '')}`;
        await conn.update([{ tbn: 'database', tbk: key, tbv: { key, value: payload.value } }]);
        return true;
    }

    if (action === 'storage:remove') {
        await ensurePermission(instance, 'storage:local');
        const conn = await getDb();
        const key = `${instance.key}:${String(payload.key || '')}`;
        await conn.delete([{ tbn: 'database', tbk: key }]);
        return true;
    }

    if (action === 'audio:start') {
        await ensurePermission(instance, 'audio:record');
        stopRecorderResources(instance);
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            throw new Error('Audio recording is not supported in this browser.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const chunks = [];
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = event => {
            if (event.data && event.data.size > 0) chunks.push(event.data);
        };
        const stoppedPromise = new Promise((resolve, reject) => {
            recorder.onstop = () => resolve();
            recorder.onerror = event => reject(event.error || new Error('Error during recording.'));
        });
        recorder.start();
        instance.recording = { recorder, stream, chunks, stoppedPromise, startedAt: Date.now() };
        return { startedAt: instance.recording.startedAt };
    }

    if (action === 'audio:stop') {
        await ensurePermission(instance, 'audio:record');
        const rec = instance.recording;
        if (!rec) throw new Error('No active recording.');
        const durationSec = Math.max(1, Math.round((Date.now() - rec.startedAt) / 1000));
        const mimeType = rec.recorder.mimeType || 'audio/webm';
        if (rec.recorder.state !== 'inactive') rec.recorder.stop();
        await rec.stoppedPromise;
        rec.stream.getTracks().forEach(track => track.stop());
        const blob = new Blob(rec.chunks, { type: mimeType });
        instance.recording = null;
        const dataUrl = await blobToDataUrl(blob);
        return { dataUrl, mimeType, durationSec };
    }

    if (action === 'audio:cancel') {
        await ensurePermission(instance, 'audio:record');
        stopRecorderResources(instance);
        return true;
    }

    if (action === 'audio:download') {
        await ensurePermission(instance, 'audio:download');
        const dataUrl = String(payload.dataUrl || '');
        if (!dataUrl.startsWith('data:audio/')) {
            throw new Error('Invalid audio file for download.');
        }
        const filename = sanitizeFilename(payload.filename, 'nota-de-voz.webm');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        document.body.append(link);
        link.click();
        link.remove();
        return true;
    }

    if (action === 'files:pick-image') {
        await ensurePermission(instance, 'files:image');
        const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
        return new Promise((resolve, reject) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/png,image/jpeg,image/webp';
            input.style.display = 'none';
            let settled = false;
/**
 * Releases resources associated with the plugin instance.
 * @returns {*} Return value.
 */
            const cleanup = () => input.remove();

            input.addEventListener('cancel', () => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(null);
            });

            input.addEventListener('change', async () => {
                if (settled) return;
                settled = true;
                const file = input.files?.[0];
                cleanup();
                if (!file) {
                    resolve(null);
                    return;
                }
                if (!allowedTypes.has(file.type)) {
                    reject(new Error('File type not accepted by the SDK. Use PNG, JPEG or WebP.'));
                    return;
                }
                if (file.size > 10 * 1024 * 1024) {
                    reject(new Error('Image exceeds the 10 MB SDK limit.'));
                    return;
                }
                try {
                    const dataUrl = await blobToDataUrl(file);
                    resolve({ name: file.name, type: file.type, size: file.size, dataUrl });
                } catch (err) {
                    reject(err);
                }
            });

            document.body.append(input);
            input.click();
        });
    }

    if (action === 'image:download') {
        await ensurePermission(instance, 'image:download');
        const dataUrl = String(payload.dataUrl || '');
        if (!dataUrl.startsWith('data:image/')) {
            throw new Error('Invalid image for download.');
        }
        const filename = sanitizeFilename(payload.filename, 'image-edited.png');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        document.body.append(link);
        link.click();
        link.remove();
        return true;
    }

    if (action === 'files:pick-text') {
        await ensurePermission(instance, 'files:text');
        return new Promise((resolve, reject) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.txt,.md,.markdown,.json,.csv,.xml,.html,.htm,.css,.js,.mjs,text/plain,text/markdown,application/json,text/csv,application/xml,text/xml,text/html,text/css,text/javascript,application/javascript';
            input.style.display = 'none';
            let settled = false;
/**
 * Cleanup.
 * @returns {*} Return value.
 */
            const cleanup = () => input.remove();

            input.addEventListener('cancel', () => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(null);
            });

            input.addEventListener('change', async () => {
                if (settled) return;
                settled = true;
                const file = input.files?.[0];
                cleanup();
                if (!file) {
                    resolve(null);
                    return;
                }
                const check = isAllowedTextFile(file);
                if (!check.ok) {
                    reject(new Error('File type not accepted by the SDK. Use TXT, MD, JSON, CSV, XML, HTML, CSS or JS.'));
                    return;
                }
                if (file.size > MAX_TEXT_FILE_BYTES) {
                    reject(new Error('File exceeds the 10 MB SDK limit.'));
                    return;
                }
                try {
                    const content = await blobToText(file);
                    resolve({ name: file.name, type: check.mime, size: file.size, content });
                } catch (err) {
                    reject(err);
                }
            });

            document.body.append(input);
            input.click();
        });
    }

    if (action === 'files:download') {
        await ensurePermission(instance, 'files:download');
        const rawContent = payload.content;
        if (typeof rawContent !== 'string' && !(rawContent instanceof Uint8Array) && !(rawContent instanceof ArrayBuffer)) {
            throw new Error('Invalid content for export.');
        }
        const mimeType = payload.mimeType === undefined || payload.mimeType === null || String(payload.mimeType).trim() === ''
            ? 'text/plain;charset=utf-8'
            : String(payload.mimeType).trim();
        if (!MIME_TYPE_REGEX.test(mimeType)) {
            throw new Error('Invalid MIME type for export.');
        }
        const blob = new Blob([rawContent], { type: mimeType });
        if (blob.size > MAX_DOWNLOAD_BYTES) {
            throw new Error('File exceeds the SDK export size limit.');
        }
        const filename = sanitizeFilename(payload.filename, 'file.txt');
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = filename;
        document.body.append(link);
        try {
            link.click();
        } finally {
            link.remove();
            setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        }
        return true;
    }

    throw new Error(`Unknown action: ${action}`);
}

/**
 * Handles a message received on the plugin's private port.
 * @param {string} id Instance id.
 * @param {object} message Message data.
 * @returns {void}
 */
function onPluginMessage(id, message) {
    const instance = instances.get(id);
    if (!instance) return;
    if (message.type === 'ready' && instance.state === 'starting') {
        clearTimeout(instance.timer);
        instance.state = 'ready';
        instance.port.postMessage({ type: 'init', granted: instance.granted });
    } else if (message.type === 'rpc') {
        handleRpc(instance, message.action, message.payload)
            .then(result => {
                if (instances.has(id)) {
                    instance.port.postMessage({ type: 'rpc-result', id: message.id, ok: true, result });
                }
            })
            .catch(error => {
                if (instances.has(id)) {
                    instance.port.postMessage({ type: 'rpc-result', id: message.id, ok: false, error: error?.message || 'Internal error.' });
                }
            });
    } else if (message.type === 'message') {
        document.dispatchEvent(new CustomEvent('pluggeding:plugin-message', { detail: { key: instance.key, data: message.data } }));
    }
}

/**
 * Handles `pluggeding:hello` messages. Accepts only the first valid nonce from the plugin's own window.
 * @param {MessageEvent} event Window message event.
 * @returns {void}
 */
/**
 * Completes authorization and stores each manifest alongside its original installation record.
 * @param {object} session Active authorization session.
 * @param {Array<object>} plugins Authorized plugin entries from the portal.
 * @returns {Promise<void>}
 */
async function completeAuthorization(session, plugins) {
    try {
        if (!Array.isArray(plugins)) {
            throw new Error('Invalid authorization response from Pluggeding.');
        }

        const unique = new Map();

        for (const item of plugins) {
            const manifest = item?.manifest;
            const installation = item?.installation;

            if (
                !manifest ||
                typeof manifest !== 'object' ||
                Array.isArray(manifest) ||
                !installation ||
                typeof installation !== 'object' ||
                Array.isArray(installation) ||
                typeof installation.key !== 'string' ||
                !installation.key.trim()
            ) {
                throw new Error('The portal returned an invalid plugin installation record.');
            }

            unique.set(installation.key, {
                manifest,
                installation: { ...installation }
            });
        }

        const entries = [...unique.values()];
        const conn = await getDb();

        if (entries.length) {
            const updates = [];

            for (const item of entries) {
                const key = item.installation.key;
                const existing = await conn.read({
                    tbn: 'plugins',
                    tbk: key,
                    method: 'one'
                });

                const required = Array.isArray(item.manifest.permissions?.required)
                    ? item.manifest.permissions.required
                    : [];
                const optional = Array.isArray(item.manifest.permissions?.optional)
                    ? item.manifest.permissions.optional
                    : [];
                const allowed = new Set([...required, ...optional]);
                const granted = [...new Set(
                    (Array.isArray(item.installation.granted) ? item.installation.granted : [])
                        .filter(permission => allowed.has(permission))
                )];

                if (!required.every(permission => granted.includes(permission))) {
                    throw new Error(`Required permissions are missing for plugin "${key}".`);
                }

                updates.push({
                    tbn: 'plugins',
                    tbk: key,
                    tbv: {
                        ...existing,
                        ...item.installation,
                        granted,
                        manifest: item.manifest,
                        manifestUpdatedAt: Date.now()
                    }
                });
            }

            await conn.update(updates);
            await notifyPluginsChanged({
                action: 'authorized',
                keys: entries.map(item => item.installation.key),
                plugins: entries
            });
        }

        clearTimeout(session.timer);
        authorizationSession = null;
        session.resolve(entries);
    } catch (error) {
        clearTimeout(session.timer);
        authorizationSession = null;
        session.popup?.close();
        session.reject(error);
    }
}

/**
 * Handles authorization popup messages.
 * @param {MessageEvent} event Window message event.
 * @returns {boolean} True when the message belongs to the authorization popup.
 */
function handleAuthorizationMessage(event) {
    const session = authorizationSession;

    if (!session || event.source !== session.popup || event.origin !== PORTAL_ORIGIN) {
        return false;
    }

    const data = event.data || {};

    if (data.type === 'pluggeding:ready') {
        (async () => {
            const response = {
                type: 'pluggeding:nonce',
                nonce: session.nonce
            };

            if (Array.isArray(session.installedPluginKeys)) {
                // Use the exact installation snapshot supplied by the host UI.
                // An empty array is intentional and means no plugins remain installed.
                response.installedPluginKeys = [...session.installedPluginKeys];
            } else {
                try {
                    const installed = await getInstalledPlugins();
                    response.installedPluginKeys = installed.map(plugin => plugin.key);
                } catch (error) {
                    clearTimeout(session.timer);
                    authorizationSession = null;
                    session.popup?.close();
                    session.reject(new Error('Could not synchronize the host plugin installations.'));
                    return;
                }
            }

            if (authorizationSession === session && !session.popup.closed) {
                session.popup.postMessage(response, PORTAL_ORIGIN);
            }
        })();
        return true;
    }

    if (data.type === 'pluggeding:result') {
        if (data.nonce !== session.nonce || session.processing) return true;

        session.processing = true;
        completeAuthorization(session, data.plugins);
        return true;
    }

    return false;
}

/**
 * Handles plugin handshake messages.
 * @param {MessageEvent} event Window message event.
 * @returns {void}
 */
function onWindowMessage(event) {
    if (handleAuthorizationMessage(event)) return;
    for (const [id, instance] of instances) {
        if (event.source !== instance.iframe.contentWindow) continue;
        if (instance.nonce === null || event.data.nonce !== instance.nonce) return;
        instance.nonce = null;
        const channel = new MessageChannel();
        instance.port = channel.port1;
        channel.port1.onmessage = message => onPluginMessage(id, message.data || {});
        instance.iframe.contentWindow.postMessage({ type: 'pluggeding:port' }, '*', [channel.port2]);
        return;
    }
}

/**
 * Mounts a plugin in the panel. Only one instance exists at a time: a new mount ends the previous one.
 * @param {object} detail Object with `key`, `manifest` and optional `granted` permissions.
 * @returns {Promise<void>}
 */
export async function mountPlugin(detail) {
    const { key, manifest, granted: requestedGranted } = detail || {};
    if (!manifest) {
        showMessage('Could not start the app.');
        return;
    }

    showPanel(detail);
    destroyAll();
    const granted = Array.isArray(requestedGranted) ? [...requestedGranted] : [];
    const required = manifest.permissions?.required || [];
    const missingRequired = required.filter(perm => !granted.includes(perm));
    if (missingRequired.length > 0) {
        showMessage(`Required permissions not granted: ${missingRequired.join(', ')}.`);
        return;
    }

    const id = randomToken(12).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    const nonce = randomToken(16);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    if (granted.includes('audio:record')) {
        iframe.setAttribute('allow', 'microphone');
    }
    iframe.setAttribute('title', manifest.name || 'Plugin');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.flex = '1';
    iframe.style.border = '0';

    const instance = { key, iframe, nonce, port: null, granted, state: 'starting', timer: null, recording: null };
    instances.set(id, instance);

    // The plugin is loaded by URL from its own repository (jsDelivr); nothing is inlined or converted to a blob.
    const inlineAssets = null;
    iframe.srcdoc = buildSrcdoc(manifest, id, nonce, inlineAssets);
    instance.timer = setTimeout(() => {
        if (instance.state === 'starting') endInstance(id, 'The app took too long to start.');
    }, HANDSHAKE_TIMEOUT_MS);

    let firstLoad = true;
    iframe.addEventListener('load', () => {
        if (firstLoad) { firstLoad = false; return; }
        if (instance.state === 'ready') endInstance(id, 'The app was closed.');
    });
    slot()?.replaceChildren(iframe);
}

/**
 * Ends every running instance and clears the panel.
 * @returns {void}
 */
export function destroyAll() {
    for (const id of [...instances.keys()]) endInstance(id, null);
    panelSlot?.replaceChildren();
}

/**
 * Stops all running plugins and permanently deletes the Pluggeding database.
 * @returns {Promise<void>} Resolves when the database has been deleted.
 */
export async function eraseAll() {
    destroyAll();

    if (dbConn) {
        dbConn.close();
        dbConn = null;
    }

    await storage.erase(DB_NAME);
}

/**
 * Opens the Pluggeding authorization page, receives selected plugins and
 * stores each complete installation record plus its manifest in the host DB.
 * Opens the Pluggeding authorization page and stores the selected plugin installations.
 * @returns {Promise<Array<{manifest: object, installation: object}>>}
 * @param {*} installedPluginKeys Plugin keys currently installed by the host.
 */
export function authorizePlugins(installedPluginKeys = null) {
    if (installedPluginKeys !== null && !Array.isArray(installedPluginKeys)) {
        return Promise.reject(new TypeError('Installed plugin keys must be an array.'));
    }

    if (authorizationSession) {
        authorizationSession.popup?.focus();
        return authorizationSession.promise;
    }

    const popup = window.open(
        PORTAL_AUTH_URL,
        'pluggeding-authorization',
        'popup=yes,width=520,height=720,resizable=yes,scrollbars=yes'
    );

    if (!popup) {
        return Promise.reject(new Error('The Pluggeding authorization window was blocked.'));
    }

    const nonce = randomToken(24);
    let resolvePromise;
    let rejectPromise;

    const promise = new Promise((resolve, reject) => {
        resolvePromise = resolve;
        rejectPromise = reject;
    });

    const session = {
        popup,
        nonce,
        promise,
        resolve: resolvePromise,
        reject: rejectPromise,
        processing: false,
        timer: null,
        installedPluginKeys: Array.isArray(installedPluginKeys)
            ? [...new Set(installedPluginKeys.filter(key => typeof key === 'string' && key.trim()))]
            : null
    };

    session.timer = setTimeout(() => {
        if (authorizationSession !== session) return;
        authorizationSession = null;
        popup.close();
        session.reject(new Error('Pluggeding authorization timed out.'));
    }, AUTH_TIMEOUT_MS);

    authorizationSession = session;
    return promise;
}

/**
 * Starts the SDK: listens for handshake messages and for panel events. Call it once per page.
 * @returns {void}
 */
export function initSdk() {
    if (sdkInitialized) return;
    sdkInitialized = true;
    ensurePanel();
    window.addEventListener('message', onWindowMessage);
    document.addEventListener('pluggeding:open', event => openPlugin(event.detail));
    document.addEventListener('pluggeding:panel-open', event => mountPlugin(event.detail));
    document.addEventListener('pluggeding:panel-close', () => closePluginPanel());
    panelClose?.addEventListener('click', () => closePluginPanel());
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') closePluginPanel();
    });
    window.addEventListener('popstate', () => {
        if (panelOpen && !history.state?.[PANEL_MARKER]) closePluginPanel({ fromHistory: true });
    });
    document.addEventListener('pluggeding:permissions-updated', event => {
        const { key, granted } = event.detail || {};
        for (const instance of instances.values()) {
            if (instance.key === key && Array.isArray(granted)) {
                instance.granted = [...granted];
                instance.port?.postMessage({ type: 'permissions-updated', granted: instance.granted });
            }
        }
    });
}
