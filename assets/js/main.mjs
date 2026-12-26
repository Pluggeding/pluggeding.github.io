/**
 * @file main.mjs
 * @description Portal logic shared by the store page (index.html) and the authorization page (auth.html).
 * @license The MIT License (MIT) - [https://github.com/Pluggeding/pluggeding.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
import MISH from './lib/AwesomeIndexedDB.mjs';
import { destroyAll, initSdk } from './sdk/pluggeding-sdk.mjs';

const CATALOG_URL = 'config/catalog.json';
const DB_NAME = 'pluggeding';
const STORES = [{ tbn: 'plugins' }, { tbn: 'preferences' }, { tbn: 'database' }];
const GENERIC_ERROR = 'Could not load the apps. Try again.';

const CATEGORY_LABELS = {
    health: 'Health',
    food: 'Food',
    tools: 'Tools',
    productivity: 'Productivity'
};

const storage = MISH(DB_NAME, 1, false);
let connection = null;

const PAGE_SIZE = 20;
const RELATED_LIMIT = 5;
const DETAIL_HASH = '#app/';

const state = {
    catalog: null,
    items: [],
    category: null,
    query: '',
    visibleCount: PAGE_SIZE,
    manifestTasks: new Map(),
    manifestErrors: new Set(),
    intersectionObserver: null,
    loadingMore: false
};

const auth = { nonce: null, replyOrigin: null, originPromise: null, resolveOrigin: null, installedPluginKeys: null, selected: new Set(), grants: new Map(), authorizations: new Map() };

/**
 * Opens the shared database connection on first use.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function db() {
    if (!connection) connection = await storage.open(STORES);
    return connection;
}

/**
 * Permanently removes all installed plugins, preferences, and plugin data from the portal database.
 * Running plugin instances are stopped before every record in the configured object stores is deleted.
 * @returns {Promise<void>} Resolves when all records have been removed.
 */
async function clearPortalStorage() {
    await destroyAll();
    const conn = await db();
    const entries = [];

    for (const { tbn } of STORES) {
        const keys = await conn.read({ tbn, method: 'keys' });
        entries.push(...keys.map(tbk => ({ tbn, tbk })));
    }

    if (entries.length) await conn.delete(entries);
}

/**
 * Creates a DOM element, applies its attributes, and appends its child nodes.
 * @param {*} tag HTML tag name.
 * @param {object} attributes Element attributes and supported shortcuts.
 * @param {Array} children Child nodes to append.
 * @returns {void} No value is returned.
 */
function el(tag, attributes = {}, children = []) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
        if (value === null || value === undefined) continue;
        if (name === 'text') node.textContent = value;
        else if (name === 'class') node.className = value;
        else node.setAttribute(name, value);
    }
    for (const child of children) node.append(child);
    return node;
}

/**
 * Parses SVG markup and returns the resulting SVG element.
 * @param {*} markup SVG markup to parse.
 * @returns {void} No value is returned.
 */
function svgEl(markup) {
    const template = document.createElement('template');
    template.innerHTML = markup.trim();
    return template.content.firstChild;
}

/**
 * Returns the display label for a catalog category identifier.
 * @param {*} id Category identifier, or null for all categories.
 * @returns {void} No value is returned.
 */
function categoryLabel(id) {
    if (!id) return 'All';
    return CATEGORY_LABELS[id] || id.charAt(0).toUpperCase() + id.slice(1);
}

/**
 * Formats the categories declared by a catalog item or its manifest.
 * @param {*} item Catalog item being processed.
 * @returns {void} No value is returned.
 */
function formatCategories(item) {
    const list = item.entry?.categories || item.manifest?.categories || [];
    return list.map(categoryLabel).join(', ') || 'App';
}

/**
 * Returns the display label for a plugin panel configuration.
 * @param {*} manifest Plugin manifest.
 * @returns {void} No value is returned.
 */
function displayLabel(manifest) {
    if (!manifest) return 'Panel';
    if (manifest.display === 'fullscreen') return 'Fullscreen';
    const size = Number(manifest.panelSize);
    return Number.isFinite(size) && size > 0 ? `Panel ${size}%` : 'Panel';
}

/**
 * Extracts the plugin repository key from its manifest URL.
 * @param {*} source Manifest URL.
 * @returns {void} No value is returned.
 */
function repoKey(source) {
    const match = /(?:^|\/)([^/]+)\/manifest\.json$/.exec(source || '');
    return match ? match[1] : null;
}

/**
 * Pins GitHub package URLs served by JSDelivr to the main branch.
 * @param {*} value - Manifest URL.
 * @returns {URL} Pinned URL.
 */
function pinJsDelivrMain(value) {
    const url = new URL(value, window.location.href);

    if (
        url.hostname !== 'cdn.jsdelivr.net' ||
        !url.pathname.startsWith('/gh/')
    ) {
        return url;
    }

    const parts = url.pathname.split('/');
    const repoIndex = 3;

    if (parts[repoIndex] && !parts[repoIndex].includes('@')) {
        parts[repoIndex] += '@main';
        url.pathname = parts.join('/');
    }

    return url;
}

/**
 * Fetches a JSON resource without using the browser cache and parses the response.
 * @param {*} url Resource URL.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function fetchJson(url) {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

/**
 * Updates the catalog loading progress indicator.
 * @param {*} done Number of completed tasks.
 * @param {*} total Total number of tasks.
 * @returns {void} No value is returned.
 */
function setProgress(done, total) {
    const bar = document.getElementById('progress-bar');
    if (!bar) return;
    const percent = total ? Math.round((done / total) * 100) : 0;
    bar.style.width = `${percent}%`;
    bar.setAttribute('aria-valuenow', String(percent));
    document.getElementById('progress')?.classList.toggle('d-none', done >= total && total > 0);
}

/**
 * Displays or hides the portal status message.
 * @param {*} message Message to display.
 * @returns {void} No value is returned.
 */
