/**
 * @file panels.mjs
 * @description Slide panel for the store: opens one panel at a time, closes with the close button, the Esc key or the browser back button.
 * @license The MIT License (MIT) - [https://github.com/Pluggeding/pluggeding.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */

const PANEL_ID = 'plugin-panel';
const MARKER = 'pluggeding-panel';
const MOBILE_QUERY = '(max-width: 767.98px)';

const state = { open: false };

/**
 * Returns the store's plugin panel element.
 * @returns {void} No value is returned.
 */
function panel() {
    return document.getElementById(PANEL_ID);
}

/**
 * Calculates the plugin panel width from the manifest and current viewport.
 * desktop: 25, 50 or 75 declared by the plugin (panelSize); anything above 75 or display "fullscreen" uses the full screen.
 * mobile: fixed, leaves a strip of the page visible.
 * @param {*} manifest Plugin manifest.
 * @returns {void} No value is returned.
 */
function widthFor(manifest) {
    if (window.matchMedia(MOBILE_QUERY).matches) return manifest?.display === 'fullscreen' ? 100 : 88;
    if (manifest?.display === 'fullscreen') return 100;
    const size = Number(manifest?.panelSize);
    if (!Number.isFinite(size) || size <= 0) return 50;
    return size > 75 ? 100 : size;
}

/**
 * Updates the panel's open state and accessibility attributes.
 * @param {*} open Input value.
 * @returns {void} No value is returned.
 */
function setOpenClass(open) {
    const node = panel();
    node.classList.toggle('slide-margin-right0', open);
    node.setAttribute('aria-hidden', String(!open));
    state.open = open;
}

/**
 * Opens the plugin panel for a plugin and dispatches the panel-open event.
 * @param {{ key: string, manifest: object|null }} detail
 * @returns {void} No value is returned.
 */
export function openPanel(detail) {
    const node = panel();
    if (!node) return;
    const { key, manifest, granted } = detail || {};
    document.getElementById('plugin-panel-title').textContent = manifest?.name || key || 'Plugin';
    node.style.width = `${widthFor(manifest)}%`;
    document.getElementById('plugin-slot').replaceChildren();
    if (!state.open) history.pushState({ [MARKER]: true }, '');
    setOpenClass(true);
    document.dispatchEvent(new CustomEvent('pluggeding:panel-open', { detail: { key, manifest, granted } }));
}

/**
 * Closes the plugin panel and updates browser history when needed.
 * @param {{ fromHistory?: boolean }} [options]
 * @param {boolean} options.fromHistory - Whether the close was triggered by browser history navigation.
 * @returns {void} No value is returned.
 */
export function closePanel({ fromHistory = false } = {}) {
    if (!state.open) return;
    setOpenClass(false);
    document.dispatchEvent(new CustomEvent('pluggeding:panel-close'));
    if (!fromHistory && history.state?.[MARKER]) history.back();
}

/**
 * Registers the plugin panel's close, keyboard, and navigation handlers.
 * @returns {void} No value is returned.
 */
export function initPanels() {
    const node = panel();
    if (!node) return;
    document.getElementById('plugin-panel-close').addEventListener('click', () => closePanel());
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') closePanel();
    });
    window.addEventListener('popstate', () => {
        if (state.open && !history.state?.[MARKER]) closePanel({ fromHistory: true });
    });
    document.addEventListener('pluggeding:open', event => openPanel(event.detail));
}
