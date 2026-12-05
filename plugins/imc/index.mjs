const root = document.createElement('div');
root.className = 'pg-app';

function field(labelText, defaultVal, min, max, step) {
    const wrap = document.createElement('div');
    wrap.className = 'pg-field';
    const label = document.createElement('label');
    label.className = 'pg-label';
    label.textContent = labelText;
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'pg-input';
    input.value = String(defaultVal);
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    wrap.append(label, input);
    return { wrap, input };
}

const weight = field('Peso (kg)', 70, 20, 300, 0.5);
const height = field('Altura (cm)', 170, 100, 250, 1);

const result = document.createElement('div');
result.className = 'pg-result';
const valEl = document.createElement('div');
valEl.className = 'pg-value';
const statusEl = document.createElement('div');
statusEl.className = 'pg-status';
const idealEl = document.createElement('div');
idealEl.className = 'pg-ideal';

const scale = document.createElement('div');
scale.className = 'pg-scale';
const segs = ['pg-seg-under', 'pg-seg-normal', 'pg-seg-over', 'pg-seg-obese'].map(cls => {
    const s = document.createElement('div');
    s.className = `pg-seg ${cls}`;
    scale.append(s);
    return s;
});

result.append(valEl, statusEl, scale, idealEl);

function classify(bmi) {
    if (bmi < 18.5) return { label: 'Abaixo do peso', index: 0, color: '#0288d1' };
    if (bmi < 25) return { label: 'Peso normal', index: 1, color: '#01875f' };
    if (bmi < 30) return { label: 'Sobrepeso', index: 2, color: '#ef6c00' };
    return { label: 'Obesidade', index: 3, color: '#d32f2f' };
}

function update() {
    const w = Number(weight.input.value);
    const hCm = Number(height.input.value);
    if (!Number.isFinite(w) || !Number.isFinite(hCm) || w <= 0 || hCm <= 0) {
        valEl.textContent = '--';
        statusEl.textContent = 'Informe peso e altura válidos';
        idealEl.textContent = '';
        segs.forEach(s => s.classList.remove('active'));
        return;
    }
    const h = hCm / 100;
    const bmi = w / (h * h);
    const info = classify(bmi);
    const minW = (18.5 * h * h).toFixed(1);
    const maxW = (24.9 * h * h).toFixed(1);
    valEl.textContent = bmi.toFixed(1);
    valEl.style.color = info.color;
    statusEl.textContent = info.label;
    idealEl.textContent = `Faixa ideal para ${hCm} cm: ${minW} kg – ${maxW} kg`;
    segs.forEach((s, i) => s.classList.toggle('active', i === info.index));
}

weight.input.addEventListener('input', update);
height.input.addEventListener('input', update);

root.append(weight.wrap, height.wrap, result);
document.body.append(root);
update();