function showStatus(message) {
    const status = document.getElementById('status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('d-none', !message);
}

/**
 * Loads the catalog and creates the corresponding plugin items.
 * Individual manifests are loaded separately.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function loadCatalog() {
    const catalog = await fetchJson(CATALOG_URL);
    const items = catalog.plugins.map(entry => ({
        key: repoKey(entry.source),
        entry,
        manifest: null
    }));

    return { catalog, items };
}

/**
 * Loads one plugin manifest on demand and reuses any request already in progress.
 * The promise is shared to avoid duplicate requests.
 * @param {*} item Catalog item being processed.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function loadManifest(item) {
    if (!item) return null;
    if (item.manifest) return item.manifest;

    if (state.manifestTasks.has(item.key)) {
        return state.manifestTasks.get(item.key);
    }

    const manifestUrl = pinJsDelivrMain(item.entry.source);
    const task = fetchJson(manifestUrl.href)
        .then(manifest => {
            item.entry.source = manifestUrl.href;

            if (
                manifest.source &&
                manifestUrl.hostname === 'cdn.jsdelivr.net' &&
                manifestUrl.pathname.startsWith('/gh/')
            ) {
                manifest.source.protocol = manifestUrl.protocol.slice(0, -1);
                manifest.source.host = manifestUrl.host;
                manifest.source.path = manifestUrl.pathname.slice(
                    0,
                    manifestUrl.pathname.lastIndexOf('/') + 1
                );
            }

            item.manifest = manifest;
            state.manifestErrors.delete(item.key);
            return manifest;
        })
        .catch(() => {
            state.manifestErrors.add(item.key);
            return null;
        })
        .finally(() => {
            state.manifestTasks.delete(item.key);
        });

    state.manifestTasks.set(item.key, task);
    return task;
}

/**
 * Loads multiple plugin manifests concurrently without duplicate requests.
 * Duplicate items are removed before the requests.
 * @param {*} items Catalog items to process.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function loadManifests(items) {
    const unique = [
        ...new Map(
            items.filter(Boolean).map(item => [item.key, item])
        ).values()
    ];

    return Promise.all(unique.map(loadManifest));
}

/**
 * Loads the manifests for every item in the current catalog.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function loadAllManifests() {
    await loadManifests(state.items);
}

/**
 * Reads installed plugin records and indexes them by repository key.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function installedMap() {
    const conn = await db();
    const rows = await conn.read({ tbn: 'plugins', method: 'all' });
    return new Map((Array.isArray(rows) ? rows : []).map(row => [row.key, row]));
}

/**
 * Builds the storage key for a host's authorization of a plugin.
 * @param {*} origin Host origin.
 * @param {*} key Plugin repository key.
 * @returns {void} No value is returned.
 */
function hostAuthorizationKey(origin, key) {
    return `host-authorization:${encodeURIComponent(origin)}:${key}`;
}

/**
 * Loads authorization records for a host and removes obsolete records when installed keys are known.
 * @param {*} origin Host origin.
 * @param {*} installedKeys Plugin keys currently installed by the host, or null when unknown.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function hostAuthorizationMap(origin, installedKeys) {
    if (!origin) return new Map();

    const conn = await db();
    const rows = await conn.read({ tbn: 'preferences', method: 'all' });
    const prefix = `host-authorization:${encodeURIComponent(origin)}:`;
    const records = (Array.isArray(rows) ? rows : [])
        .filter(row => row && typeof row.key === 'string' && row.key.startsWith(prefix));

    // Reconcile saved authorizations against the host's current installations.
    // An empty array is meaningful: the host currently has no installed plugins.
    if (Array.isArray(installedKeys)) {
        const installed = new Set(installedKeys.filter(key => typeof key === 'string'));
        const obsolete = records
            .filter(row => typeof row.pluginKey === 'string' && !installed.has(row.pluginKey))
            .map(row => ({ tbn: 'preferences', tbk: row.key }));

        if (obsolete.length) await conn.delete(obsolete);
        return new Map(records
            .filter(row => installed.has(row.pluginKey))
            .map(row => [row.pluginKey, row]));
    }

    return new Map(records
        .map(row => [row.pluginKey, row])
        .filter(([key]) => typeof key === 'string'));
}

/**
 * Persists the permissions granted to a plugin for a specific host.
 * @param {*} origin Host origin.
 * @param {*} item Catalog item being processed.
 * @param {*} granted Permission codes approved by the user.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function saveHostAuthorization(origin, item, granted) {
    if (!origin) return;
    const conn = await db();
    const required = [...new Set(item.manifest?.permissions?.required || [])];
    const optional = [...new Set(item.manifest?.permissions?.optional || [])]
        .filter(code => !required.includes(code));
    const key = hostAuthorizationKey(origin, item.key);
    const record = {
        key,
        hostOrigin: origin,
        pluginKey: item.key,
        granted: [...new Set(granted)],
        permissions: { required, optional },
        version: item.manifest?.version || null,
        manifestSource: item.entry.source,
        updatedAt: Date.now()
    };
    await conn.update([{ tbn: 'preferences', tbk: key, tbv: record }]);
    auth.authorizations.set(item.key, record);
}

/**
 * Compares saved grants with the permissions declared by the current manifest.
 * @param {*} previous Previously saved authorization or installation record.
 * @param {*} manifest Plugin manifest.
 * @returns {void} No value is returned.
 */
function permissionChanges(previous, manifest) {
    const required = [...new Set(manifest?.permissions?.required || [])];
    const optional = [...new Set(manifest?.permissions?.optional || [])]
        .filter(code => !required.includes(code));
    const oldRequired = Array.isArray(previous?.permissions?.required) ? previous.permissions.required : [];
    const oldOptional = Array.isArray(previous?.permissions?.optional) ? previous.permissions.optional : [];
    const oldDeclared = new Set([...oldRequired, ...oldOptional]);
    const oldGranted = new Set(Array.isArray(previous?.granted) ? previous.granted : []);
    return {
        required,
        optional,
        addedRequired: required.filter(code => !oldGranted.has(code)),
        addedOptional: optional.filter(code => !oldDeclared.has(code))
    };
}

/**
 * Retains only previously granted permissions still declared by the current manifest.
 * @param {*} previous Previously saved authorization or installation record.
 * @param {*} changes Current permission declarations and newly introduced grants.
 * @returns {void} No value is returned.
 */
function normalizeHostGrants(previous, changes) {
    const allowed = new Set([...changes.required, ...changes.optional]);
    return [...new Set([
        ...(Array.isArray(previous?.granted) ? previous.granted : []).filter(code => allowed.has(code))
    ])];
}

const PERMISSION_INFO = {
    'audio:record': {
        title: 'Audio recording (microphone)',
        description: 'Allows capturing audio from the microphone to record voice notes.'
    },
    'storage:local': {
        title: 'Local storage (IndexedDB)',
        description: 'Allows this app to save, list, and delete its files and data in this browser.'
    },
    'audio:download': {
        title: 'Export recordings',
        description: 'Allows downloading recorded audio files to your device.'
    },
    'files:image': {
        title: 'Image selection',
        description: 'Allows the user to select an image (PNG, JPEG, or WebP) filtered by the SDK.'
    },
    'image:download': {
        title: 'Download modified image',
        description: 'Allows the user to export the image with applied effects to their device.'
    },
    'files:text': {
        title: 'Text file selection and reading',
        description: 'Allows the user to select a text file (TXT, MD, JSON, CSV, XML, HTML, CSS, or JS) stored on the device.'
    },
    'files:download': {
        title: 'Export files',
        description: 'Allows generating and downloading text or data files created by the app to your device.'
    }
};

/**
 * Returns the title and description associated with a permission code.
 * @param {*} code Permission identifier.
 * @returns {void} No value is returned.
 */
function describePermission(code) {
    return PERMISSION_INFO[code] || {
        title: code,
        description: 'Permission declared by the app.'
    };
}

/**
 * Saves a plugin installation and its granted permissions.
 * @param {*} item Catalog item being processed.
 * @param {Array} granted Permission codes approved by the user.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function saveInstall(item, granted = []) {
    const conn = await db();
    await conn.update([{
        tbn: 'plugins',
        tbk: item.key,
        tbv: {
            key: item.key,
            source: item.entry.source,
            categories: item.entry.categories || [],
            granted: [...new Set(granted)],
            installedAt: Date.now()
        }
    }]);
}

/**
 * Updates optional grants while preserving all required permissions.
 * @param {*} item Catalog item being processed.
 * @param {*} optionalGranted Optional permission codes selected by the user.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function updatePermissions(item, optionalGranted) {
    const conn = await db();
    const current = await conn.read({ tbn: 'plugins', tbk: item.key, method: 'one' });
    if (!current) return null;

    const required = item.manifest?.permissions?.required || [];
    const optional = item.manifest?.permissions?.optional || [];

    const nextGranted = [...new Set([
        ...required,
        ...optionalGranted.filter(code => optional.includes(code))
    ])];

    const updated = {
        ...current,
        granted: nextGranted
    };

    await conn.update([{ tbn: 'plugins', tbk: item.key, tbv: updated }]);

    document.dispatchEvent(new CustomEvent('pluggeding:permissions-updated', {
        detail: { key: item.key, granted: nextGranted }
    }));

    return updated;
}

/**
 * Removes a plugin installation and its associated saved preferences.
 * @param {*} key Plugin repository key.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function removeInstall(key) {
    const conn = await db();
    await conn.delete([{ tbn: 'plugins', tbk: key }]);

    // Reads only the keys of this plugin's data, so stored values are never loaded.
    const dataKeys = await conn.read({ tbn: 'database', tbk: `${key}:`, method: 'keys' });

    if (dataKeys.length) {
        await conn.delete(dataKeys.map(tbk => ({ tbn: 'database', tbk })));
    }
}

/**
 * Opens an installed plugin after checking its required permissions.
 * @param {*} item Catalog item being processed.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function openPlugin(item) {
    await loadManifest(item);

    const installed = await installedMap();
    const record = installed.get(item.key);
    const required = item.manifest?.permissions?.required || [];
    const granted = Array.isArray(record?.granted) ? record.granted : [];
    const hasAllRequired = required.every(p => granted.includes(p));

    if (required.length > 0 && !hasAllRequired) {
        openPermissionModal(item, true);
        return;
    }

    closeDetailForPlugin();
    toggleInstalledModal(false);

    // Integration point: the portal SDK takes over opening (panel or full screen) from here.
    document.dispatchEvent(new CustomEvent('pluggeding:open', {
        detail: { key: item.key, manifest: item.manifest, granted }
    }));
}

/**
 * Creates an image element that hides itself when its source cannot be loaded.
 * @param {*} src Image URL.
 * @param {*} className CSS class name.
 * @param {string} alt Alternative text for accessibility.
 * @returns {void} No value is returned.
 */
function safeImage(src, className, alt = '') {
    const img = el('img', {
        class: className,
        src: src || '',
        alt,
        referrerpolicy: 'no-referrer'
    });

    img.addEventListener('error', () => {
        img.style.opacity = '0';
    });

    return img;
}

/**
 * Creates the actions available for an installed or uninstalled plugin.
 * @param {*} item Catalog item being processed.
 * @param {*} installed Whether the plugin is installed.
 * @param {*} sizeClass Button size class.
 * @param {string} secondaryClass Additional class for the secondary action.
 * @returns {void} No value is returned.
 */
function actionButtons(item, installed, sizeClass = 'btn-sm', secondaryClass = '') {
    if (!installed) {
        const installBtn = el('button', {
            type: 'button',
            class: `btn btn-play ${sizeClass}`,
            text: 'Install'
        });

        installBtn.addEventListener('click', event => {
            event.stopPropagation();
            onInstall(item);
        });

        return [installBtn];
    }

    const openBtn = el('button', {
        type: 'button',
        class: `btn btn-play ${sizeClass}`,
        text: 'Open'
    });

    const removeBtn = el('button', {
        type: 'button',
        class: `btn btn-outline-danger ${sizeClass} ${secondaryClass}`.trim(),
        text: 'Uninstall'
    });

    openBtn.addEventListener('click', event => {
        event.stopPropagation();
        openPlugin(item);
    });

    removeBtn.addEventListener('click', event => {
        event.stopPropagation();
        onRemove(item);
    });

    return [openBtn, removeBtn];
}

/**
 * Creates the button that opens app details and permission information.
 * @param {*} item Catalog item being processed.
 * @param {string} extraClass Additional CSS class names.
 * @returns {void} No value is returned.
 */
function infoButton(item, extraClass = '') {
    const btn = el('button', {
        type: 'button',
        class: `store-info-btn ${extraClass}`.trim(),
        'aria-label': `Details and permissions for ${item.manifest?.name || item.key || 'app'}`,
        title: 'Details and permissions'
    }, [
        svgEl('<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>')
    ]);

    btn.addEventListener('click', event => {
        event.stopPropagation();
        openDetailModal(item);
    });

    return btn;
}

/**
 * Builds a featured app card and its available actions.
 * @param {*} item Catalog item being processed.
 * @param {*} installed Whether the plugin is installed.
 * @returns {void} No value is returned.
 */
function featuredCard(item, installed) {
    const name = item.manifest?.name || item.key || 'App';
    const description = item.manifest?.description || item.entry.description || '';
    const author = item.manifest?.author || 'Pluggeding';
    const version = item.manifest?.version ? `v${item.manifest.version}` : '';
    const statusText = installed ? 'Installed' : version;
    const metaParts = [author, formatCategories(item), statusText].filter(Boolean).join(' · ');

    const cover = el('div', { class: 'store-featured-cover' }, [
        safeImage(item.entry.banner || '', 'store-featured-banner', `${name} banner`)
    ]);

    const icon = safeImage(item.entry.icon || '', 'store-featured-icon', name);
    const title = el('h2', {
        class: 'store-featured-title text-truncate mb-0',
        text: name
    });

    const primaryBtn = actionButtons(item, installed, 'btn-sm')[0];

    const lockup = el('div', { class: 'store-featured-lockup' }, [
        el('div', {
            class: 'd-flex align-items-center flex-grow-1',
            style: 'min-width: 0;'
        }, [
            icon,
            el('div', {
                class: 'ml-2 ml-md-3 flex-grow-1',
                style: 'min-width: 0;'
            }, [
                title,
                el('div', {
                    class: 'store-meta-line text-truncate',
                    text: metaParts
                }),
                el('p', {
                    class: 'store-featured-desc text-truncate mb-0',
                    text: description
                })
            ])
        ]),
        el('div', { class: 'store-card-actions' }, [primaryBtn])
    ]);

    const article = el('article', { class: 'store-featured-card' }, [cover, lockup]);

    article.addEventListener('click', () => openDetailModal(item));

    return article;
}

/**
 * Builds a catalog app card and its available actions.
 * @param {*} item Catalog item being processed.
 * @param {*} installed Whether the plugin is installed.
 * @returns {void} No value is returned.
 */
function card(item, installed) {
    const name = item.manifest?.name || item.key || 'App';
    const description = item.entry.description || item.manifest?.description || '';
    const author = item.manifest?.author || 'Pluggeding';
    const version = item.manifest?.version ? `v${item.manifest.version}` : 'Local';

    const icon = safeImage(item.entry.icon || '', 'store-app-icon', name);
    const title = el('h3', {
        class: 'store-app-name text-truncate',
        text: name
    });

    const metaNodes = [
        document.createTextNode(`${formatCategories(item)} · ${author} · `),
        installed
            ? el('span', { class: 'store-installed-label', text: 'Installed' })
            : document.createTextNode(version)
    ];

    const info = el('div', { class: 'store-app-info' }, [
        title,
        el('div', { class: 'store-app-meta text-truncate' }, metaNodes),
        el('p', { class: 'store-app-desc', text: description })
    ]);

    const actions = el('div', { class: 'store-card-actions' }, [
        ...actionButtons(item, installed, 'btn-sm', 'store-app-secondary'),
        infoButton(item, 'store-app-secondary')
    ]);

    const article = el('article', { class: 'store-app-item' }, [
        icon,
        el('div', { class: 'store-app-content' }, [info, actions])
    ]);

    article.addEventListener('click', () => openDetailModal(item));

    return article;
}

/**
 * Completes installation and refreshes the affected store views.
 * @param {*} item Catalog item being processed.
 * @param {*} granted Permission codes approved by the user.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function finishInstall(item, granted) {
    await saveInstall(item, granted);
    await renderStore();

    if (currentDetailKey === item.key) {
        const installed = await installedMap();
        renderDetailModal(item, installed.get(item.key) || null);
    }
}

/**
 * Handles the Install action, including permission approval.
 * @param {*} item Catalog item being processed.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function onInstall(item) {
    await loadManifest(item);

    const permissions = item.manifest?.permissions || {
        required: [],
        optional: []
    };

    const required = permissions.required || [];
    const optional = permissions.optional || [];

    if (required.length === 0 && optional.length === 0) {
        await finishInstall(item, []);
        return;
    }

    openPermissionModal(item, false);
}

/**
 * Handles the Uninstall action and refreshes the store views.
 * @param {*} item Catalog item being processed.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function onRemove(item) {
    await removeInstall(item.key);
    await renderStore();

    if (currentDetailKey === item.key) {
        renderDetailModal(item, null);
    }
}

/**
 * Renders the category navigation and its selection handlers.
 * @returns {void} No value is returned.
 */
function renderCategories() {
    const root = document.getElementById('categories');
    if (!root) return;

    const categories = state.catalog?.categories || [];

/**
 * Tab.
 * @param {*} id - Parameter value.
 * @param {*} label - Parameter value.
 * @returns {*} Return value.
 */
    const tab = (id, label) => {
        const active = state.category === id;

        const button = el('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': String(active),
            class: `store-cat-btn ${active ? 'active' : ''}`,
            text: label
        });

        button.addEventListener('click', async () => {
            state.category = id;
            state.visibleCount = PAGE_SIZE;

            renderCategories();
            await renderStore();
        });

        return button;
    };

    root.replaceChildren(
        tab(null, 'All'),
        ...categories.map(c => tab(c, categoryLabel(c)))
    );
}

