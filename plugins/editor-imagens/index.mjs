const STORAGE_KEY = 'img_editor_v1';

const FILTERS = [
    { id: 'none', label: 'Normal' },
    { id: 'bw', label: 'P&B' },
    { id: 'sepia', label: 'Sépia' },
    { id: 'warm', label: 'Quente' },
    { id: 'cool', label: 'Frio' },
    { id: 'vivid', label: 'Vívido' },
    { id: 'invert', label: 'Invertido' }
];

const SHAPES = [
    { id: 'rect', label: 'Retângulo' },
    { id: 'circle', label: 'Círculo' },
    { id: 'triangle', label: 'Triângulo' },
    { id: 'line', label: 'Linha' }
];

const FONTS = ['system-ui, sans-serif', 'Georgia, serif', 'ui-monospace, monospace', 'cursive'];

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined) continue;
        if (k === 'text') node.textContent = v;
        else if (k === 'class') node.className = v;
        else node.setAttribute(k, v);
    }
    for (const c of children) node.append(c);
    return node;
}

function getRoot() {
    let root = document.querySelector('[id^="app-"]') || document.getElementById('app') || document.getElementById('pg-plugin-root');
    if (!root) {
        root = document.createElement('div');
        root.id = 'pg-plugin-root';
        document.body.append(root);
    }
    return root;
}

function hasStoragePerm() {
    return Boolean(window.pluggeding?.granted?.includes('storage:local'));
}

function defaultDoc() {
    return {
        width: 800,
        height: 520,
        bgColor: '#ffffff',
        layers: [
            {
                id: uid(),
                type: 'shape',
                name: 'Fundo decorativo',
                visible: true,
                opacity: 1,
                shape: 'rect',
                x: 60,
                y: 60,
                w: 680,
                h: 400,
                fill: '#ede9fe',
                stroke: '#7c3aed',
                strokeWidth: 4
            },
            {
                id: uid(),
                type: 'text',
                name: 'Texto inicial',
                visible: true,
                opacity: 1,
                text: 'Importe uma imagem ou edite aqui',
                x: 400,
                y: 260,
                fontSize: 32,
                fontFamily: 'system-ui, sans-serif',
                color: '#4c1d95',
                bold: true
            }
        ]
    };
}

const imageCache = new Map(); // src -> { img, filteredCanvas, sig }

const state = {
    doc: defaultDoc(),
    selectedLayerId: null,
    zoom: 0.85,
    cropMode: false,
    cropRect: { x: 40, y: 40, w: 400, h: 300 },
    undoStack: [],
    redoStack: [],
    drag: null,
    status: 'Pronto. Use "Importar imagem" para abrir PNG, JPEG ou WebP.',
    statusErr: false
};

function cloneDoc(doc) {
    return JSON.parse(JSON.stringify(doc));
}

function pushUndo() {
    state.undoStack.push(cloneDoc(state.doc));
    if (state.undoStack.length > 25) state.undoStack.shift();
    state.redoStack = [];
}

function setStatus(msg, isErr = false) {
    state.status = msg;
    state.statusErr = isErr;
    const bar = document.querySelector('.ie-status');
    if (bar) {
        bar.className = `ie-status${isErr ? ' err' : ''}`;
        bar.firstChild.textContent = msg;
    }
}

async function saveProjectToSdk() {
    if (!hasStoragePerm()) {
        setStatus('Permissão opcional "storage:local" desativada: edição mantida apenas nesta sessão.', false);
        return;
    }
    try {
        await window.pluggeding.storage.set(STORAGE_KEY, { doc: state.doc });
        setStatus('Projeto salvo localmente via SDK.');
    } catch (err) {
        setStatus(err?.message || 'Não foi possível salvar o projeto.', true);
    }
}

function loadHtmlImage(src) {
    const cached = imageCache.get(src);
    if (cached?.img?.complete) return Promise.resolve(cached.img);
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            imageCache.set(src, { img, filteredCanvas: null, sig: '' });
            resolve(img);
        };
        img.onerror = () => reject(new Error('Falha ao carregar imagem.'));
        img.src = src;
    });
}

