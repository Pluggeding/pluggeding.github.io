function copyText(text) {
    let copied = false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    document.body.append(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    try { copied = document.execCommand('copy'); } catch (_) { copied = false; }
    ta.remove();
    if (!copied && navigator.clipboard?.writeText) {
        return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
    }
    return Promise.resolve(copied);
}

function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return {
        r: parseInt(clean.slice(0, 2), 16),
        g: parseInt(clean.slice(2, 4), 16),
        b: parseInt(clean.slice(4, 6), 16)
    };
}

function rgbToHex({ r, g, b }) {
    return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

function rgbToHsl({ r, g, b }) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        h /= 6;
    }
    return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToRgb(h, s, l) {
    const sn = s / 100, ln = l / 100;
    const c = (1 - Math.abs(2 * ln - 1)) * sn;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = ln - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

const state = { hex: '#01875f' };

const root = document.createElement('div');
root.className = 'pg-app';

const preview = document.createElement('div');
preview.className = 'pg-preview';
const previewLabel = document.createElement('span');
previewLabel.className = 'pg-preview-label';
const picker = document.createElement('input');
picker.type = 'color';
picker.className = 'pg-picker';
picker.value = state.hex;
preview.append(previewLabel, picker);

function makeFormatRow(code) {
    const row = document.createElement('div');
    row.className = 'pg-format-row';
    const label = document.createElement('span');
    label.className = 'pg-code-label';
    label.textContent = code;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'pg-code-input';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pg-btn';
    btn.textContent = 'Copiar';
    btn.addEventListener('click', async () => {
        const ok = await copyText(input.value);
        btn.textContent = ok ? 'Copiado!' : 'Erro';
        setTimeout(() => { btn.textContent = 'Copiar'; }, 1300);
    });
    row.append(label, input, btn);
    return { row, input };
}

const formats = document.createElement('div');
formats.className = 'pg-formats';
const hexRow = makeFormatRow('HEX');
const rgbRow = makeFormatRow('RGB');
const hslRow = makeFormatRow('HSL');
formats.append(hexRow.row, rgbRow.row, hslRow.row);

const shadesTitle = document.createElement('div');
shadesTitle.className = 'pg-shades-title';
shadesTitle.textContent = 'Variações de luminosidade (clique para aplicar)';
const shades = document.createElement('div');
shades.className = 'pg-shades';

function render() {
    const rgb = hexToRgb(state.hex) || { r: 1, g: 135, b: 95 };
    const hsl = rgbToHsl(rgb);
    const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;

    preview.style.backgroundColor = state.hex;
    preview.style.color = luminance > 0.6 ? '#202124' : '#ffffff';
    previewLabel.textContent = state.hex.toUpperCase();
    picker.value = state.hex;

    hexRow.input.value = state.hex.toUpperCase();
    rgbRow.input.value = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    hslRow.input.value = `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;

    shades.replaceChildren(...[20, 35, 50, 65, 80].map(l => {
        const shadeHex = rgbToHex(hslToRgb(hsl.h, hsl.s, l));
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pg-shade';
        btn.title = shadeHex.toUpperCase();
        btn.style.backgroundColor = shadeHex;
        btn.addEventListener('click', () => { state.hex = shadeHex; render(); });
        return btn;
    }));
}

function applyHexInput() {
    const val = hexRow.input.value.trim();
    const norm = val.startsWith('#') ? val : `#${val}`;
    if (hexToRgb(norm)) { state.hex = norm.toLowerCase(); render(); }
}
function applyRgbInput() {
    const m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(rgbRow.input.value.trim());
    if (m) {
        state.hex = rgbToHex({ r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) });
        render();
    }
}
function applyHslInput() {
    const m = /^hsl\(\s*(\d+)\s*,\s*(\d+)%?\s*,\s*(\d+)%?\s*\)$/i.exec(hslRow.input.value.trim());
    if (m) {
        state.hex = rgbToHex(hslToRgb(Number(m[1]) % 360, Math.min(100, Number(m[2])), Math.min(100, Number(m[3]))));
        render();
    }
}

picker.addEventListener('input', () => { state.hex = picker.value; render(); });
hexRow.input.addEventListener('change', applyHexInput);
hexRow.input.addEventListener('keydown', e => { if (e.key === 'Enter') applyHexInput(); });
rgbRow.input.addEventListener('change', applyRgbInput);
rgbRow.input.addEventListener('keydown', e => { if (e.key === 'Enter') applyRgbInput(); });
hslRow.input.addEventListener('change', applyHslInput);
hslRow.input.addEventListener('keydown', e => { if (e.key === 'Enter') applyHslInput(); });

root.append(preview, formats, shadesTitle, shades);
document.body.append(root);
render();