/**
 * Checks whether a catalog item matches the search query.
 * @param {*} item Catalog item being processed.
 * @param {*} query Search query.
 * @returns {void} No value is returned.
 */
function matchesSearch(item, query) {
    if (!query) return true;

    const q = query.toLowerCase();

    const fields = [
        item.manifest?.name,
        item.key,
        item.entry?.description,
        item.manifest?.description,
        item.manifest?.author,
        ...(item.entry?.categories || []).map(categoryLabel)
    ];

    return fields.some(val => val && String(val).toLowerCase().includes(q));
}

/**
 * Returns catalog items matching the active filters.
 * @returns {void} No value is returned.
 */
function filteredItems() {
    return state.items.filter(item => {
        const catOk = !state.category ||
            (item.entry.categories || []).includes(state.category);

        return catOk && matchesSearch(item, state.query);
    });
}

/**
 * Observes the list sentinel and loads another page when it approaches the viewport.
 * When it gets close to the visible area, loads the next page.
 * @returns {void} No value is returned.
 */
function observeNextPage() {
    const sentinel = document.getElementById('grid-sentinel');

    if (!sentinel || state.visibleCount >= filteredItems().length) {
        state.intersectionObserver?.disconnect();
        state.intersectionObserver = null;
        return;
    }

    state.intersectionObserver?.disconnect();

    if (!('IntersectionObserver' in window)) {
        sentinel.textContent = 'Load more apps';
        sentinel.setAttribute('role', 'button');
        sentinel.tabIndex = 0;

/**
 * Load.
 * @returns {*} Return value.
 */
        const load = () => loadNextPage();

        sentinel.onclick = load;

        sentinel.onkeydown = event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                load();
            }
        };

        return;
    }

    state.intersectionObserver = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
            loadNextPage();
        }
    }, {
        root: null,
        rootMargin: '500px 0px',
        threshold: 0
    });

    state.intersectionObserver.observe(sentinel);
}