function getProcessedImageCanvas(layer, img) {
    const sig = `${layer.brightness}|${layer.contrast}|${layer.saturation}|${layer.exposure}|${layer.filter}`;
    const entry = imageCache.get(layer.src) || { img, filteredCanvas: null, sig: '' };
    if (entry.filteredCanvas && entry.sig === sig) return entry.filteredCanvas;

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);

    const hasAdj =
        layer.brightness !== 0 ||
        layer.contrast !== 0 ||
        layer.saturation !== 0 ||
        layer.exposure !== 0 ||
        layer.filter !== 'none';

    if (hasAdj) {
        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;
        const brightOffset = (layer.brightness / 100) * 120;
        const expMul = Math.pow(2, layer.exposure / 50);
        const cVal = (layer.contrast / 100) * 255;
        const cFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));
        const satFactor = 1 + (layer.saturation / 100) + (layer.filter === 'vivid' ? 0.45 : 0);

        for (let i = 0; i < d.length; i += 4) {
            let r = d[i];
            let g = d[i + 1];
            let b = d[i + 2];

            if (layer.exposure !== 0) {
                r *= expMul;
                g *= expMul;
                b *= expMul;
            }
            if (layer.brightness !== 0) {
                r += brightOffset;
                g += brightOffset;
                b += brightOffset;
            }
            if (layer.contrast !== 0) {
                r = cFactor * (r - 128) + 128;
                g = cFactor * (g - 128) + 128;
                b = cFactor * (b - 128) + 128;
            }

            if (satFactor !== 1) {
                const luma = 0.299 * r + 0.587 * g + 0.114 * b;
                r = luma + (r - luma) * satFactor;
                g = luma + (g - luma) * satFactor;
                b = luma + (b - luma) * satFactor;
            }

            if (layer.filter === 'bw') {
                const avg = 0.299 * r + 0.587 * g + 0.114 * b;
                r = g = b = avg;
            } else if (layer.filter === 'sepia') {
                const nr = r * 0.393 + g * 0.769 + b * 0.189;
                const ng = r * 0.349 + g * 0.686 + b * 0.168;
                const nb = r * 0.272 + g * 0.534 + b * 0.131;
                r = nr; g = ng; b = nb;
            } else if (layer.filter === 'warm') {
                r += 18; g += 6; b -= 14;
            } else if (layer.filter === 'cool') {
                r -= 14; g += 4; b += 20;
            } else if (layer.filter === 'invert') {
                r = 255 - r; g = 255 - g; b = 255 - b;
            }

            d[i] = Math.max(0, Math.min(255, r));
            d[i + 1] = Math.max(0, Math.min(255, g));
            d[i + 2] = Math.max(0, Math.min(255, b));
        }
        ctx.putImageData(imgData, 0, 0);
    }

    entry.filteredCanvas = off;
    entry.sig = sig;
    imageCache.set(layer.src, entry);
    return off;
}

async function compositeToCanvas(targetCanvas, includeOverlay = true) {
    targetCanvas.width = state.doc.width;
    targetCanvas.height = state.doc.height;
    const ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);

    if (state.doc.bgColor && state.doc.bgColor !== 'transparent') {
        ctx.fillStyle = state.doc.bgColor;
        ctx.fillRect(0, 0, targetCanvas.width, targetCanvas.height);
    }

    for (const layer of state.doc.layers) {
        if (!layer.visible) continue;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, Number(layer.opacity ?? 1)));

        if (layer.type === 'image') {
            try {
                const img = await loadHtmlImage(layer.src);
                const processed = getProcessedImageCanvas(layer, img);
                ctx.drawImage(processed, layer.x, layer.y, layer.w, layer.h);
            } catch {
                // Skip unloaded image
            }
        } else if (layer.type === 'shape') {
            ctx.fillStyle = layer.fill || '#7c3aed';
            ctx.strokeStyle = layer.stroke || '#ffffff';
            ctx.lineWidth = Number(layer.strokeWidth) || 0;
            if (layer.shape === 'rect') {
                ctx.fillRect(layer.x, layer.y, layer.w, layer.h);
                if (ctx.lineWidth > 0) ctx.strokeRect(layer.x, layer.y, layer.w, layer.h);
            } else if (layer.shape === 'circle') {
                ctx.beginPath();
                ctx.ellipse(layer.x + layer.w / 2, layer.y + layer.h / 2, Math.abs(layer.w / 2), Math.abs(layer.h / 2), 0, 0, Math.PI * 2);
                ctx.fill();
                if (ctx.lineWidth > 0) ctx.stroke();
            } else if (layer.shape === 'triangle') {
                ctx.beginPath();
                ctx.moveTo(layer.x + layer.w / 2, layer.y);
                ctx.lineTo(layer.x + layer.w, layer.y + layer.h);
                ctx.lineTo(layer.x, layer.y + layer.h);
                ctx.closePath();
                ctx.fill();
                if (ctx.lineWidth > 0) ctx.stroke();
            } else if (layer.shape === 'line') {
                ctx.beginPath();
                ctx.moveTo(layer.x, layer.y);
                ctx.lineTo(layer.x + layer.w, layer.y + layer.h);
                ctx.lineWidth = Math.max(2, Number(layer.strokeWidth) || 4);
                ctx.strokeStyle = layer.fill || layer.stroke || '#7c3aed';
                ctx.stroke();
            }
        } else if (layer.type === 'text') {
            const weight = layer.bold ? '700 ' : '';
            ctx.font = `${weight}${layer.fontSize || 28}px ${layer.fontFamily || 'sans-serif'}`;
            ctx.fillStyle = layer.color || '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(layer.text || '', layer.x, layer.y);
        }

        ctx.restore();
    }

    if (includeOverlay && state.cropMode) {
        const { x, y, w, h } = normalizeRect(state.cropRect);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(0, 0, targetCanvas.width, y);
        ctx.fillRect(0, y + h, targetCanvas.width, targetCanvas.height - (y + h));
        ctx.fillRect(0, y, x, h);
        ctx.fillRect(x + w, y, targetCanvas.width - (x + w), h);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
    }
}

