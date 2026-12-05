const STORAGE_KEY = 'foco_v1';

const MODE_LABELS = {
    focus: 'Foco',
    short: 'Pausa curta',
    long: 'Pausa longa'
};

function todayISO(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function defaultData() {
    return {
        settings: {
            focusMin: 25,
            shortMin: 5,
            longMin: 15,
            cyclesBeforeLong: 4,
            soundEnabled: true,
            autoSwitch: true
        },
        history: []
    };
}

const state = {
    tab: 'timer', // 'timer' | 'stats' | 'settings'
    mode: 'focus',
    running: false,
    paused: false,
    remainingSec: 25 * 60,
    totalSec: 25 * 60,
    startedElapsedSec: 0,
    lastTickMs: null,
    completedFocusCycles: 0,
    sessionLabel: '',
    bannerNotice: '',
    data: defaultData()
};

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

async function persist() {
    await window.pluggeding.storage.set(STORAGE_KEY, state.data);
}

function modeDurationSec(mode) {
    const s = state.data.settings;
    if (mode === 'short') return Math.max(1, Number(s.shortMin) || 5) * 60;
    if (mode === 'long') return Math.max(1, Number(s.longMin) || 15) * 60;
    return Math.max(1, Number(s.focusMin) || 25) * 60;
}

function formatMMSS(sec) {
    const safe = Math.max(0, Math.ceil(sec));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatMinutesPretty(min) {
    const m = Math.round(min);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem ? `${h}h ${rem}m` : `${h}h`;
}

function playBell() {
    if (!state.data.settings.soundEnabled) return;
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const now = ctx.currentTime;
        [0, 0.22].forEach((offset, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = idx === 0 ? 660 : 880;
            gain.gain.setValueAtTime(0.001, now + offset);
            gain.gain.exponentialRampToValueAtTime(0.18, now + offset + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.35);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + offset);
            osc.stop(now + offset + 0.36);
        });
    } catch {
        // AudioContext may be blocked until user gesture
    }
}

function notifyCompletion(title, body) {
    state.bannerNotice = `${title} — ${body}`;
    try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(title, { body });
        }
    } catch {
        // Ignore inside sandboxed contexts where Notification throws
    }
}

function selectMode(mode, reset = true) {
    state.mode = mode;
    if (reset) {
        state.running = false;
        state.paused = false;
        state.lastTickMs = null;
        state.totalSec = modeDurationSec(mode);
        state.remainingSec = state.totalSec;
        state.startedElapsedSec = 0;
    }
}

async function recordSession(elapsedSec, completed) {
    const minutes = Math.max(1, Math.round(elapsedSec / 60));
    if (elapsedSec < 15 && !completed) return false;
    state.data.history.unshift({
        id: uid(),
        date: todayISO(),
        finishedAt: new Date().toISOString(),
        mode: state.mode,
        label: state.sessionLabel.trim() || MODE_LABELS[state.mode],
        seconds: Math.round(elapsedSec),
        minutes,
        completed
    });
    if (state.data.history.length > 300) state.data.history.length = 300;
    await persist();
    return true;
}

async function completeCurrentInterval() {
    const completedMode = state.mode;
    const elapsed = state.totalSec;
    state.running = false;
    state.paused = false;
    state.lastTickMs = null;
    state.remainingSec = 0;

    await recordSession(elapsed, true);
    playBell();

    if (completedMode === 'focus') {
        state.completedFocusCycles += 1;
        const needLong = state.completedFocusCycles % Math.max(1, Number(state.data.settings.cyclesBeforeLong) || 4) === 0;
        const nextMode = needLong ? 'long' : 'short';
        notifyCompletion('Sessão de foco concluída!', `Hora de fazer uma ${MODE_LABELS[nextMode].toLowerCase()}.`);
        if (state.data.settings.autoSwitch) selectMode(nextMode, true);
        else selectMode('focus', true);
    } else {
        notifyCompletion(`${MODE_LABELS[completedMode]} finalizada!`, 'Pronto para iniciar um novo ciclo de foco.');
        if (state.data.settings.autoSwitch) selectMode('focus', true);
        else selectMode(completedMode, true);
    }
    render();
}