/**
 * Reveals the next page of catalog items.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function loadNextPage() {
    if (state.loadingMore) return;

    const filtered = filteredItems();

    if (state.visibleCount >= filtered.length) return;

    state.loadingMore = true;

    const start = state.visibleCount;
    const end = Math.min(start + PAGE_SIZE, filtered.length);

    state.visibleCount = end;
    state.loadingMore = false;

    await renderStore();

    loadManifests(filtered.slice(start, end)).then(() => {
        renderStore();
    });
}

/**
 * Renders featured and filtered catalog cards and updates the store state.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function renderStore() {
    const installed = await installedMap();

    const countNode = document.getElementById('installed-count');

    if (countNode) {
        countNode.textContent = installed.size > 0 ? `(${installed.size})` : '';
    }

    const byKey = new Map(state.items.map(item => [item.key, item]));

    const featured = (state.catalog?.featured || [])
        .map(key => byKey.get(key))
        .filter(Boolean);

    const hasQuery = Boolean(state.query.trim());

    const featuredSection = document.getElementById('featured-section');

    if (featuredSection) {
        featuredSection.classList.toggle('d-none', hasQuery || featured.length === 0);
    }

    document.getElementById('featured')?.replaceChildren(
        ...featured.map(item => featuredCard(item, installed.has(item.key)))
    );

    const filtered = filteredItems();
    const shown = filtered.slice(0, state.visibleCount);

    const grid = document.getElementById('grid');

    if (!grid) return;

    const sentinel = el('div', {
        id: 'grid-sentinel',
        class: `store-load-sentinel ${shown.length < filtered.length ? '' : 'd-none'}`,
        style: 'grid-column: 1 / -1; min-height: 1px;'
    });

    grid.replaceChildren(
        ...shown.map(item => card(item, installed.has(item.key))),
        sentinel
    );

    document.getElementById('grid-empty')?.classList.toggle('d-none', filtered.length > 0);

    observeNextPage();
}

/**
 * Shows or hides a modal and its backdrop.
 * @param {*} modalId Modal element ID.
 * @param {*} backdropId Backdrop element ID.
 * @param {*} show Whether the modal should be visible.
 * @returns {void} No value is returned.
 */
function toggleModal(modalId, backdropId, show) {
    const modal = document.getElementById(modalId);
    const backdrop = document.getElementById(backdropId);

    if (!modal || !backdrop) return;

    modal.classList.toggle('d-none', !show);
    modal.classList.toggle('d-block', show);
    backdrop.classList.toggle('d-none', !show);
}

/**
 * Shows or hides the installed-apps dialog.
 * @param {*} show Whether the modal should be visible.
 * @returns {void} No value is returned.
 */
function toggleInstalledModal(show) {
    toggleModal('installed-modal', 'installed-backdrop', show);
}

/**
 * Shows or hides the clear-storage confirmation dialog.
 * @param {boolean} show Whether the confirmation dialog should be visible.
 * @returns {void} No value is returned.
 */
function toggleClearStorageModal(show) {
    toggleModal('storage-clear-modal', 'storage-clear-backdrop', show);
}

let currentDetailKey = null;
let detailHashPushed = false;
let cancelPermissionPrompt = null;

/**
 * Shows or hides the app details dialog.
 * @param {*} show Whether the modal should be visible.
 * @returns {void} No value is returned.
 */
function toggleDetailModal(show) {
    if (show) {
        setAppView(true);
        return;
    }

    hideDetailView();

    // Clean the URL hash: go back if this view pushed it, otherwise just replace it.
    if (location.hash.startsWith(DETAIL_HASH)) {
        if (detailHashPushed) {
            detailHashPushed = false;
            history.back();
        } else {
            history.replaceState(null, '', location.pathname + location.search);
        }
    }
}

/**
 * Hides the details view without touching the URL.
 * @returns {void} No value is returned.
 */
function hideDetailView() {
    currentDetailKey = null;
    setAppView(false);
}

/**
 * Switches between the store and the full-screen app view.
 * @param {boolean} open True to show the app view, false to return to the store.
 * @returns {void} No value is returned.
 */
function setAppView(open) {
    document.body.classList.toggle('app-view-open', open);
    if (open) {
        window.scrollTo(0, 0);
        document.getElementById('app-view')?.scrollTo(0, 0);
    }
}

/**
 * Closes the full-screen details before opening a plugin. Unlike toggleDetailModal(false),
 * it never calls history.back(), because the plugin panel pushes its own history entry right after.
 * @returns {void} No value is returned.
 */
function closeDetailForPlugin() {
    hideDetailView();
    if (location.hash.startsWith(DETAIL_HASH)) {
        history.replaceState(null, '', location.pathname + location.search);
    }
    detailHashPushed = false;
}

/**
 * Reads the app id from a `#app/<id>` hash, or returns null.
 * @returns {string|null} The app key, or null when the hash is not a detail route.
 */
function appKeyFromHash() {
    if (!location.hash.startsWith(DETAIL_HASH)) return null;
    try {
        return decodeURIComponent(location.hash.slice(DETAIL_HASH.length)) || null;
    } catch {
        return null;
    }
}

/**
 * Keeps the details view in sync with the URL hash (deep links and the Back button).
 * @returns {void} No value is returned.
 */
function routeFromHash() {
    if (!state.items.length) return;

    const key = appKeyFromHash();

    if (!key) {
        if (currentDetailKey) {
            hideDetailView();
            detailHashPushed = false;
        }
        return;
    }

    if (key === currentDetailKey) return;

    const item = state.items.find(entry => entry.key === key);

    if (!item) {
        if (currentDetailKey) {
            hideDetailView();
            detailHashPushed = false;
        }
        showStatus('This app is not available in the store.');
        history.replaceState(null, '', location.pathname + location.search);
        return;
    }

    openDetailModal(item, { fromRoute: true });
}

/**
 * Shows or hides the permissions dialog.
 * @param {*} show Whether the modal should be visible.
 * @returns {void} No value is returned.
 */
