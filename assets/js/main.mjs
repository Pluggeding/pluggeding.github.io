/**
 * @file main.mjs
 * @description Portal logic shared by the store page (index.html) and the authorization page (auth.html).
 * @license The MIT License (MIT) - [https://github.com/Pluggeding/pluggeding.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
import MISH from './lib/AwesomeIndexedDB.mjs';
import { initPanels } from './ui/panels.mjs';
import { initSdk } from './sdk/pluggeding-sdk.mjs';

const CATALOG_URL = 'config/catalog.json';
const DB_NAME = 'pluggeding';
const STORES = [{ tbn: 'plugins' }, { tbn: 'preferences' }];
const GENERIC_ERROR = 'Não foi possível carregar os plugins. Tente novamente.';

const storage = MISH(DB_NAME, 1, false);
let connection = null;
const state = { catalog: null, items: [], category: null };
const auth = { nonce: null, replyOrigin: null, selected: new Set() };

async function db() {
    if (!connection) connection = await storage.open(STORES);
    return connection;
}

function el(tag, attributes = {}, children = []) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
        if (name === 'text') node.textContent = value;
        else if (name === 'class') node.className = value;
        else node.setAttribute(name, value);
    }
    for (const child of children) node.append(child);
    return node;
}

function repoKey(source) {
    const match = /\/gh\/([^/]+\/[^/]+)\//.exec(source || '') || /(?:^|\/)plugins\/([^/]+)\//.exec(source || '');
    return match ? match[1] : null;
}

async function fetchJson(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

function setProgress(done, total) {
    const bar = document.getElementById('progress-bar');
    const percent = total ? Math.round((done / total) * 100) : 0;
    bar.style.width = `${percent}%`;
    bar.setAttribute('aria-valuenow', String(percent));
    document.getElementById('progress').classList.toggle('d-none', done >= total && total > 0);
}

function showStatus(message) {
    const status = document.getElementById('status');
    status.textContent = message;
    status.classList.toggle('d-none', !message);
}

async function loadCatalog() {
    const catalog = await fetchJson(CATALOG_URL);
    const items = [];
    const total = catalog.plugins.length;
    let done = 0;
    for (const entry of catalog.plugins) {
        let manifest = null;
        try {
            manifest = await fetchJson(entry.source);
        } catch (error) {
            manifest = null;
        }
        items.push({ key: repoKey(entry.source), entry, manifest });
        done += 1;
        setProgress(done, total);
    }
    return { catalog, items };
}

async function installedMap() {
    const conn = await db();
    const rows = await conn.read({ tbn: 'plugins', method: 'all' });
    return new Map(rows.map(row => [row.key, row]));
}

async function saveInstall(item) {
    const conn = await db();
    await conn.update([{
        tbn: 'plugins',
        tbk: item.key,
        tbv: { key: item.key, source: item.entry.source, categories: item.entry.categories || [], installedAt: Date.now() }
    }]);
}

async function removeInstall(key) {
    const conn = await db();
    await conn.delete([{ tbn: 'plugins', tbk: key }]);
}

function openPlugin(item) {
    // Ponto de integração: o SDK do portal assume a abertura (painel ou tela cheia) a partir daqui.
    document.dispatchEvent(new CustomEvent('pluggeding:open', { detail: { key: item.key, manifest: item.manifest } }));
}

function permissionsTooltip(item) {
    const permissions = item.manifest?.permissions || { required: [], optional: [] };
    const required = el('ul', { class: 'store-tooltip-list' }, (permissions.required || []).map(p => el('li', { class: 'text-danger', text: p })));
    const optional = el('ul', { class: 'store-tooltip-list' }, (permissions.optional || []).map(p => el('li', { text: p })));
    return el('div', { class: 'store-tooltip d-none' }, [
        el('strong', { text: 'Essenciais' }),
        required,
        el('strong', { text: 'Opcionais' }),
        optional
    ]);
}

function actionButtons(item, installed) {
    if (!installed) {
        return [el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: 'Instalar' })];
    }
    return [
        el('button', { type: 'button', class: 'btn btn-sm btn-outline-primary', text: 'Abrir' }),
        el('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', text: 'Desinstalar' })
    ];
}

function card(item, installed) {
    const name = item.manifest?.name || item.key || 'Plugin';
    const description = item.entry.description || item.manifest?.description || '';
    const banner = el('img', { class: 'store-card-banner', src: item.entry.banner || '', alt: '' });
    const icon = el('img', { class: 'store-card-icon', src: item.entry.icon || '', alt: '' });
    const info = el('button', { type: 'button', class: 'store-info', 'aria-label': 'Permissões', text: 'ⓘ' });
    const tooltip = permissionsTooltip(item);
    info.addEventListener('click', () => tooltip.classList.toggle('d-none'));
    const buttons = el('div', { class: 'store-card-actions' }, actionButtons(item, installed));
    const card = el('article', { class: 'store-card' }, [
        el('div', { class: 'store-card-media' }, [banner, icon, info, tooltip]),
        el('div', { class: 'store-card-body' }, [
            el('h3', { class: 'store-card-name', text: name }),
            el('p', { class: 'store-card-description', text: description }),
            buttons
        ])
    ]);
    const [first, second] = buttons.children;
    if (!installed) {
        first.addEventListener('click', () => onInstall(item));
    } else {
        first.addEventListener('click', () => openPlugin(item));
        second.addEventListener('click', () => onRemove(item));
    }
    return card;
}

async function onInstall(item) {
    await saveInstall(item);
    await renderStore();
}

async function onRemove(item) {
    await removeInstall(item.key);
    await renderStore();
}

function renderCategories() {
    const root = document.getElementById('categories');
    const categories = state.catalog?.categories || [];
    const pill = (id, label) => {
        const active = state.category === id;
        const button = el('button', { type: 'button', class: `btn btn-sm mr-2 mb-2 ${active ? 'btn-primary' : 'btn-outline-secondary'}`, text: label });
        button.addEventListener('click', async () => {
            state.category = id;
            renderCategories();
            await renderStore();
        });
        return button;
    };
    root.replaceChildren(pill(null, 'Todos'), ...categories.map(c => pill(c, c)));
}

async function renderStore() {
    const installed = await installedMap();
    const byKey = new Map(state.items.map(item => [item.key, item]));
    const featured = (state.catalog?.featured || []).map(key => byKey.get(key)).filter(Boolean);
    const shown = state.items.filter(item => !state.category || (item.entry.categories || []).includes(state.category));
    document.getElementById('featured').replaceChildren(...featured.map(item => card(item, installed.has(item.key))));
    document.getElementById('grid').replaceChildren(...shown.map(item => card(item, installed.has(item.key))));
}

function toggleInstalledModal(show) {
    document.getElementById('installed-modal').classList.toggle('d-none', !show);
    document.getElementById('installed-modal').classList.toggle('d-block', show);
    document.getElementById('installed-backdrop').classList.toggle('d-none', !show);
}

async function renderInstalledModal() {
    const installed = await installedMap();
    const rows = state.items.filter(item => installed.has(item.key));
    const list = document.getElementById('installed-list');
    list.replaceChildren(...rows.map(item => {
        const name = item.manifest?.name || item.key;
        const open = el('button', { type: 'button', class: 'btn btn-sm btn-outline-primary mr-1', text: 'Abrir' });
        const remove = el('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', text: 'Remover' });
        open.addEventListener('click', () => { toggleInstalledModal(false); openPlugin(item); });
        remove.addEventListener('click', async () => { await removeInstall(item.key); await renderInstalledModal(); await renderStore(); });
        return el('div', { class: 'store-installed' }, [
            el('img', { class: 'store-installed-icon', src: item.entry.icon || '', alt: '' }),
            el('div', { class: 'store-installed-name', text: name }),
            el('div', { class: 'd-flex justify-content-center' }, [open, remove])
        ]);
    }));
    document.getElementById('installed-empty').classList.toggle('d-none', rows.length > 0);
}

async function startIndex() {
    initPanels();
    initSdk();
    document.getElementById('installed-open').addEventListener('click', async () => {
        await renderInstalledModal();
        toggleInstalledModal(true);
    });
    document.getElementById('installed-close').addEventListener('click', () => toggleInstalledModal(false));
    document.getElementById('installed-backdrop').addEventListener('click', () => toggleInstalledModal(false));
    try {
        const { catalog, items } = await loadCatalog();
        state.catalog = catalog;
        state.items = items;
        renderCategories();
        await renderStore();
        showStatus('');
    } catch (error) {
        showStatus(GENERIC_ERROR);
    } finally {
        setProgress(1, 1);
    }
}

function authRow(item, selected) {
    const name = item.manifest?.name || item.key;
    const check = el('button', {
        type: 'button',
        class: `auth-check ${selected ? 'selected' : ''}`,
        'aria-pressed': String(selected),
        'aria-label': `Autorizar ${name}`
    });
    const row = el('li', { class: 'auth-row' }, [
        el('img', { class: 'auth-row-icon', src: item.entry.icon || '', alt: '' }),
        el('span', { class: 'auth-row-name', text: name }),
        check
    ]);
    check.addEventListener('click', () => {
        const on = !auth.selected.has(item.key);
        if (on) auth.selected.add(item.key);
        else auth.selected.delete(item.key);
        check.classList.toggle('selected', on);
        check.setAttribute('aria-pressed', String(on));
    });
    return row;
}

function reply(manifests) {
    if (window.opener && auth.nonce && auth.replyOrigin) {
        window.opener.postMessage({ type: 'pluggeding:result', nonce: auth.nonce, manifests }, auth.replyOrigin);
    }
    auth.nonce = null;
    window.close();
}

async function onAuthorize() {
    const conn = await db();
    const chosen = state.items.filter(item => auth.selected.has(item.key));
    if (chosen.length) {
        await conn.update(chosen.map(item => ({
            tbn: 'plugins',
            tbk: item.key,
            tbv: { key: item.key, source: item.entry.source, categories: item.entry.categories || [], installedAt: Date.now() }
        })));
    }
    reply(chosen.map(item => item.manifest).filter(Boolean));
}

function onAuthMessage(event) {
    if (event.source !== window.opener) return;
    const data = event.data;
    if (!data || data.type !== 'pluggeding:nonce' || typeof data.nonce !== 'string') return;
    if (auth.nonce) return;
    auth.nonce = data.nonce;
    auth.replyOrigin = event.origin;
}

async function startAuth() {
    document.getElementById('auth-allow').addEventListener('click', onAuthorize);
    document.getElementById('auth-deny').addEventListener('click', () => reply([]));
    window.addEventListener('message', onAuthMessage);
    window.opener?.postMessage({ type: 'pluggeding:ready' }, '*');
    try {
        const { catalog, items } = await loadCatalog();
        state.catalog = catalog;
        state.items = items;
        const installed = await installedMap();
        const byKey = new Map(items.map(item => [item.key, item]));
        const hasRecord = installed.size > 0;
        const source = hasRecord
            ? items.filter(item => installed.has(item.key))
            : (catalog.featured || []).map(key => byKey.get(key)).filter(Boolean);
        document.getElementById('auth-subtitle').textContent = hasRecord ? 'Seus plugins' : 'Destaques';
        document.getElementById('auth-list').replaceChildren(...source.map(item => authRow(item, false)));
        if (!source.length) showStatus(GENERIC_ERROR);
    } catch (error) {
        showStatus(GENERIC_ERROR);
    } finally {
        setProgress(1, 1);
    }
}

if (document.body.dataset.page === 'auth') startAuth();
else startIndex();
