const FILTERS = [
    { id: 'none', label: 'Original', css: 'none' },
    { id: 'bw', label: 'P&B', css: 'grayscale(100%)' },
    { id: 'sepia', label: 'Sépia', css: 'sepia(85%)' },
    { id: 'contrast', label: 'Contraste', css: 'contrast(145%) saturate(110%)' },
    { id: 'bright', label: 'Brilho', css: 'brightness(120%) saturate(115%)' },
    { id: 'invert', label: 'Invertido', css: 'invert(100%)' }
];

const state = {
    granted: [],
    image: null,
    imageName: '',
    filter: FILTERS[0],
    saved: []
};

const root = document.createElement('div');
root.className = 'pg-app';

const permsBox = document.createElement('div');
permsBox.className = 'pg-perms';

const toolbar = document.createElement('div');
toolbar.className = 'pg-toolbar';
const pickBtn = document.createElement('button');
pickBtn.type = 'button';
pickBtn.className = 'pg-btn pg-btn-primary';
pickBtn.textContent = 'Escolher imagem';

const sampleBtn = document.createElement('button');
sampleBtn.type = 'button';
sampleBtn.className = 'pg-btn';
sampleBtn.textContent = 'Usar imagem de exemplo';

toolbar.append(pickBtn, sampleBtn);

const stage = document.createElement('div');
stage.className = 'pg-stage';
const canvas = document.createElement('canvas');
canvas.className = 'pg-canvas';
const emptyStage = document.createElement('div');
emptyStage.className = 'pg-empty-stage';
emptyStage.textContent = 'Escolha uma imagem (PNG, JPEG ou WebP) para aplicar filtros.';
stage.append(canvas, emptyStage);

const filtersGrid = document.createElement('div');
filtersGrid.className = 'pg-filters';
const filterBtns = FILTERS.map(f => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pg-btn';
    btn.textContent = f.label;
    btn.addEventListener('click', () => {
        state.filter = f;
        drawCanvas();
        render();
    });
    filtersGrid.append(btn);
    return { f, btn };
});

const actions = document.createElement('div');
actions.className = 'pg-actions';
const saveBtn = document.createElement('button');
saveBtn.type = 'button';
saveBtn.className = 'pg-btn pg-btn-save';
saveBtn.textContent = 'Salvar no IndexedDB';
const downloadBtn = document.createElement('button');
downloadBtn.type = 'button';
downloadBtn.className = 'pg-btn';
actions.append(saveBtn, downloadBtn);

const feedbackEl = document.createElement('div');
feedbackEl.className = 'pg-feedback';

const savedTitle = document.createElement('div');
savedTitle.className = 'pg-list-title';
const savedGrid = document.createElement('div');
savedGrid.className = 'pg-saved-grid';

function setFeedback(text, isError = false) {
    feedbackEl.textContent = text;
    feedbackEl.classList.toggle('error', isError);
}

function loadImage(dataUrl, name) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            state.image = img;
            state.imageName = name || 'imagem.png';
            drawCanvas();
            render();
            resolve();
        };
        img.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
        img.src = dataUrl;
    });
}

function applyPixelFilter(ctx, w, h, filterId) {
    if (filterId === 'none') return;
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        if (filterId === 'bw') {
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            d[i] = d[i + 1] = d[i + 2] = lum;
        } else if (filterId === 'sepia') {
            const sr = r * 0.393 + g * 0.769 + b * 0.189;
            const sg = r * 0.349 + g * 0.686 + b * 0.168;
            const sb = r * 0.272 + g * 0.534 + b * 0.131;
            d[i] = Math.min(255, r * 0.15 + sr * 0.85);
            d[i + 1] = Math.min(255, g * 0.15 + sg * 0.85);
            d[i + 2] = Math.min(255, b * 0.15 + sb * 0.85);
        } else if (filterId === 'contrast') {
            const factor = 1.45;
            d[i] = Math.max(0, Math.min(255, (r - 128) * factor + 128));
            d[i + 1] = Math.max(0, Math.min(255, (g - 128) * factor + 128));
            d[i + 2] = Math.max(0, Math.min(255, (b - 128) * factor + 128));
        } else if (filterId === 'bright') {
            d[i] = Math.min(255, r * 1.2);
            d[i + 1] = Math.min(255, g * 1.2);
            d[i + 2] = Math.min(255, b * 1.2);
        } else if (filterId === 'invert') {
            d[i] = 255 - r;
            d[i + 1] = 255 - g;
            d[i + 2] = 255 - b;
        }
    }
    ctx.putImageData(imgData, 0, 0);
}