function togglePermModal(show) {
    toggleModal('perm-modal', 'perm-backdrop', show);
}

/**
 * Opens the permission review dialog and resolves with the grants selected by the user.
 * @param {*} item Catalog item being processed.
 * @param {*} openAfter Whether to open the plugin after permission approval.
 * @param {object} options Optional permission-dialog configuration.
 * @returns {void} No value is returned.
 */
function openPermissionModal(item, openAfter, options = {}) {
    return new Promise(resolve => {
        const body = document.getElementById('perm-body');
        if (!body) {
            resolve(null);
            return;
        }

        let settled = false;
/**
 * Settle.
 * @param {*} value - Parameter value.
 * @returns {*} Return value.
 */
        const settle = value => {
            if (settled) return;
            settled = true;
            cancelPermissionPrompt = null;
            resolve(value);
        };

        cancelPermissionPrompt = () => {
            togglePermModal(false);
            settle(null);
        };

    const name = item.manifest?.name || item.key || 'App';
    const permissions = item.manifest?.permissions || {
        required: [],
        optional: []
    };

    const required = permissions.required || [];
    const optional = permissions.optional || [];

    const initialGranted = new Set(Array.isArray(options.initialGranted) ? options.initialGranted : []);
    const saveInstallation = options.saveInstallation !== false;
    const selectedRequired = new Set(required.filter(code => initialGranted.has(code)));
    const selectedOptional = new Set(optional.filter(code => initialGranted.has(code)));

    const header = el('div', {
        class: 'd-flex align-items-center mb-3'
    }, [
        safeImage(item.entry.icon || '', 'store-installed-icon', name),
        el('div', { class: 'ml-3' }, [
            el('div', { class: 'font-weight-bold', text: name }),
            el('div', {
                class: 'small text-muted',
                text: 'Grant the required permissions to continue.'
            })
        ])
    ]);

    const warning = el('p', {
        class: 'small text-danger mb-3',
        text: required.length
            ? 'All essential permissions are required to install this app.'
            : ''
    });

    const confirmBtn = el('button', {
        type: 'button',
        class: 'btn btn-play',
        text: options.confirmLabel || (openAfter ? 'Allow and open' : 'Confirm and install')
    });

    const cancelBtn = el('button', {
        type: 'button',
        class: 'btn btn-outline-secondary mr-2',
        text: 'Deny'
    });

/**
 * Synchronizes permission controls with the current selection.
 * @returns {void} No value is returned.
 */
    function syncState() {
        const allReq = required.every(p => selectedRequired.has(p));

        confirmBtn.disabled = !allReq;
        warning.classList.toggle('d-none', allReq || required.length === 0);
    }

/**
 * Builds a group of permission controls.
 * @param {*} title Permission group heading.
 * @param {*} list Permission codes to display.
 * @param {*} targetSet Set updated when optional permissions are toggled.
 * @param {*} isRequired Whether the permissions are mandatory.
 * @returns {void} No value is returned.
 */
    function buildGroup(title, list, targetSet, isRequired) {
        if (!list.length) return null;

        const cards = list.map(code => {
            const info = describePermission(code);
            const cb = el('input', { type: 'checkbox' });
            cb.checked = targetSet.has(code);
            cb.disabled = isRequired && initialGranted.has(code);

            cb.addEventListener('change', () => {
                if (cb.checked) targetSet.add(code);
                else targetSet.delete(code);

                syncState();
            });

            return el('label', { class: 'perm-check-card' }, [
                cb,
                el('div', {}, [
                    el('div', {
                        class: 'small font-weight-bold',
                        text: `${info.title} (${code})`
                    }),
                    el('div', {
                        class: 'small text-muted',
                        text: info.description
                    })
                ])
            ]);
        });

        return el('div', { class: 'mb-3' }, [
            el('div', {
                class: `small font-weight-bold mb-2 ${isRequired ? 'text-danger' : 'text-dark'}`,
                text: title
            }),
            ...cards
        ]);
    }

    const reqGroup = buildGroup(
        'Essential permissions (required)',
        required,
        selectedRequired,
        true
    );

    const optGroup = buildGroup(
        'Optional permissions (your choice)',
        optional,
        selectedOptional,
        false
    );

        cancelBtn.addEventListener('click', () => {
            togglePermModal(false);
            settle(null);
        });

        confirmBtn.addEventListener('click', async () => {
            if (!required.every(p => selectedRequired.has(p))) return;

            const granted = [...selectedRequired, ...selectedOptional];

            confirmBtn.disabled = true;
            cancelBtn.disabled = true;

            try {
                if (saveInstallation) await finishInstall(item, granted);
                togglePermModal(false);
                settle(granted);

                if (openAfter) await openPlugin(item);
            } catch (error) {
                confirmBtn.disabled = false;
                cancelBtn.disabled = false;
                showStatus(error?.message || 'Could not install the app.');
            }
        });

    const actions = el('div', {
        class: 'd-flex justify-content-end pt-2'
    }, [cancelBtn, confirmBtn]);

    body.replaceChildren(
        header,
        ...(reqGroup ? [reqGroup] : []),
        ...(optGroup ? [optGroup] : []),
        warning,
        actions
    );

        syncState();
        togglePermModal(true);
    });
}

/**
 * Creates controls for changing optional permissions granted to an installed plugin.
 * @param {*} item Catalog item being processed.
 * @param {*} installedRecord Current installation record.
 * @param {*} onUpdated Callback invoked after permissions are saved.
 * @returns {void} No value is returned.
 */
function optionalPermissionsEditor(item, installedRecord, onUpdated) {
    const optional = item.manifest?.permissions?.optional || [];

    if (!optional.length || !installedRecord) return null;

    const grantedSet = new Set(
        Array.isArray(installedRecord.granted) ? installedRecord.granted : []
    );

    const wrap = el('div', {}, optional.map(code => {
        const info = describePermission(code);
        const cb = el('input', { type: 'checkbox' });

        cb.checked = grantedSet.has(code);

        const statusText = el('span', {
            class: cb.checked ? 'text-success' : 'text-muted',
            text: cb.checked ? ' · Granted' : ' · Not granted'
        });

        cb.addEventListener('change', async () => {
            if (cb.checked) grantedSet.add(code);
            else grantedSet.delete(code);

            const updated = await updatePermissions(item, [...grantedSet]);

            statusText.className = cb.checked ? 'text-success' : 'text-muted';
            statusText.textContent = cb.checked ? ' · Granted' : ' · Not granted';

            if (onUpdated && updated) onUpdated(updated);
        });

        return el('label', { class: 'perm-check-card' }, [
            cb,
            el('div', { style: 'min-width: 0;' }, [
                el('div', { class: 'small font-weight-bold' }, [
                    document.createTextNode(`${info.title} (${code})`),
                    statusText
                ]),
                el('div', {
                    class: 'small text-muted',
                    text: info.description
                })
            ])
        ]);
    }));

    return wrap;
}

/**
 * Renders permission descriptions and indicates which permissions are granted.
 * @param {*} items Catalog items to process.
 * @param {*} emptyText Message shown when the list is empty.
 * @param {*} isRequired Whether the permissions are mandatory.
 * @param {*} installedRecord Current installation record.
 * @returns {void} No value is returned.
 */
function permissionsList(items, emptyText, isRequired, installedRecord) {
    if (!items || !items.length) {
        return el('p', {
            class: 'small text-muted mb-0',
            text: emptyText
        });
    }

    const grantedSet = Array.isArray(installedRecord?.granted)
        ? new Set(installedRecord.granted)
        : null;

    return el('ul', {
        class: 'list-unstyled mb-0 small'
    }, items.map(perm => {
        const info = describePermission(perm);

        const statusLabel = grantedSet
            ? (grantedSet.has(perm) ? ' · Granted' : ' · Not granted')
            : '';

        const statusClass = grantedSet
            ? (grantedSet.has(perm) ? 'text-success' : 'text-muted')
            : (isRequired ? 'text-danger' : 'text-dark');

        return el('li', { class: 'mb-2' }, [
            el('div', {
                class: `font-weight-medium ${statusClass}`,
                text: `${info.title} (${perm})${statusLabel}`
            }),
            el('div', {
                class: 'text-muted',
                text: info.description
            })
        ]);
    }));
}