function normalizeRect(r) {
    const x = r.w < 0 ? r.x + r.w : r.x;
    const y = r.h < 0 ? r.y + r.h : r.y;
    return {
        x: Math.max(0, Math.round(x)),
        y: Math.max(0, Math.round(y)),
        w: Math.max(10, Math.round(Math.abs(r.w))),
        h: Math.max(10, Math.round(Math.abs(r.h)))
    };
}

let repaintPending = false;
function scheduleCanvasPaint() {
    if (repaintPending) return;
    repaintPending = true;
    requestAnimationFrame(async () => {
        repaintPending = false;
        const canvas = document.querySelector('.ie-canvas');
        if (!canvas) return;
        await compositeToCanvas(canvas, true);
        canvas.style.width = `${Math.round(state.doc.width * state.zoom)}px`;
        canvas.style.height = `${Math.round(state.doc.height * state.zoom)}px`;
    });
}

function applyCrop() {
    const r = normalizeRect(state.cropRect);
    const nx = Math.min(r.x, state.doc.width - 10);
    const ny = Math.min(r.y, state.doc.height - 10);
    const nw = Math.min(r.w, state.doc.width - nx);
    const nh = Math.min(r.h, state.doc.height - ny);
    if (nw < 10 || nh < 10) return;

    pushUndo();
    state.doc.width = nw;
    state.doc.height = nh;
    for (const l of state.doc.layers) {
        l.x -= nx;
        l.y -= ny;
    }
    state.cropMode = false;
    setStatus(`Imagem recortada para ${nw}×${nh} px.`);
    render();
}