function tickTimer() {
    if (!state.running || state.paused || state.lastTickMs === null) return;
    const now = Date.now();
    const dt = (now - state.lastTickMs) / 1000;
    state.lastTickMs = now;
    state.remainingSec = Math.max(0, state.remainingSec - dt);
    state.startedElapsedSec += dt;

    if (state.remainingSec <= 0) {
        completeCurrentInterval();
        return;
    }

    const timeNode = document.querySelector('.fp-time-display');
    const ringFg = document.querySelector('.fp-ring-fg');
    if (timeNode) timeNode.textContent = formatMMSS(state.remainingSec);
    if (ringFg) {
        const circumference = 2 * Math.PI * 96;
        const pct = state.totalSec > 0 ? (state.totalSec - state.remainingSec) / state.totalSec : 0;
        ringFg.style.strokeDashoffset = String(circumference * (1 - pct));
    }
}

function statsSummary() {
    const today = todayISO();
    const now = new Date();
    const dayKeys = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        dayKeys.push({
            iso: todayISO(d),
            label: d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')
        });
    }
    const weekStart = dayKeys[0].iso;

    let todaySec = 0;
    let todaySessions = 0;
    let weekSec = 0;
    let weekSessions = 0;
    const byDay = new Map(dayKeys.map(k => [k.iso, 0]));

    for (const h of state.data.history) {
        if (h.mode !== 'focus') continue;
        const sec = Number(h.seconds) || (Number(h.minutes) || 0) * 60;
        if (h.date === today) {
            todaySec += sec;
            todaySessions += 1;
        }
        if (h.date >= weekStart) {
            weekSec += sec;
            weekSessions += 1;
            byDay.set(h.date, (byDay.get(h.date) || 0) + sec / 60);
        }
    }

    return {
        todayMinutes: Math.round(todaySec / 60),
        todaySessions,
        weekMinutes: Math.round(weekSec / 60),
        weekSessions,
        days: dayKeys.map(d => ({ ...d, minutes: Math.round(byDay.get(d.iso) || 0) }))
    };
}

