const MODES = {
    focus: { label: 'Foco (25m)', title: 'Hora de focar', sec: 25 * 60 },
    short: { label: 'Pausa (5m)', title: 'Pausa curta', sec: 5 * 60 },
    long: { label: 'Longa (15m)', title: 'Pausa longa', sec: 15 * 60 }
};

const state = { mode: 'focus', left: MODES.focus.sec, running: false, completed: 0, timer: null };

function chime() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = 660;
        gain.gain.value = 0.14;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        setTimeout(() => { osc.stop(); ctx.close(); }, 300);
    } catch (_) { /* ignore */ }
}

const root = document.createElement('div');
root.className = 'pg-app';

const tabs = document.createElement('div');
tabs.className = 'pg-tabs';
const tabBtns = Object.entries(MODES).map(([key, cfg]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pg-tab';
    btn.textContent = cfg.label;
    btn.addEventListener('click', () => switchMode(key));
    tabs.append(btn);
    return { key, btn };
});

const card = document.createElement('div');
card.className = 'pg-clock-card';
const timeEl = document.createElement('div');
timeEl.className = 'pg-time';
const modeEl = document.createElement('div');
modeEl.className = 'pg-mode-label';
card.append(timeEl, modeEl);

const controls = document.createElement('div');
controls.className = 'pg-controls';
const toggleBtn = document.createElement('button');
toggleBtn.type = 'button';
toggleBtn.className = 'pg-btn pg-btn-primary';
const resetBtn = document.createElement('button');
resetBtn.type = 'button';
resetBtn.className = 'pg-btn';
resetBtn.textContent = 'Reiniciar';
controls.append(toggleBtn, resetBtn);

const sessionsEl = document.createElement('div');
sessionsEl.className = 'pg-sessions';

function fmt(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
}

function switchMode(key) {
    state.running = false;
    clearInterval(state.timer);
    state.mode = key;
    state.left = MODES[key].sec;
    render();
}

function render() {
    tabBtns.forEach(({ key, btn }) => btn.classList.toggle('active', key === state.mode));
    card.classList.toggle('break', state.mode !== 'focus');
    timeEl.textContent = fmt(state.left);
    modeEl.textContent = MODES[state.mode].title;
    toggleBtn.textContent = state.running ? 'Pausar' : 'Iniciar';
    sessionsEl.textContent = `Sessões de foco concluídas: ${state.completed}`;
}

toggleBtn.addEventListener('click', () => {
    if (state.left <= 0) state.left = MODES[state.mode].sec;
    state.running = !state.running;
    clearInterval(state.timer);
    if (state.running) {
        state.timer = setInterval(() => {
            if (state.left > 1) {
                state.left -= 1;
            } else {
                state.left = 0;
                state.running = false;
                clearInterval(state.timer);
                if (state.mode === 'focus') state.completed += 1;
                chime();
            }
            render();
        }, 1000);
    }
    render();
});

resetBtn.addEventListener('click', () => switchMode(state.mode));

root.append(tabs, card, controls, sessionsEl);
document.body.append(root);
render();
