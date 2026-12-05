const SETS = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    digits: '0123456789',
    symbols: '!@#$%&*?-_=+'
};

const state = { length: 16, upper: true, lower: true, digits: true, symbols: true };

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

function randomIndex(max) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
}

function generatePassword() {
    const active = Object.entries(SETS).filter(([k]) => state[k]).map(([, v]) => v);
    if (!active.length) return '';
    const pool = active.join('');
    const chars = active.map(set => set[randomIndex(set.length)]);
    while (chars.length < state.length) {
        chars.push(pool[randomIndex(pool.length)]);
    }
    for (let i = chars.length - 1; i > 0; i--) {
        const j = randomIndex(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.slice(0, state.length).join('');
}

const root = document.createElement('div');
root.className = 'pg-app';

const output = document.createElement('div');
output.className = 'pg-output-box';

const strength = document.createElement('div');
strength.className = 'pg-strength';

const rangeField = document.createElement('div');
rangeField.className = 'pg-field';
const rangeHeader = document.createElement('div');
rangeHeader.className = 'pg-row-between';
const lenTitle = document.createElement('span');
lenTitle.textContent = 'Comprimento';
const lenVal = document.createElement('span');
rangeHeader.append(lenTitle, lenVal);
const range = document.createElement('input');
range.type = 'range';
range.min = '8';
range.max = '32';
range.value = String(state.length);
range.className = 'pg-range';
rangeField.append(rangeHeader, range);

const opts = document.createElement('div');
opts.className = 'pg-opts';
for (const [key, label] of [['upper', 'Maiúsculas'], ['lower', 'Minúsculas'], ['digits', 'Números'], ['symbols', 'Símbolos']]) {
    const lbl = document.createElement('label');
    lbl.className = 'pg-opt';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state[key];
    cb.addEventListener('change', () => {
        if (!cb.checked && ['upper', 'lower', 'digits', 'symbols'].filter(k => state[k]).length === 1) {
            cb.checked = true;
            return;
        }
        state[key] = cb.checked;
        refresh();
    });
    lbl.append(cb, document.createTextNode(label));
    opts.append(lbl);
}

const actions = document.createElement('div');
actions.className = 'pg-actions';
const genBtn = document.createElement('button');
genBtn.type = 'button';
genBtn.className = 'pg-btn pg-btn-primary';
genBtn.textContent = 'Gerar nova';
const copyBtn = document.createElement('button');
copyBtn.type = 'button';
copyBtn.className = 'pg-btn';
copyBtn.textContent = 'Copiar';
actions.append(genBtn, copyBtn);

function refresh() {
    lenVal.textContent = `${state.length} caracteres`;
    const pwd = generatePassword();
    output.textContent = pwd;
    const activeCount = Object.keys(SETS).filter(k => state[k]).length;
    const score = state.length >= 16 && activeCount >= 3
        ? ['Força: Muito forte', '#01875f']
        : (state.length >= 12 ? ['Força: Boa', '#0288d1'] : ['Força: Moderada', '#ef6c00']);
    strength.textContent = score[0];
    strength.style.color = score[1];
}

range.addEventListener('input', () => {
    state.length = Number(range.value);
    refresh();
});

genBtn.addEventListener('click', refresh);
copyBtn.addEventListener('click', async () => {
    const ok = await copyText(output.textContent);
    copyBtn.textContent = ok ? 'Copiada!' : 'Erro ao copiar';
    setTimeout(() => { copyBtn.textContent = 'Copiar'; }, 1500);
});

root.append(output, strength, rangeField, opts, actions);
document.body.append(root);
refresh();