function renderTimerTab() {
    const isBreak = state.mode !== 'focus';
    const modeRow = el('div', { class: 'fp-modes' }, ['focus', 'short', 'long'].map(m => {
        const b = el('button', {
            type: 'button',
            class: `fp-mode-btn${state.mode === m ? ` active${m !== 'focus' ? ' break' : ''}` : ''}`,
            text: MODE_LABELS[m]
        });
        b.addEventListener('click', () => {
            selectMode(m, true);
            render();
        });
        return b;
    }));

    const radius = 96;
    const circumference = 2 * Math.PI * radius;
    const progress = state.totalSec > 0 ? Math.min(1, Math.max(0, (state.totalSec - state.remainingSec) / state.totalSec)) : 0;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 220 220');
    svg.setAttribute('class', 'fp-ring-svg');

    const bgCircle = document.createElementNS(svgNS, 'circle');
    bgCircle.setAttribute('cx', '110');
    bgCircle.setAttribute('cy', '110');
    bgCircle.setAttribute('r', String(radius));
    bgCircle.setAttribute('class', 'fp-ring-bg');

    const fgCircle = document.createElementNS(svgNS, 'circle');
    fgCircle.setAttribute('cx', '110');
    fgCircle.setAttribute('cy', '110');
    fgCircle.setAttribute('r', String(radius));
    fgCircle.setAttribute('class', `fp-ring-fg${isBreak ? ' break' : ''}`);
    fgCircle.style.strokeDasharray = String(circumference);
    fgCircle.style.strokeDashoffset = String(circumference * (1 - progress));
    svg.append(bgCircle, fgCircle);

    const ring = el('div', { class: 'fp-ring-wrap' }, [
        svg,
        el('div', { class: 'fp-ring-center' }, [
            el('div', { class: 'fp-time-display', text: formatMMSS(state.remainingSec) }),
            el('div', {
                class: 'fp-mode-sub',
                text: `${MODE_LABELS[state.mode]} • Ciclo ${(state.completedFocusCycles % state.data.settings.cyclesBeforeLong) + 1}/${state.data.settings.cyclesBeforeLong}`
            })
        ])
    ]);

    const labelIn = el('input', {
        type: 'text',
        class: 'fp-input fp-session-label',
        value: state.sessionLabel,
        placeholder: 'No que você está trabalhando agora? (opcional)'
    });
    labelIn.addEventListener('input', () => { state.sessionLabel = labelIn.value; });

    const controls = el('div', { class: 'fp-controls' });
    if (!state.running) {
        const startBtn = el('button', {
            type: 'button',
            class: `fp-btn fp-btn-primary${isBreak ? ' break' : ''}`,
            text: 'Iniciar sessão'
        });
        startBtn.addEventListener('click', () => {
            state.bannerNotice = '';
            state.running = true;
            state.paused = false;
            state.lastTickMs = Date.now();
            render();
        });
        controls.append(startBtn);
    } else if (!state.paused) {
        const pauseBtn = el('button', {
            type: 'button',
            class: `fp-btn fp-btn-primary${isBreak ? ' break' : ''}`,
            text: 'Pausar'
        });
        pauseBtn.addEventListener('click', () => {
            tickTimer();
            state.paused = true;
            state.lastTickMs = null;
            render();
        });
        controls.append(pauseBtn);
    } else {
        const resumeBtn = el('button', {
            type: 'button',
            class: `fp-btn fp-btn-primary${isBreak ? ' break' : ''}`,
            text: 'Continuar'
        });
        resumeBtn.addEventListener('click', () => {
            state.paused = false;
            state.lastTickMs = Date.now();
            render();
        });
        controls.append(resumeBtn);
    }

    if (state.running || state.startedElapsedSec > 0) {
        const finishBtn = el('button', { type: 'button', class: 'fp-btn fp-btn-danger', text: 'Encerrar sessão' });
        finishBtn.addEventListener('click', async () => {
            const elapsed = state.startedElapsedSec;
            const logged = await recordSession(elapsed, false);
            selectMode(state.mode, true);
            state.bannerNotice = logged
                ? 'Sessão encerrada e tempo dedicado registrado no histórico.'
                : 'Sessão encerrada (menos de 15s não foram contabilizados).';
            render();
        });
        controls.append(finishBtn);
    }

    const summary = statsSummary();
    const quickKpis = el('div', { class: 'fp-kpis' }, [
        el('div', { class: 'fp-kpi' }, [
            el('div', { class: 'fp-kpi-label', text: 'Foco hoje' }),
            el('div', { class: 'fp-kpi-value', text: formatMinutesPretty(summary.todayMinutes) })
        ]),
        el('div', { class: 'fp-kpi' }, [
            el('div', { class: 'fp-kpi-label', text: 'Sessões hoje' }),
            el('div', { class: 'fp-kpi-value', text: String(summary.todaySessions) })
        ]),
        el('div', { class: 'fp-kpi' }, [
            el('div', { class: 'fp-kpi-label', text: 'Foco na semana' }),
            el('div', { class: 'fp-kpi-value', text: formatMinutesPretty(summary.weekMinutes) })
        ])
    ]);

    return [
        el('section', { class: 'fp-card fp-timer-card' }, [modeRow, ring, labelIn, controls]),
        quickKpis
    ];
}

