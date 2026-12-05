const PRESETS = [
    ['Café coado (4m)', 240],
    ['Ovo mole (6m)', 360],
    ['Macarrão (8m)', 480],
    ['Assado (30m)', 1800]
];

const state = { total: 360, left: 360, running: false, done: false, timer: null };

function beep() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.value = 0.15;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        setTimeout(() => { osc.stop(); ctx.close(); }, 320);
    } catch (_) { /* ignore audio restriction */ }
}

const root = document.createElement('div');
root.className = 'pg-app';

const clock = document.createElement('div');
clock.className = 'pg-clock';

const presets = document.createElement('div');
presets.className = 'pg-presets';
for (const [label, secs] of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pg-btn';
    btn.textContent = label;
    btn.addEventListener('click', () => setDuration(secs));
    presets.append(btn);
}

const custom = document.createElement('div');
custom.className = 'pg-custom';
const minInput = document.createElement('input');
minInput.type = 'number';
minInput.min = '1';
minInput.max = '180';
minInput.value = '6';
minInput.className = 'pg-input';
minInput.setAttribute('aria-label', 'Minutos personalizados');
const setBtn = document.createElement('button');
setBtn.type = 'button';
setBtn.className = 'pg-btn';
setBtn.textContent = 'Definir min';
function applyCustomMinutes() {
    const m = Math.max(1, Math.min(180, Math.round(Number(minInput.value) || 1)));
    minInput.value = String(m);
    setDuration(m * 60);
}
setBtn.addEventListener('click', applyCustomMinutes);
minInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
        e.preventDefault();
        applyCustomMinutes();
    }
});
custom.append(minInput, setBtn);

const controls = document.createElement('div');
controls.className = 'pg-controls';
const toggleBtn = document.createElement('button');
toggleBtn.type = 'button';
toggleBtn.className = 'pg-btn pg-btn-primary';
const resetBtn = document.createElement('button');
resetBtn.type = 'button';
resetBtn.className = 'pg-btn';
resetBtn.textContent = 'Zerar';
controls.append(toggleBtn, resetBtn);

const status = document.createElement('div');
status.className = 'pg-status';

function fmt(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
}

function setDuration(secs) {
    state.running = false;
    state.done = false;
    clearInterval(state.timer);
    state.total = secs;
    state.left = secs;
    render();
}

function render() {
    clock.textContent = fmt(state.left);
    clock.classList.toggle('done', state.done);
    toggleBtn.textContent = state.running ? 'Pausar' : 'Iniciar';
    status.textContent = state.done ? 'Tempo concluído!' : (state.running ? 'Contando...' : 'Selecione ou inicie o timer');
}

toggleBtn.addEventListener('click', () => {
    if (state.left <= 0) state.left = state.total;
    state.done = false;
    state.running = !state.running;
    clearInterval(state.timer);
    if (state.running) {
        state.timer = setInterval(() => {
            if (state.left > 1) {
                state.left -= 1;
            } else {
                state.left = 0;
                state.running = false;
                state.done = true;
                clearInterval(state.timer);
                beep();
            }
            render();
        }, 1000);
    }
    render();
});

resetBtn.addEventListener('click', () => setDuration(state.total));

root.append(clock, presets, custom, controls, status);
document.body.append(root);
render();