function drawCanvas() {
    if (!state.image) return;
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(state.image.width, state.image.height));
    const w = Math.max(1, Math.round(state.image.width * scale));
    const h = Math.max(1, Math.round(state.image.height * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(state.image, 0, 0, w, h);
    applyPixelFilter(ctx, w, h, state.filter.id);
}

function createSampleImageDataUrl() {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 400;
    const ctx = c.getContext('2d');
    const sky = ctx.createLinearGradient(0, 0, 0, 280);
    sky.addColorStop(0, '#4fc3f7');
    sky.addColorStop(1, '#fff3e0');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 640, 400);
    ctx.fillStyle = '#fbc02d';
    ctx.beginPath();
    ctx.arc(490, 96, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7e57c2';
    ctx.beginPath();
    ctx.moveTo(0, 310);
    ctx.lineTo(180, 150);
    ctx.lineTo(350, 310);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5e35b1';
    ctx.beginPath();
    ctx.moveTo(220, 310);
    ctx.lineTo(420, 130);
    ctx.lineTo(640, 310);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#01875f';
    ctx.fillRect(0, 300, 640, 100);
    return c.toDataURL('image/png');
}

function render() {
    const hasPick = state.granted.includes('files:image');
    const hasStorage = state.granted.includes('storage:local');
    const hasDownload = state.granted.includes('image:download');

    permsBox.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = 'Permissões ativas: ';
    const text = document.createTextNode(
        `files:image (${hasPick ? 'concedida' : 'negada'}) · ` +
        `storage:local (${hasStorage ? 'concedida' : 'negada'}) · ` +
        `image:download (${hasDownload ? 'concedida' : 'não concedida'})`
    );
    permsBox.append(strong, text);

    const hasImg = Boolean(state.image);
    canvas.style.display = hasImg ? 'inline-block' : 'none';
    emptyStage.style.display = hasImg ? 'none' : 'block';

    pickBtn.disabled = !hasPick;
    saveBtn.disabled = !hasImg || !hasStorage;
    downloadBtn.disabled = !hasImg;
    downloadBtn.textContent = hasDownload ? 'Baixar imagem' : 'Baixar (sem permissão)';

    filterBtns.forEach(({ f, btn }) => {
        btn.disabled = !hasImg;
        btn.classList.toggle('active', f.id === state.filter.id);
    });

    savedTitle.textContent = `Imagens salvas no IndexedDB (${state.saved.length})`;
    savedGrid.replaceChildren(...state.saved.map(item => {
        const card = document.createElement('div');
        card.className = 'pg-saved-card';
        const thumb = document.createElement('img');
        thumb.className = 'pg-saved-thumb';
        thumb.src = item.dataUrl;
        thumb.alt = item.name;
        const name = document.createElement('div');
        name.className = 'pg-saved-name';
        name.textContent = item.name;
        const meta = document.createElement('div');
        meta.className = 'pg-saved-meta';
        meta.textContent = `${item.filter} · ${new Date(item.createdAt).toLocaleDateString('pt-BR')}`;

        const cardActions = document.createElement('div');
        cardActions.className = 'pg-saved-actions';
        const dl = document.createElement('button');
        dl.type = 'button';
        dl.className = 'pg-btn';
        dl.textContent = hasDownload ? 'Baixar' : 'Sem perm.';
        dl.addEventListener('click', async () => {
            try {
                await window.pluggeding.files.downloadImage(`efeito-${item.name}`, item.dataUrl);
                setFeedback('Download da imagem iniciado.');
            } catch (error) {
                setFeedback(error.message, true);
            }
        });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'pg-btn';
        del.textContent = 'Excluir';
        del.addEventListener('click', async () => {
            state.saved = state.saved.filter(x => x.id !== item.id);
            await window.pluggeding.storage.set('images', state.saved);
            setFeedback('Imagem removida do IndexedDB.');
            render();
        });
        cardActions.append(dl, del);
        card.append(thumb, name, meta, cardActions);
        return card;
    }));
}

pickBtn.addEventListener('click', async () => {
    try {
        setFeedback('Abrindo seletor de imagem...');
        const picked = await window.pluggeding.files.pickImage();
        if (!picked) {
            setFeedback('Seleção cancelada.');
            return;
        }
        state.filter = FILTERS[0];
        await loadImage(picked.dataUrl, picked.name);
        setFeedback(`Imagem carregada: ${picked.name}`);
    } catch (error) {
        setFeedback(error.message, true);
    }
});

sampleBtn.addEventListener('click', async () => {
    state.filter = FILTERS[0];
    await loadImage(createSampleImageDataUrl(), 'paisagem-exemplo.png');
    setFeedback('Imagem de exemplo carregada.');
});

saveBtn.addEventListener('click', async () => {
    if (!state.image) return;
    try {
        const dataUrl = canvas.toDataURL('image/png');
        const entry = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: state.imageName.replace(/\.[^.]+$/, '') + '.png',
            filter: state.filter.label,
            createdAt: Date.now(),
            dataUrl
        };
        state.saved.unshift(entry);
        await window.pluggeding.storage.set('images', state.saved);
        setFeedback('Imagem modificada salva no IndexedDB.');
        render();
    } catch (error) {
        setFeedback(error.message, true);
    }
});

downloadBtn.addEventListener('click', async () => {
    if (!state.image) return;
    try {
        const dataUrl = canvas.toDataURL('image/png');
        const filename = `${state.imageName.replace(/\.[^.]+$/, '')}-${state.filter.id}.png`;
        await window.pluggeding.files.downloadImage(filename, dataUrl);
        setFeedback('Download iniciado.');
    } catch (error) {
        setFeedback(error.message, true);
    }
});

async function onInit(granted) {
    state.granted = Array.isArray(granted) ? granted : [];
    render();
    try {
        const saved = await window.pluggeding.storage.get('images');
        if (Array.isArray(saved)) {
            state.saved = saved;
            render();
        }
    } catch (error) {
        setFeedback(error.message, true);
    }
}

document.addEventListener('pluggeding:init', event => onInit(event.detail?.granted));
if (window.pluggeding?.initialized) onInit(window.pluggeding.granted);

root.append(permsBox, toolbar, stage, filtersGrid, actions, feedbackEl, savedTitle, savedGrid);
document.body.append(root);
render();