/**
 * Renders app metadata, security information, and permission controls.
 * @param {*} item Catalog item being processed.
 * @param {*} installedRecord Current installation record.
 * @returns {void} No value is returned.
 */
function renderDetailModal(item, installedRecord) {
    const body = document.getElementById('detail-body');
    if (!body) return;

    const installed = Boolean(installedRecord);
    const name = item.manifest?.name || item.key || 'App';
    const description = item.manifest?.description || item.entry.description || 'No description.';
    const author = item.manifest?.author || 'Pluggeding';
    const version = item.manifest?.version
        ? `Version ${item.manifest.version}`
        : 'Local version';

    const permissions = item.manifest?.permissions || {
        required: [],
        optional: []
    };

    const meta = [
        author,
        formatCategories(item),
        version,
        displayLabel(item.manifest)
    ].filter(Boolean).join(' · ');

    const headerActions = el('div', {
        class: 'store-card-actions mt-3 mt-md-0'
    }, actionButtons(item, installed, ''));

    const topRow = el('div', {
        class: 'd-flex flex-column flex-md-row align-items-md-center justify-content-between mb-3 mb-md-4'
    }, [
        el('div', {
            class: 'd-flex align-items-center',
            style: 'min-width: 0;'
        }, [
            safeImage(item.entry.icon || '', 'detail-icon', name),
            el('div', {
                class: 'ml-3 flex-grow-1',
                style: 'min-width: 0;'
            }, [
                el('h4', {
                    class: 'mb-1 font-weight-bold',
                    text: name
                }),
                el('div', {
                    class: 'store-meta-line',
                    text: meta
                })
            ])
        ]),
        headerActions
    ]);

    const bannerSection = item.entry.banner
        ? el('div', { class: 'mb-4' }, [
            safeImage(item.entry.banner, 'detail-banner', `${name} banner`)
        ])
        : el('div');

    const aboutSection = el('div', { class: 'mb-4' }, [
        el('h6', {
            class: 'detail-section-label',
            text: 'About this app'
        }),
        el('p', {
            class: 'text-muted mb-0',
            text: description
        })
    ]);

    const optionalEditor = installed
        ? optionalPermissionsEditor(item, installedRecord)
        : null;

    const permSection = el('div', {
        class: 'detail-perm-box mb-3'
    }, [
        el('h6', {
            class: 'detail-section-label mb-3',
            text: 'Security and permissions'
        }),
        el('div', { class: 'row' }, [
            el('div', {
                class: 'col-md-6 mb-3 mb-md-0'
            }, [
                el('div', {
                    class: 'small font-weight-bold mb-2',
                    text: 'Essential permissions'
                }),
                permissionsList(
                    permissions.required,
                    'No essential permission requested.',
                    true,
                    installedRecord
                )
            ]),
            el('div', { class: 'col-md-6' }, [
                el('div', {
                    class: 'small font-weight-bold mb-2',
                    text: installed && optionalEditor
                        ? 'Optional permissions (manage)'
                        : 'Optional permissions'
                }),
                optionalEditor || permissionsList(
                    permissions.optional,
                    'No optional permission declared.',
                    false,
                    installedRecord
                )
            ])
        ])
    ]);

    const infoLine = el('div', {
        class: 'small text-muted d-flex flex-wrap justify-content-between pt-2'
    }, [
        el('span', {
            text: `Compatible SDK: ${item.manifest?.sdk || '>=1.0.0'}`
        }),
        el('span', {
            text: 'Local storage in this browser (IndexedDB)'
        })
    ]);

    const title = document.getElementById('app-view-title');
    if (title) title.textContent = name;

    body.replaceChildren(
        bannerSection,
        topRow,
        aboutSection,
        permSection,
        infoLine,
        ...relatedSections(item)
    );
}

/**
 * Loads the selected app manifest and opens its details dialog.
 * @param {*} item Catalog item being processed.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function openDetailModal(item, options = {}) {
    const { fromRoute = false } = options;
    const target = `${DETAIL_HASH}${encodeURIComponent(item.key)}`;

    // Opening from a card pushes history; navigating between related apps replaces it.
    if (!fromRoute && location.hash !== target) {
        if (currentDetailKey) {
            history.replaceState(null, '', target);
        } else {
            history.pushState(null, '', target);
            detailHashPushed = true;
        }
    }

    currentDetailKey = item.key;

    await loadManifest(item);
    await loadManifests(relatedItems(item));

    const installed = await installedMap();

    renderDetailModal(item, installed.get(item.key) || null);
    setAppView(true);
}

/**
 * Returns the apps shown under a detail view: featured apps first, then apps sharing a category.
 * Each group is capped and excludes the app being viewed.
 * @param {*} item Catalog item being viewed.
 * @returns {{ featured: *[], category: *[] }} Related items grouped by reason.
 */
function relatedGroups(item) {
    const byKey = new Map(state.items.map(entry => [entry.key, entry]));

    const featured = (state.catalog?.featured || [])
        .filter(key => key !== item.key)
        .map(key => byKey.get(key))
        .filter(Boolean)
        .slice(0, RELATED_LIMIT);

    const categories = item.entry.categories || [];
    const category = categories.length
        ? state.items
            .filter(entry => entry.key !== item.key)
            .filter(entry => (entry.entry.categories || []).some(id => categories.includes(id)))
            .slice(0, RELATED_LIMIT)
        : [];

    return { featured, category };
}

/**
 * Flattens the related groups into a single list (used to preload manifests).
 * @param {*} item Catalog item being viewed.
 * @returns {*[]} All related items.
 */
function relatedItems(item) {
    const { featured, category } = relatedGroups(item);
    return [...featured, ...category];
}

/**
 * Builds one related-apps section, or nothing when the group is empty.
 * @param {string} title Section heading.
 * @param {*[]} items Items to show.
 * @returns {*[]} Section nodes (empty array when there is nothing to show).
 */
function relatedSection(title, items) {
    if (!items.length) return [];

    const tiles = items.map(other => {
        const name = other.manifest?.name || other.key;
        const tile = el('button', {
            type: 'button',
            class: 'store-related-card'
        }, [
            safeImage(other.entry.icon || '', 'store-related-icon', name),
            el('span', { class: 'store-related-name text-truncate', text: name })
        ]);

        tile.addEventListener('click', () => openDetailModal(other));

        return tile;
    });

    return [
        el('div', { class: 'mt-4 mb-4' }, [
            el('h6', { class: 'detail-section-label', text: title }),
            el('div', { class: 'store-related-grid' }, tiles)
        ])
    ];
}

/**
 * Builds the related-apps sections shown below the app information.
 * @param {*} item Catalog item being viewed.
 * @returns {*[]} Section nodes for the details body.
 */
function relatedSections(item) {
    const { featured, category } = relatedGroups(item);
    const categoryLabelText = (item.entry.categories || []).map(categoryLabel).join(', ');

    return [
        ...relatedSection('You may also like', featured),
        ...relatedSection(categoryLabelText ? `More in ${categoryLabelText}` : 'More in this category', category)
    ];
}

const expandedInstalledPerms = new Set();

