/**
 * @file index.mjs
 * @description Calculator plugin entry: renders the keypad and applies operations left to right.
 * @license The MIT License (MIT) - [https://github.com/Pluggeding/pluggeding.github.io/blob/master/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
const KEYS = [
    ['C', 'op'], ['÷', 'op'], ['×', 'op'], ['⌫', 'op'],
    ['7', ''], ['8', ''], ['9', ''], ['−', 'op'],
    ['4', ''], ['5', ''], ['6', ''], ['+', 'op'],
    ['1', ''], ['2', ''], ['3', ''], ['=', 'eq'],
    ['0', ''], ['.', ''], ['%', 'op'], ['', '']
];

const state = { current: '0', left: null, operator: null, reset: false };

const display = document.createElement('div');
display.className = 'calc-display';
display.textContent = '0';

function apply(a, b, operator) {
    switch (operator) {
        case '+': return a + b;
        case '−': return a - b;
        case '×': return a * b;
        case '÷': return b === 0 ? NaN : a / b;
        default: return b;
    }
}

function press(label) {
    if (label === 'C') {
        Object.assign(state, { current: '0', left: null, operator: null, reset: false });
    } else if (label === '⌫') {
        state.current = state.current.length > 1 ? state.current.slice(0, -1) : '0';
    } else if (label === '%') {
        state.current = String(Number(state.current) / 100);
    } else if (['+', '−', '×', '÷'].includes(label)) {
        if (state.left !== null && state.operator && !state.reset) {
            state.left = apply(state.left, Number(state.current), state.operator);
            state.current = String(state.left);
        } else {
            state.left = Number(state.current);
        }
        state.operator = label;
        state.reset = true;
    } else if (label === '=') {
        if (state.operator !== null && state.left !== null) {
            const result = apply(state.left, Number(state.current), state.operator);
            state.current = Number.isFinite(result) ? String(result) : 'Erro';
        }
        Object.assign(state, { left: null, operator: null, reset: true });
    } else if (label === '.') {
        if (state.reset) { state.current = '0'; state.reset = false; }
        if (!state.current.includes('.')) state.current += '.';
    } else {
        if (state.reset || state.current === '0') { state.current = label; state.reset = false; }
        else state.current += label;
    }
    display.textContent = state.current;
}

const keys = document.createElement('div');
keys.className = 'calc-keys';
for (const [label, kind] of KEYS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `calc-key ${kind}`.trim();
    button.textContent = label;
    if (!label) { button.disabled = true; button.style.visibility = 'hidden'; }
    button.addEventListener('click', () => press(label));
    keys.append(button);
}

const wrapper = document.createElement('div');
wrapper.className = 'calc';
wrapper.append(display, keys);
document.body.append(wrapper);
