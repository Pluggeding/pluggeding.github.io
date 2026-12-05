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
    const ok = await copyText(full);
    feedbackEl.textContent = ok ? 'Copiado!' : 'Não foi possível copiar.';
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