/**
 * Renders installed apps, their permissions, and available actions.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function renderInstalledModal() {
    const installed = await installedMap();
    const rows = state.items.filter(item => installed.has(item.key));

    await loadManifests(rows);

    const list = document.getElementById('installed-list');

    list.replaceChildren(...rows.map(item => {
        const name = item.manifest?.name || item.key;
        const record = installed.get(item.key);

        const permissions = item.manifest?.permissions || {
            required: [],
            optional: []
        };

        const required = permissions.required || [];
        const optional = permissions.optional || [];
        const hasAnyPerms = required.length > 0 || optional.length > 0;

        const dateStr = record?.installedAt
            ? `Installed in ${new Date(record.installedAt).toLocaleDateString('en-US')}`
            : formatCategories(item);

        const subLine = el('div', {
            class: 'small text-muted text-truncate'
        });

/**
 * Updates the installed app's category, installation date, and optional-grant summary.
 * @param {*} rec Installation record, if available.
 * @returns {void} No value is returned.
 */
        function refreshSubLine(rec) {
            const grantedSet = new Set(
                Array.isArray(rec?.granted) ? rec.granted : []
            );

            const optCount = optional.filter(code => grantedSet.has(code)).length;
            const optPart = optional.length ? ` · ${optCount}/${optional.length} optional` : '';

            subLine.textContent = `${formatCategories(item)} · ${dateStr}${optPart}`;
        }

        refreshSubLine(record);

        const open = el('button', {
            type: 'button',
            class: 'btn btn-sm btn-play',
            text: 'Open'
        });

        const remove = el('button', {
            type: 'button',
            class: 'btn btn-sm btn-outline-danger',
            text: 'Remove'
        });

        open.addEventListener('click', () => {
            toggleInstalledModal(false);
            openPlugin(item);
        });

        remove.addEventListener('click', async () => {
            expandedInstalledPerms.delete(item.key);
            await removeInstall(item.key);
            await renderInstalledModal();
            await renderStore();
        });

        const actionBtns = [open];
        let permBox = null;

        if (hasAnyPerms) {
            const isOpen = expandedInstalledPerms.has(item.key);

            const permBtn = el('button', {
                type: 'button',
                class: 'btn btn-sm btn-play-outline',
                'aria-expanded': String(isOpen),
                text: optional.length ? 'Permissions' : 'View permissions'
            });

            const optEditor = optionalPermissionsEditor(item, record, updated => {
                refreshSubLine(updated);

                if (currentDetailKey === item.key) {
                    renderDetailModal(item, updated);
                }
            });

            permBox = el('div', {
                class: `store-installed-perms ${isOpen ? '' : 'd-none'}`.trim()
            }, [
                ...(optional.length ? [
                    el('div', {
                        class: 'small font-weight-bold mb-2',
                        text: 'Optional permissions (turn on or off at any time)'
                    }),
                    optEditor
                ] : []),
                ...(required.length ? [
                    el('div', {
                        class: `small font-weight-bold ${optional.length ? 'mt-3 ' : ''}mb-2`,
                        text: 'Essential permissions (required)'
                    }),
                    permissionsList(required, '', true, record)
                ] : [])
            ]);

            permBtn.addEventListener('click', () => {
                const show = !expandedInstalledPerms.has(item.key);

                if (show) expandedInstalledPerms.add(item.key);
                else expandedInstalledPerms.delete(item.key);

                permBox.classList.toggle('d-none', !show);
                permBtn.setAttribute('aria-expanded', String(show));
            });

            actionBtns.push(permBtn);
        }

        actionBtns.push(remove);

        const topRow = el('div', {
            class: 'store-installed-row'
        }, [
            el('div', {
                class: 'd-flex align-items-center',
                style: 'min-width: 0;'
            }, [
                safeImage(item.entry.icon || '', 'store-installed-icon', name),
                el('div', {
                    class: 'ml-3',
                    style: 'min-width: 0;'
                }, [
                    el('div', {
                        class: 'store-installed-name text-truncate',
                        text: name
                    }),
                    subLine
                ])
            ]),
            el('div', {
                class: 'store-installed-actions shrink-0'
            }, actionBtns)
        ]);

        return el('div', {
            class: 'store-installed-entry'
        }, [
            topRow,
            ...(permBox ? [permBox] : [])
        ]);
    }));

    document.getElementById('installed-empty').classList.toggle('d-none', rows.length > 0);
}

/**
 * Initializes the store page, registers its controls, and loads the catalog.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function startIndex() {
    initSdk();

    document.getElementById('installed-open').addEventListener('click', async () => {
        await renderInstalledModal();
        toggleInstalledModal(true);
    });

    document.getElementById('installed-close').addEventListener('click', () => {
        toggleInstalledModal(false);
    });

    document.getElementById('storage-clear-open').addEventListener('click', () => {
        toggleInstalledModal(false);
        toggleClearStorageModal(true);
    });

    document.getElementById('storage-clear-cancel').addEventListener('click', () => {
        toggleClearStorageModal(false);
        toggleInstalledModal(true);
    });

    document.getElementById('storage-clear-backdrop').addEventListener('click', () => {
        toggleClearStorageModal(false);
        toggleInstalledModal(true);
    });

    document.getElementById('storage-clear-confirm').addEventListener('click', async () => {
        const confirmButton = document.getElementById('storage-clear-confirm');
        const cancelButton = document.getElementById('storage-clear-cancel');
        const errorMessage = document.getElementById('storage-clear-error');

        confirmButton.disabled = true;
        cancelButton.disabled = true;
        errorMessage.classList.add('d-none');

        try {
            await clearPortalStorage();
            expandedInstalledPerms.clear();
            await renderInstalledModal();
            await renderStore();
            toggleClearStorageModal(false);
            toggleInstalledModal(true);
        } catch (error) {
            console.error('Could not clear Pluggeding storage:', error);
            errorMessage.classList.remove('d-none');
        } finally {
            confirmButton.disabled = false;
            cancelButton.disabled = false;
        }
    });

    document.getElementById('installed-backdrop').addEventListener('click', () => {
        toggleInstalledModal(false);
    });

    window.addEventListener('hashchange', routeFromHash);

    document.getElementById('detail-close')?.addEventListener('click', () => {
        toggleDetailModal(false);
    });


    document.getElementById('perm-close')?.addEventListener('click', () => {
        togglePermModal(false);
    });

    document.getElementById('perm-backdrop')?.addEventListener('click', () => {
        togglePermModal(false);
    });

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            const confirmationOpen = !document.getElementById('storage-clear-modal').classList.contains('d-none');
            if (confirmationOpen) {
                toggleClearStorageModal(false);
                toggleInstalledModal(true);
            } else {
                toggleInstalledModal(false);
            }
            toggleDetailModal(false);
            togglePermModal(false);
        }
    });

    const searchInput = document.getElementById('store-search');
    const searchClear = document.getElementById('store-search-clear');

    if (searchInput) {
        searchInput.addEventListener('input', async () => {
            state.query = searchInput.value;
            state.visibleCount = PAGE_SIZE;

            searchClear?.classList.toggle('d-none', !state.query);

            if (state.query.trim()) {
                await loadAllManifests();
            }

            await renderStore();
        });
    }

    if (searchClear && searchInput) {
        searchClear.addEventListener('click', async () => {
            searchInput.value = '';
            state.query = '';
            state.visibleCount = PAGE_SIZE;

            searchClear.classList.add('d-none');
            searchInput.focus();

            await renderStore();
        });
    }

    document.getElementById('grid-reset')?.addEventListener('click', async () => {
        state.category = null;
        state.query = '';
        state.visibleCount = PAGE_SIZE;

        if (searchInput) searchInput.value = '';

        searchClear?.classList.add('d-none');

        renderCategories();
        await renderStore();
    });

    try {
        const { catalog, items } = await loadCatalog();

        state.catalog = catalog;
        state.items = items;

        renderCategories();
        showStatus('');

        // Show the cards immediately using the catalog metadata.
        await renderStore();

        const byKey = new Map(items.map(item => [item.key, item]));

        const featured = (catalog.featured || [])
            .map(key => byKey.get(key))
            .filter(Boolean);

        // First, load the manifests for the five featured apps.
        await loadManifests(featured);

        // Refresh featured items with the complete data.
        await renderStore();

        // Then: manifests for the first page, without blocking the interface.
        loadManifests(items.slice(0, PAGE_SIZE)).then(() => {
            renderStore();
        });

        setProgress(1, 1);

        routeFromHash();
    } catch (error) {
        showStatus(GENERIC_ERROR);
    }
}

/**
 * Builds an app row in the authorization dialog and manages its selection.
 * @param {*} item Catalog item being processed.
 * @returns {void} No value is returned.
 */