function openResizeModal() {
    const wIn = el('input', { type: 'number', class: 'ie-input', value: String(state.doc.width), min: '32', max: '4000' });
    const hIn = el('input', { type: 'number', class: 'ie-input', value: String(state.doc.height), min: '32', max: '4000' });
    const lockIn = el('input', { type: 'checkbox' });
    lockIn.checked = true;
    const ratio = state.doc.width / Math.max(1, state.doc.height);

    wIn.addEventListener('input', () => {
        if (lockIn.checked && Number(wIn.value) > 0) {
            hIn.value = String(Math.max(32, Math.round(Number(wIn.value) / ratio)));
        }
    });
    hIn.addEventListener('input', () => {
        if (lockIn.checked && Number(hIn.value) > 0) {
            wIn.value = String(Math.max(32, Math.round(Number(hIn.value) * ratio)));
        }
    });

    const close = () => back.remove();
    const applyBtn = el('button', { type: 'button', class: 'ie-btn ie-btn-primary', text: 'Aplicar redimensionamento' });
    applyBtn.addEventListener('click', () => {
        const nw = Math.max(32, Math.min(4000, Number(wIn.value) || state.doc.width));
        const nh = Math.max(32, Math.min(4000, Number(hIn.value) || state.doc.height));
        pushUndo();
        const sx = nw / state.doc.width;
        const sy = nh / state.doc.height;
        state.doc.width = nw;
        state.doc.height = nh;
        for (const l of state.doc.layers) {
            l.x *= sx;
            l.y *= sy;
            if (typeof l.w === 'number') l.w *= sx;
            if (typeof l.h === 'number') l.h *= sy;
            if (typeof l.fontSize === 'number') l.fontSize = Math.max(8, Math.round(l.fontSize * ((sx + sy) / 2)));
        }
        close();
        setStatus(`Redimensionado para ${nw}×${nh} px.`);
        render();
    });

    const cancelBtn = el('button', { type: 'button', class: 'ie-btn', text: 'Cancelar' });
    cancelBtn.addEventListener('click', close);

    const modal = el('div', { class: 'ie-modal' }, [
        el('div', { class: 'ie-modal-head' }, [el('h3', { text: 'Redimensionar tela' }), cancelBtn]),
        el('div', { class: 'ie-row-2' }, [
            el('div', { class: 'ie-slider-row' }, [el('span', { text: 'Largura (px)' }), wIn]),
            el('div', { class: 'ie-slider-row' }, [el('span', { text: 'Altura (px)' }), hIn])
        ]),
        el('label', { class: 'ie-check-row' }, [lockIn, el('span', { text: 'Manter proporção original' })]),
        el('div', { class: 'ie-group' }, [applyBtn])
    ]);
    const back = el('div', { class: 'ie-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
}

async function openExportModal() {
    const off = document.createElement('canvas');
    await compositeToCanvas(off, false);

    const formats = [
        { mime: 'image/png', ext: 'png', label: 'PNG (sem perdas)' },
        { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG' }
    ];
    const webpProbe = off.toDataURL('image/webp');
    if (webpProbe.startsWith('data:image/webp')) {
        formats.push({ mime: 'image/webp', ext: 'webp', label: 'WebP' });
    }

    let chosen = formats[0];
    let quality = 0.92;

    const previewImg = el('img', { class: 'ie-preview-img', alt: 'Pré-visualização' });
    const metaInfo = el('div', { class: 'ie-slider-head' });

    const fmtSel = el('select', { class: 'ie-select' }, formats.map((f, i) => el('option', { value: String(i), text: f.label })));
    const qRange = el('input', { type: 'range', class: 'ie-range', min: '0.3', max: '1', step: '0.02', value: String(quality) });
    const nameIn = el('input', { type: 'text', class: 'ie-input', value: 'imagem-editada' });

    const refreshPreview = () => {
        const dataUrl = off.toDataURL(chosen.mime, quality);
        previewImg.src = dataUrl;
        const approxKb = Math.round((dataUrl.length * 0.75) / 1024);
        metaInfo.replaceChildren(
            el('span', { text: `${off.width}×${off.height} px • ${chosen.ext.toUpperCase()}` }),
            el('span', { text: `~${approxKb} KB` })
        );
        qRange.disabled = chosen.mime === 'image/png';
    };

    fmtSel.addEventListener('change', () => {
        chosen = formats[Number(fmtSel.value)] || formats[0];
        refreshPreview();
    });
    qRange.addEventListener('input', () => {
        quality = Number(qRange.value);
        refreshPreview();
    });
    refreshPreview();

    const close = () => back.remove();
    const downloadBtn = el('button', { type: 'button', class: 'ie-btn ie-btn-export', text: 'Baixar imagem' });
    downloadBtn.addEventListener('click', async () => {
        const dataUrl = off.toDataURL(chosen.mime, quality);
        const baseName = (nameIn.value.trim() || 'imagem-editada').replace(/\.[a-z0-9]+$/i, '');
        try {
            await window.pluggeding.files.downloadImage(`${baseName}.${chosen.ext}`, dataUrl);
            setStatus(`Exportado como ${baseName}.${chosen.ext}`);
            close();
        } catch (err) {
            setStatus(err?.message || 'Erro ao exportar imagem.', true);
        }
    });

    const cancelBtn = el('button', { type: 'button', class: 'ie-btn', text: 'Fechar' });
    cancelBtn.addEventListener('click', close);

    const modal = el('div', { class: 'ie-modal' }, [
        el('div', { class: 'ie-modal-head' }, [el('h3', { text: 'Pré-visualizar e exportar' }), cancelBtn]),
        previewImg,
        metaInfo,
        el('div', { class: 'ie-row-2' }, [
            el('div', { class: 'ie-slider-row' }, [el('span', { text: 'Nome do arquivo' }), nameIn]),
            el('div', { class: 'ie-slider-row' }, [el('span', { text: 'Formato' }), fmtSel])
        ]),
        el('div', { class: 'ie-slider-row' }, [
            el('div', { class: 'ie-slider-head' }, [el('span', { text: 'Qualidade (JPEG/WebP)' })]),
            qRange
        ]),
        el('div', { class: 'ie-group' }, [downloadBtn])
    ]);
    const back = el('div', { class: 'ie-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
}

function sliderControl(label, min, max, step, value, onInput) {
    const valNode = el('span', { text: String(value) });
    const range = el('input', { type: 'range', class: 'ie-range', min: String(min), max: String(max), step: String(step), value: String(value) });
    range.addEventListener('input', () => {
        valNode.textContent = range.value;
        onInput(Number(range.value));
    });
    return el('div', { class: 'ie-slider-row' }, [
        el('div', { class: 'ie-slider-head' }, [el('span', { text: label }), valNode]),
        range
    ]);
}

function renderPropertiesPanel(layer) {
    if (!layer) {
        return el('div', { class: 'ie-sec' }, [
            el('h4', { text: 'Propriedades' }),
            el('span', { text: 'Selecione uma camada ou adicione texto, forma ou imagem.' })
        ]);
    }

    const items = [
        el('h4', { text: `Propriedades • ${layer.name}` }),
        sliderControl('Opacidade', 0.1, 1, 0.05, Number(layer.opacity ?? 1).toFixed(2), (v) => {
            layer.opacity = v;
            scheduleCanvasPaint();
        })
    ];

    if (layer.type === 'image') {
        items.push(
            sliderControl('Brilho', -100, 100, 2, layer.brightness || 0, (v) => { layer.brightness = v; scheduleCanvasPaint(); }),
            sliderControl('Contraste', -100, 100, 2, layer.contrast || 0, (v) => { layer.contrast = v; scheduleCanvasPaint(); }),
            sliderControl('Saturação', -100, 100, 2, layer.saturation || 0, (v) => { layer.saturation = v; scheduleCanvasPaint(); }),
            sliderControl('Exposição', -100, 100, 2, layer.exposure || 0, (v) => { layer.exposure = v; scheduleCanvasPaint(); }),
            el('h4', { text: 'Filtros visuais' }),
            el('div', { class: 'ie-filter-grid' }, FILTERS.map(f => {
                const b = el('button', {
                    type: 'button',
                    class: `ie-btn ie-btn-sm${layer.filter === f.id ? ' ie-btn-active' : ''}`,
                    text: f.label
                });
                b.addEventListener('click', () => {
                    pushUndo();
                    layer.filter = f.id;
                    render();
                });
                return b;
            }))
        );
    } else if (layer.type === 'text') {
        const txtIn = el('input', { type: 'text', class: 'ie-input', value: layer.text || '' });
        txtIn.addEventListener('input', () => {
            layer.text = txtIn.value;
            layer.name = txtIn.value.slice(0, 18) || 'Texto';
            scheduleCanvasPaint();
        });
        const fontSel = el('select', { class: 'ie-select' }, FONTS.map(f => {
            const opt = el('option', { value: f, text: f.split(',')[0] });
            if (layer.fontFamily === f) opt.selected = true;
            return opt;
        }));
        fontSel.addEventListener('change', () => { layer.fontFamily = fontSel.value; scheduleCanvasPaint(); });

        const colorIn = el('input', { type: 'color', class: 'ie-input', value: layer.color || '#ffffff' });
        colorIn.style.height = '34px';
        colorIn.addEventListener('input', () => { layer.color = colorIn.value; scheduleCanvasPaint(); });

        const boldBtn = el('button', {
            type: 'button',
            class: `ie-btn ie-btn-sm${layer.bold ? ' ie-btn-active' : ''}`,
            text: 'Negrito'
        });
        boldBtn.addEventListener('click', () => { layer.bold = !layer.bold; render(); });

        items.push(
            txtIn,
            fontSel,
            sliderControl('Tamanho da fonte', 12, 140, 2, layer.fontSize || 28, (v) => { layer.fontSize = v; scheduleCanvasPaint(); }),
            el('div', { class: 'ie-row-2' }, [colorIn, boldBtn])
        );
    } else if (layer.type === 'shape') {
        const fillIn = el('input', { type: 'color', class: 'ie-input', value: layer.fill || '#7c3aed' });
        const strokeIn = el('input', { type: 'color', class: 'ie-input', value: layer.stroke || '#ffffff' });
        fillIn.style.height = '34px';
        strokeIn.style.height = '34px';
        fillIn.addEventListener('input', () => { layer.fill = fillIn.value; scheduleCanvasPaint(); });
        strokeIn.addEventListener('input', () => { layer.stroke = strokeIn.value; scheduleCanvasPaint(); });

        items.push(
            el('div', { class: 'ie-row-2' }, [
                el('div', { class: 'ie-slider-row' }, [el('span', { text: 'Preenchimento' }), fillIn]),
                el('div', { class: 'ie-slider-row' }, [el('span', { text: 'Borda' }), strokeIn])
            ]),
            sliderControl('Largura', 20, 1200, 4, Math.round(layer.w || 160), (v) => { layer.w = v; scheduleCanvasPaint(); }),
            sliderControl('Altura', 20, 1200, 4, Math.round(layer.h || 120), (v) => { layer.h = v; scheduleCanvasPaint(); }),
            sliderControl('Espessura da borda', 0, 24, 1, layer.strokeWidth || 0, (v) => { layer.strokeWidth = v; scheduleCanvasPaint(); })
        );
    }

    return el('div', { class: 'ie-sec' }, items);
}

function render() {
    const root = getRoot();
    if (!state.selectedLayerId && state.doc.layers.length) {
        state.selectedLayerId = state.doc.layers[state.doc.layers.length - 1].id;
    }
    const selectedLayer = state.doc.layers.find(l => l.id === state.selectedLayerId) || null;

    const importBtn = el('button', { type: 'button', class: 'ie-btn ie-btn-primary', text: 'Importar imagem' });
    importBtn.addEventListener('click', async () => {
        try {
            const file = await window.pluggeding.files.pickImage();
            if (!file) return;
            const img = await loadHtmlImage(file.dataUrl);
            pushUndo();
            state.doc.width = Math.min(1800, img.naturalWidth || 800);
            state.doc.height = Math.min(1800, img.naturalHeight || 600);
            const layer = {
                id: uid(),
                type: 'image',
                name: file.name || 'Imagem',
                visible: true,
                opacity: 1,
                src: file.dataUrl,
                x: 0,
                y: 0,
                w: state.doc.width,
                h: state.doc.height,
                brightness: 0,
                contrast: 0,
                saturation: 0,
                exposure: 0,
                filter: 'none'
            };
            state.doc.layers = [layer];
            state.selectedLayerId = layer.id;
            state.zoom = Math.min(1, Math.max(0.3, Number((560 / Math.max(state.doc.width, state.doc.height)).toFixed(2))));
            setStatus(`Imagem "${file.name}" carregada (${state.doc.width}×${state.doc.height} px).`);
            render();
        } catch (err) {
            setStatus(err?.message || 'Erro ao importar imagem.', true);
        }
    });

    const undoBtn = el('button', { type: 'button', class: 'ie-btn', text: '↶ Desfazer' });
    undoBtn.disabled = state.undoStack.length === 0;
    undoBtn.addEventListener('click', () => {
        if (!state.undoStack.length) return;
        state.redoStack.push(cloneDoc(state.doc));
        state.doc = state.undoStack.pop();
        render();
    });

    const redoBtn = el('button', { type: 'button', class: 'ie-btn', text: '↷ Refazer' });
    redoBtn.disabled = state.redoStack.length === 0;
    redoBtn.addEventListener('click', () => {
        if (!state.redoStack.length) return;
        state.undoStack.push(cloneDoc(state.doc));
        state.doc = state.redoStack.pop();
        render();
    });

    const cropBtn = el('button', {
        type: 'button',
        class: `ie-btn${state.cropMode ? ' ie-btn-active' : ''}`,
        text: state.cropMode ? 'Cancelar recorte' : 'Recortar'
    });
    cropBtn.addEventListener('click', () => {
        state.cropMode = !state.cropMode;
        if (state.cropMode) {
            state.cropRect = {
                x: Math.round(state.doc.width * 0.1),
                y: Math.round(state.doc.height * 0.1),
                w: Math.round(state.doc.width * 0.8),
                h: Math.round(state.doc.height * 0.8)
            };
        }
        render();
    });

    const applyCropBtn = el('button', { type: 'button', class: 'ie-btn ie-btn-primary', text: '✓ Aplicar recorte' });
    applyCropBtn.addEventListener('click', applyCrop);

    const resizeBtn = el('button', { type: 'button', class: 'ie-btn', text: 'Redimensionar' });
    resizeBtn.addEventListener('click', openResizeModal);

    const zoomOutBtn = el('button', { type: 'button', class: 'ie-btn', text: '−' });
    zoomOutBtn.addEventListener('click', () => { state.zoom = Math.max(0.2, Number((state.zoom - 0.15).toFixed(2))); render(); });
    const zoomResetBtn = el('button', { type: 'button', class: 'ie-btn', text: `${Math.round(state.zoom * 100)}%` });
    zoomResetBtn.addEventListener('click', () => { state.zoom = 1; render(); });
    const zoomInBtn = el('button', { type: 'button', class: 'ie-btn', text: '+' });
    zoomInBtn.addEventListener('click', () => { state.zoom = Math.min(2.5, Number((state.zoom + 0.15).toFixed(2))); render(); });

    const saveBtn = el('button', { type: 'button', class: 'ie-btn', text: 'Salvar projeto' });
    saveBtn.addEventListener('click', saveProjectToSdk);

    const exportBtn = el('button', { type: 'button', class: 'ie-btn ie-btn-export', text: 'Exportar' });
    exportBtn.addEventListener('click', openExportModal);

    const topLeft = [importBtn, undoBtn, redoBtn, cropBtn];
    if (state.cropMode) topLeft.push(applyCropBtn);
    topLeft.push(resizeBtn);

    const topbar = el('header', { class: 'ie-topbar' }, [
        el('div', { class: 'ie-group' }, topLeft),
        el('div', { class: 'ie-group' }, [zoomOutBtn, zoomResetBtn, zoomInBtn, saveBtn, exportBtn])
    ]);

    const addTextBtn = el('button', { type: 'button', class: 'ie-btn', text: '+ Adicionar texto' });
    addTextBtn.addEventListener('click', () => {
        pushUndo();
        const l = {
            id: uid(),
            type: 'text',
            name: 'Novo texto',
            visible: true,
            opacity: 1,
            text: 'Seu texto',
            x: Math.round(state.doc.width / 2),
            y: Math.round(state.doc.height / 2),
            fontSize: 34,
            fontFamily: FONTS[0],
            color: '#ffffff',
            bold: true
        };
        state.doc.layers.push(l);
        state.selectedLayerId = l.id;
        render();
    });

    const shapeBtns = SHAPES.map(s => {
        const b = el('button', { type: 'button', class: 'ie-btn ie-btn-sm', text: `+ ${s.label}` });
        b.addEventListener('click', () => {
            pushUndo();
            const l = {
                id: uid(),
                type: 'shape',
                name: s.label,
                visible: true,
                opacity: 0.9,
                shape: s.id,
                x: Math.round(state.doc.width * 0.25),
                y: Math.round(state.doc.height * 0.25),
                w: Math.max(80, Math.round(state.doc.width * 0.3)),
                h: Math.max(60, Math.round(state.doc.height * 0.25)),
                fill: '#7c3aed',
                stroke: '#ffffff',
                strokeWidth: 3
            };
            state.doc.layers.push(l);
            state.selectedLayerId = l.id;
            render();
        });
        return b;
    });

    const bgIn = el('input', { type: 'color', class: 'ie-input', value: state.doc.bgColor === 'transparent' ? '#ffffff' : state.doc.bgColor });
    bgIn.style.height = '32px';
    bgIn.addEventListener('input', () => { state.doc.bgColor = bgIn.value; scheduleCanvasPaint(); });

    const leftSidebar = el('aside', { class: 'ie-sidebar-left' }, [
        el('div', { class: 'ie-sec' }, [
            el('h4', { text: 'Elementos & Texto' }),
            addTextBtn
        ]),
        el('div', { class: 'ie-sec' }, [
            el('h4', { text: 'Formas geométricas' }),
            el('div', { class: 'ie-filter-grid' }, shapeBtns)
        ]),
        el('div', { class: 'ie-sec' }, [
            el('h4', { text: 'Fundo da tela' }),
            bgIn
        ])
    ]);

    const canvas = el('canvas', { class: 'ie-canvas' });
    const getCanvasPos = (e) => {
        const rect = canvas.getBoundingClientRect();
        return {
            x: (e.clientX - rect.left) / state.zoom,
            y: (e.clientY - rect.top) / state.zoom
        };
    };

    canvas.addEventListener('pointerdown', (e) => {
        const pos = getCanvasPos(e);
        if (state.cropMode) {
            state.drag = { mode: 'crop', startX: pos.x, startY: pos.y };
            state.cropRect = { x: pos.x, y: pos.y, w: 10, h: 10 };
            canvas.setPointerCapture?.(e.pointerId);
            return;
        }
        // Hit-test topmost non-image layer or selected layer
        for (let i = state.doc.layers.length - 1; i >= 0; i--) {
            const l = state.doc.layers[i];
            if (!l.visible) continue;
            let hit = false;
            if (l.type === 'text') {
                hit = Math.abs(pos.x - l.x) < 120 && Math.abs(pos.y - l.y) < (l.fontSize || 28);
            } else {
                hit = pos.x >= l.x && pos.x <= l.x + l.w && pos.y >= l.y && pos.y <= l.y + l.h;
            }
            if (hit) {
                pushUndo();
                state.selectedLayerId = l.id;
                state.drag = { mode: 'move', layer: l, startX: pos.x, startY: pos.y, origX: l.x, origY: l.y };
                canvas.setPointerCapture?.(e.pointerId);
                render();
                return;
            }
        }
    });

    canvas.addEventListener('pointermove', (e) => {
        if (!state.drag) return;
        const pos = getCanvasPos(e);
        if (state.drag.mode === 'crop') {
            state.cropRect.w = pos.x - state.drag.startX;
            state.cropRect.h = pos.y - state.drag.startY;
            scheduleCanvasPaint();
        } else if (state.drag.mode === 'move') {
            state.drag.layer.x = Math.round(state.drag.origX + (pos.x - state.drag.startX));
            state.drag.layer.y = Math.round(state.drag.origY + (pos.y - state.drag.startY));
            scheduleCanvasPaint();
        }
    });

    canvas.addEventListener('pointerup', () => { state.drag = null; });

    const stage = el('main', { class: 'ie-stage' }, [canvas]);

    const layersBox = el('div', { class: 'ie-layers-list' });
    for (let i = state.doc.layers.length - 1; i >= 0; i--) {
        const l = state.doc.layers[i];
        const visBtn = el('button', { type: 'button', class: 'ie-btn ie-btn-sm', text: l.visible ? '👁' : '🚫', title: 'Mostrar/ocultar' });
        visBtn.addEventListener('click', (e) => { e.stopPropagation(); l.visible = !l.visible; render(); });

        const upBtn = el('button', { type: 'button', class: 'ie-btn ie-btn-sm', text: '↑', title: 'Subir camada' });
        upBtn.disabled = i === state.doc.layers.length - 1;
        upBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            pushUndo();
            [state.doc.layers[i], state.doc.layers[i + 1]] = [state.doc.layers[i + 1], state.doc.layers[i]];
            render();
        });

        const downBtn = el('button', { type: 'button', class: 'ie-btn ie-btn-sm', text: '↓', title: 'Descer camada' });
        downBtn.disabled = i === 0;
        downBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            pushUndo();
            [state.doc.layers[i], state.doc.layers[i - 1]] = [state.doc.layers[i - 1], state.doc.layers[i]];
            render();
        });

        const delBtn = el('button', { type: 'button', class: 'ie-btn ie-btn-sm ie-btn-danger', text: '✕', title: 'Excluir camada' });
        delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            pushUndo();
            state.doc.layers = state.doc.layers.filter(x => x.id !== l.id);
            if (state.selectedLayerId === l.id) state.selectedLayerId = state.doc.layers[state.doc.layers.length - 1]?.id || null;
            render();
        });

        const row = el('div', { class: `ie-layer-item${state.selectedLayerId === l.id ? ' active' : ''}` }, [
            el('span', { class: 'ie-layer-name', text: l.name }),
            el('div', { class: 'ie-group' }, [visBtn, upBtn, downBtn, delBtn])
        ]);
        row.addEventListener('click', () => { state.selectedLayerId = l.id; render(); });
        layersBox.append(row);
    }

    const rightSidebar = el('aside', { class: 'ie-sidebar-right' }, [
        renderPropertiesPanel(selectedLayer),
        el('div', { class: 'ie-sec' }, [
            el('h4', { text: `Camadas (${state.doc.layers.length})` }),
            layersBox
        ])
    ]);

    const statusBar = el('div', { class: `ie-status${state.statusErr ? ' err' : ''}` }, [
        el('span', { text: state.status }),
        el('span', { text: `${state.doc.width}×${state.doc.height} px` })
    ]);

    root.replaceChildren(el('div', { class: 'ie-app' }, [
        topbar,
        statusBar,
        el('div', { class: 'ie-workspace' }, [leftSidebar, stage, rightSidebar])
    ]));

    scheduleCanvasPaint();
}

let initialized = false;
async function onInit() {
    if (initialized) return;
    initialized = true;
    if (hasStoragePerm()) {
        try {
            const saved = await window.pluggeding.storage.get(STORAGE_KEY);
            if (saved?.doc && Array.isArray(saved.doc.layers)) {
                state.doc = saved.doc;
                setStatus('Projeto restaurado do armazenamento local.');
            }
        } catch {
            // Optional storage fallback silently
        }
    }
    render();
}

document.addEventListener('pluggeding:init', onInit);
if (window.pluggeding?.initialized) onInit();
