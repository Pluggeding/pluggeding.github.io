function copyText(text) {
    if (navigator.clipboard?.writeText) {
        return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); } finally { ta.remove(); }
}

const root = document.createElement('div');
root.className = 'pg-app';

const toolbar = document.createElement('div');
toolbar.className = 'pg-toolbar';
const titleInput = document.createElement('input');
titleInput.type = 'text';
titleInput.className = 'pg-title';
titleInput.placeholder = 'Título da nota...';
titleInput.value = 'Anotações rápidas';

const copyBtn = document.createElement('button');
copyBtn.type = 'button';
copyBtn.className = 'pg-btn pg-btn-primary';
copyBtn.textContent = 'Copiar';

const clearBtn = document.createElement('button');
clearBtn.type = 'button';
clearBtn.className = 'pg-btn';
clearBtn.textContent = 'Limpar';

toolbar.append(titleInput, copyBtn, clearBtn);

const editor = document.createElement('textarea');
editor.className = 'pg-editor';
editor.placeholder = 'Escreva suas anotações aqui...';

const stats = document.createElement('div');
stats.className = 'pg-stats';
const countsEl = document.createElement('span');
const feedbackEl = document.createElement('span');
stats.append(countsEl, feedbackEl);

function updateStats() {
    const text = editor.value;
    const chars = text.length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const lines = text ? text.split('\n').length : 0;
    countsEl.textContent = `${words} palavras · ${chars} caracteres · ${lines} linhas`;
}

copyBtn.addEventListener('click', async () => {
    const full = titleInput.value.trim() ? `${titleInput.value.trim()}\n\n${editor.value}` : editor.value;
    await copyText(full);
    feedbackEl.textContent = 'Copiado!';
    setTimeout(() => { feedbackEl.textContent = ''; }, 1800);
});

clearBtn.addEventListener('click', () => {
    editor.value = '';
    updateStats();
    editor.focus();
});

editor.addEventListener('input', updateStats);

root.append(toolbar, editor, stats);
document.body.append(root);
updateStats();