function authRow(item) {
    const name = item.manifest?.name || item.key;
    const previous = auth.authorizations.get(item.key) || null;
    const changes = permissionChanges(previous, item.manifest);
    const hasNewPermissions = changes.addedRequired.length > 0 || changes.addedOptional.length > 0;
    const alreadyAuthorized = Boolean(previous);
    const initialGranted = previous ? normalizeHostGrants(previous, changes) : [];

    if (alreadyAuthorized && !hasNewPermissions) {
        auth.selected.add(item.key);
        auth.grants.set(item.key, initialGranted);
    }

    const check = el('button', {
        type: 'button',
        class: `auth-check ${alreadyAuthorized && !hasNewPermissions ? 'selected' : ''}`,
        'aria-pressed': String(alreadyAuthorized && !hasNewPermissions),
        'aria-label': alreadyAuthorized && !hasNewPermissions ? `${name} already authorized` :
            (hasNewPermissions ? `Review permissions for ${name}` : `Allow ${name}`),
        title: alreadyAuthorized && !hasNewPermissions ? 'Already authorized for this site' :
            (hasNewPermissions ? 'New permissions require review' : 'Authorize app')
    });
    if (alreadyAuthorized && !hasNewPermissions) check.disabled = true;

    const status = alreadyAuthorized
        ? (hasNewPermissions ? 'Permission update requires review' : 'Already authorized')
        : 'Not yet authorized';

    const row = el('li', {
        class: `auth-row ${alreadyAuthorized && !hasNewPermissions ? 'is-authorized' : ''}`.trim()
    }, [
        safeImage(item.entry.icon || '', 'auth-row-icon', name),
        el('div', { class: 'auth-row-name' }, [
            el('div', { text: name }),
            el('div', { class: 'small text-muted', text: formatCategories(item) }),
            el('div', { class: 'small text-muted', text: status })
        ]),
        check
    ]);

    check.addEventListener('click', async () => {
        if (check.disabled) return;
        if (auth.selected.has(item.key)) {
            auth.selected.delete(item.key);
            auth.grants.delete(item.key);
            check.classList.remove('selected');
            check.setAttribute('aria-pressed', 'false');
            return;
        }

        check.disabled = true;
        try {
            await loadManifest(item);
            if (!item.manifest) {
                showStatus('Could not load this app manifest.');
                return;
            }

            const latestChanges = permissionChanges(previous, item.manifest);
            const needsReview = Boolean(previous) &&
                (latestChanges.addedRequired.length > 0 || latestChanges.addedOptional.length > 0);
            const permissions = item.manifest.permissions || {};
            const hasPermissions = (permissions.required || []).length > 0 ||
                (permissions.optional || []).length > 0;
            let granted = [];

            if (needsReview || (!previous && hasPermissions)) {
                granted = await openPermissionModal(item, false, {
                    initialGranted: previous ? normalizeHostGrants(previous, latestChanges) : [],
                    saveInstallation: false,
                    confirmLabel: 'Confirm permissions'
                });
                if (granted === null) return;
            } else if (previous) {
                granted = normalizeHostGrants(previous, latestChanges);
            }

            auth.grants.set(item.key, granted);
            auth.selected.add(item.key);
            check.classList.add('selected');
            check.setAttribute('aria-pressed', 'true');
            row.querySelector('.auth-row-name .text-muted:last-child').textContent =
                previous ? 'Permissions reviewed' : 'Selected for authorization';
        } catch (error) {
            showStatus(error?.message || 'Could not authorize this app.');
        } finally {
            check.disabled = false;
        }
    });

    return row;
}
/**
 * Sends the authorization result to the requesting host window and closes the popup.
 * @param {*} plugins Plugin records approved by the user.
 * @returns {void} No value is returned.
 */
function reply(plugins) {
    if (window.opener && auth.nonce && auth.replyOrigin) {
        window.opener.postMessage({
            type: 'pluggeding:result',
            nonce: auth.nonce,
            plugins
        }, auth.replyOrigin);
    }

    auth.nonce = null;
    window.close();
}

/**
 * Validates selected apps and grants, saves host authorizations, and returns the result.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function onAuthorize() {
    const chosen = state.items.filter(item => auth.selected.has(item.key));

    if (!chosen.length) {
        showStatus('Select and authorize at least one app to continue.');
        return;
    }

    await loadManifests(chosen);

    const current = await installedMap();
    const plugins = [];

    for (const item of chosen) {
        const required = item.manifest?.permissions?.required || [];
        const granted = auth.grants.get(item.key) || [];
        if (!item.manifest || !required.every(permission => granted.includes(permission))) {
            showStatus('The essential permissions for ' + (item.manifest?.name || item.key) + ' have not been granted.');
            return;
        }

        const installation = {
            ...(current.get(item.key) || {}),
            key: item.key,
            source: item.entry.source,
            categories: item.entry.categories || [],
            granted
        };
        plugins.push({ manifest: item.manifest, installation });
    }

    if (auth.replyOrigin) {
        for (const item of chosen) {
            await saveHostAuthorization(auth.replyOrigin, item, auth.grants.get(item.key) || []);
        }
    }

    reply(plugins);
}

/**
 * Validates the host's initial message and captures the authorization nonce and origin.
 * @param {*} event DOM or window event being handled.
 * @returns {void} No value is returned.
 */
function onAuthMessage(event) {
    if (event.source !== window.opener) return;

    const data = event.data;

    if (!data || data.type !== 'pluggeding:nonce' || typeof data.nonce !== 'string') {
        return;
    }

    if (auth.nonce) return;

    auth.nonce = data.nonce;
    auth.replyOrigin = event.origin;
    auth.installedPluginKeys = Array.isArray(data.installedPluginKeys)
        ? [...new Set(data.installedPluginKeys.filter(key => typeof key === 'string' && key.trim()))]
        : null;
    auth.resolveOrigin?.(event.origin);
    auth.resolveOrigin = null;
}

/**
 * Initializes the authorization page and renders apps eligible for authorization.
 * @returns {Promise<void>} Resolves when the operation is complete.
 */
async function startAuth() {
    document.getElementById('auth-allow').addEventListener('click', onAuthorize);

    document.getElementById('perm-close')?.addEventListener('click', () => {
        cancelPermissionPrompt?.();
    });

    document.getElementById('perm-backdrop')?.addEventListener('click', () => {
        cancelPermissionPrompt?.();
    });

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') cancelPermissionPrompt?.();
    });

    document.getElementById('auth-deny').addEventListener('click', () => {
        reply([]);
    });

    window.addEventListener('message', onAuthMessage);
    if (window.opener) {
        auth.originPromise = new Promise(resolve => {
            auth.resolveOrigin = resolve;
        });
    }

    window.opener?.postMessage({
        type: 'pluggeding:ready'
    }, '*');

    try {
        if (auth.originPromise) {
            await auth.originPromise;
            auth.authorizations = await hostAuthorizationMap(
                auth.replyOrigin,
                auth.installedPluginKeys
            );
        }

        const { catalog, items } = await loadCatalog();

        state.catalog = catalog;
        state.items = items;

        const installed = await installedMap();
        const byKey = new Map(items.map(item => [item.key, item]));
        const hasRecord = installed.size > 0;

        const source = hasRecord
            ? items.filter(item => installed.has(item.key))
            : (catalog.featured || []).map(key => byKey.get(key)).filter(Boolean);

        await loadManifests(source);

        document.getElementById('auth-subtitle').textContent = hasRecord
            ? 'Your installed apps'
            : 'Featured apps';

        document.getElementById('auth-list').replaceChildren(
            ...source.map(item => authRow(item))
        );

        if (!source.length) {
            showStatus(GENERIC_ERROR);
        }
    } catch (error) {
        showStatus(GENERIC_ERROR);
    }
}

if (document.body.dataset.page === 'auth') {
    startAuth();
} else {
    startIndex();
}
