const MODES = {
    '4-7-8': [{ label: 'Inspire', sec: 4, cls: 'expand' }, { label: 'Segure', sec: 7, cls: 'hold' }, { label: 'Expire', sec: 8, cls: 'shrink' }],
    '4-4-4-4': [{ label: 'Inspire', sec: 4, cls: 'expand' }, { label: 'Segure', sec: 4, cls: 'hold' }, { label: 'Expire', sec: 4, cls: 'shrink' }, { label: 'Pausa', sec: 4, cls: 'shrink' }],
    '5-5': [{ label: 'Inspire', sec: 5, cls: 'expand' }, { label: 'Expire', sec: 5, cls: 'shrink' }]
};

const state = { mode: '4-7-8', running: false, step: 0, left: 4, cycles: 0, timer: null };

const root = document.createElement('div');
root.className = 'pg-app';

const select = document.createElement('select');
select.className = 'pg-select';
for (const [key, label] of [['4-7-8', 'Relaxante (4-7-8)'], ['4-4-4-4', 'Respiração Caixa (4-4-4-4)'], ['5-5', 'Coerência (5-5)']]) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = label;
    select.append(opt);
}

const stage = document.createElement('div');
stage.className = 'pg-stage';
const orb = document.createElement('div');
orb.className = 'pg-orb';
const phaseEl = document.createElement('div');
phaseEl.className = 'pg-phase';
const secEl = document.createElement('div');
secEl.className = 'pg-sec';
orb.append(phaseEl, secEl);
stage.append(orb);

const cyclesEl = document.createElement('div');
cyclesEl.className = 'pg-cycles';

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

function render() {
    const steps = MODES[state.mode];
    const current = steps[state.step];
    orb.className = `pg-orb ${state.running ? current.cls : ''}`.trim();
    phaseEl.textContent = state.running ? current.label : 'Pronto';
    secEl.textContent = `${state.left}s`;
    cyclesEl.textContent = `Ciclos concluídos: ${state.cycles}`;
    toggleBtn.textContent = state.running ? 'Pausar' : 'Iniciar';
}

function tick() {
    if (!state.running) return;
    if (state.left > 1) {
        state.left -= 1;
    } else {
        const steps = MODES[state.mode];
        state.step = (state.step + 1) % steps.length;
        if (state.step === 0) state.cycles += 1;
        state.left = steps[state.step].sec;
    }
    render();
}

function reset() {
    state.running = false;
    clearInterval(state.timer);
    state.step = 0;
    state.left = MODES[state.mode][0].sec;
    render();
}

toggleBtn.addEventListener('click', () => {
    state.running = !state.running;
    clearInterval(state.timer);
    if (state.running) state.timer = setInterval(tick, 1000);
    render();
});

resetBtn.addEventListener('click', () => {
    state.cycles = 0;
    reset();
});

select.addEventListener('change', () => {
    state.mode = select.value;
    state.cycles = 0;
    reset();
});

root.append(select, stage, cyclesEl, controls);
document.body.append(root);
reset();