function renderStatsTab() {
    const summary = statsSummary();
    const maxMin = Math.max(25, ...summary.days.map(d => d.minutes));

    const bars = el('div', { class: 'fp-bars' }, summary.days.map(d => {
        const pct = Math.round((d.minutes / maxMin) * 100);
        const fill = el('div', { class: 'fp-bar-fill' });
        fill.style.height = `${pct}%`;
        return el('div', { class: 'fp-bar-col' }, [
            el('div', { class: 'fp-bar-val', text: d.minutes ? `${d.minutes}m` : '0' }),
            el('div', { class: 'fp-bar-track' }, [fill]),
            el('div', { class: 'fp-bar-lbl', text: d.label })
        ]);
    }));

    const clearBtn = el('button', { type: 'button', class: 'fp-btn fp-btn-sm fp-btn-danger', text: 'Limpar histórico' });
    clearBtn.disabled = state.data.history.length === 0;
    clearBtn.addEventListener('click', async () => {
        state.data.history = [];
        await persist();
        render();
    });

    const histBox = el('div', { class: 'fp-history-list' });
    if (!state.data.history.length) {
        histBox.append(el('div', { class: 'fp-empty', text: 'Nenhuma sessão concluída ainda. Inicie um ciclo de foco!' }));
    } else {
        for (const h of state.data.history.slice(0, 30)) {
            const del = el('button', { type: 'button', class: 'fp-btn fp-btn-sm', text: 'Remover' });
            del.addEventListener('click', async () => {
                state.data.history = state.data.history.filter(x => x.id !== h.id);
                await persist();
                render();
            });
            const dt = new Date(h.finishedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            histBox.append(el('div', { class: 'fp-hist-row' }, [
                el('div', {}, [
                    el('div', { class: 'fp-hist-title', text: h.label || MODE_LABELS[h.mode] }),
                    el('div', { class: 'fp-hist-meta', text: `${MODE_LABELS[h.mode]} • ${h.minutes} min • ${h.completed ? 'Completa' : 'Encerrada'} • ${dt}` })
                ]),
                del
            ]));
        }
    }

    return [
        el('div', { class: 'fp-kpis' }, [
            el('div', { class: 'fp-kpi' }, [
                el('div', { class: 'fp-kpi-label', text: 'Tempo focado hoje' }),
                el('div', { class: 'fp-kpi-value', text: formatMinutesPretty(summary.todayMinutes) })
            ]),
            el('div', { class: 'fp-kpi' }, [
                el('div', { class: 'fp-kpi-label', text: 'Tempo focado (7 dias)' }),
                el('div', { class: 'fp-kpi-value', text: formatMinutesPretty(summary.weekMinutes) })
            ]),
            el('div', { class: 'fp-kpi' }, [
                el('div', { class: 'fp-kpi-label', text: 'Sessões (7 dias)' }),
                el('div', { class: 'fp-kpi-value', text: String(summary.weekSessions) })
            ])
        ]),
        el('section', { class: 'fp-card' }, [
            el('strong', { text: 'Foco nos últimos 7 dias (minutos)' }),
            bars
        ]),
        el('section', { class: 'fp-card' }, [
            el('div', { class: 'fp-header' }, [
                el('strong', { text: `Histórico de sessões (${state.data.history.length})` }),
                clearBtn
            ]),
            histBox
        ])
    ];
}

function renderSettingsTab() {
    const s = state.data.settings;
    const focusIn = el('input', { type: 'number', class: 'fp-input', min: '1', max: '120', value: String(s.focusMin) });
    const shortIn = el('input', { type: 'number', class: 'fp-input', min: '1', max: '60', value: String(s.shortMin) });
    const longIn = el('input', { type: 'number', class: 'fp-input', min: '1', max: '90', value: String(s.longMin) });
    const cyclesIn = el('input', { type: 'number', class: 'fp-input', min: '1', max: '10', value: String(s.cyclesBeforeLong) });

    const soundIn = el('input', { type: 'checkbox' });
    soundIn.checked = Boolean(s.soundEnabled);
    const autoIn = el('input', { type: 'checkbox' });
    autoIn.checked = Boolean(s.autoSwitch);

    const saveBtn = el('button', { type: 'button', class: 'fp-btn fp-btn-primary', text: 'Salvar configurações' });
    saveBtn.addEventListener('click', async () => {
        s.focusMin = Math.min(120, Math.max(1, Number(focusIn.value) || 25));
        s.shortMin = Math.min(60, Math.max(1, Number(shortIn.value) || 5));
        s.longMin = Math.min(90, Math.max(1, Number(longIn.value) || 15));
        s.cyclesBeforeLong = Math.min(10, Math.max(1, Number(cyclesIn.value) || 4));
        s.soundEnabled = soundIn.checked;
        s.autoSwitch = autoIn.checked;
        await persist();
        if (!state.running) selectMode(state.mode, true);
        state.bannerNotice = 'Configurações salvas com sucesso.';
        state.tab = 'timer';
        render();
    });

    return [
        el('section', { class: 'fp-card' }, [
            el('strong', { text: 'Intervalos personalizados' }),
            el('div', { class: 'fp-grid-2' }, [
                el('div', { class: 'fp-field' }, [el('label', { text: 'Foco (minutos)' }), focusIn]),
                el('div', { class: 'fp-field' }, [el('label', { text: 'Pausa curta (minutos)' }), shortIn]),
                el('div', { class: 'fp-field' }, [el('label', { text: 'Pausa longa (minutos)' }), longIn]),
                el('div', { class: 'fp-field' }, [el('label', { text: 'Ciclos até pausa longa' }), cyclesIn])
            ]),
            el('label', { class: 'fp-check-row' }, [soundIn, el('span', { text: 'Alerta sonoro ao concluir intervalo' })]),
            el('label', { class: 'fp-check-row' }, [autoIn, el('span', { text: 'Alternar modo automaticamente após concluir' })]),
            el('div', {}, [saveBtn])
        ])
    ];
}

function render() {
    const root = getRoot();
    const tabs = [
        { id: 'timer', label: 'Temporizador' },
        { id: 'stats', label: 'Histórico & Estatísticas' },
        { id: 'settings', label: 'Configurações' }
    ].map(t => {
        const b = el('button', { type: 'button', class: `fp-tab${state.tab === t.id ? ' active' : ''}`, text: t.label });
        b.addEventListener('click', () => { state.tab = t.id; render(); });
        return b;
    });

    const children = [
        el('header', { class: 'fp-header' }, [el('div', { class: 'fp-tabs' }, tabs)])
    ];

    if (state.bannerNotice) {
        const closeNotice = el('button', { type: 'button', class: 'fp-btn fp-btn-sm', text: 'OK' });
        closeNotice.addEventListener('click', () => { state.bannerNotice = ''; render(); });
        children.push(el('div', { class: 'fp-banner-alert' }, [
            el('span', { text: state.bannerNotice }),
            closeNotice
        ]));
    }

    const body = state.tab === 'timer'
        ? renderTimerTab()
        : state.tab === 'stats'
            ? renderStatsTab()
            : renderSettingsTab();

    children.push(...body);
    root.replaceChildren(el('div', { class: 'fp-app' }, children));
}

let initialized = false;
async function onInit() {
    if (initialized) return;
    initialized = true;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && typeof saved === 'object') {
            state.data = {
                settings: { ...defaultData().settings, ...(saved.settings || {}) },
                history: Array.isArray(saved.history) ? saved.history : []
            };
        } else {
            await persist();
        }
    } catch {
        state.data = defaultData();
    }
    selectMode('focus', true);
    render();
    setInterval(tickTimer, 250);
}

document.addEventListener('pluggeding:init', onInit);
if (window.pluggeding?.initialized) onInit();
