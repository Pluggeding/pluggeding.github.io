const STORAGE_KEY = 'qr_v1';

// ISO/IEC 18004 Reed-Solomon block definitions for Versions 1..16
// Format: [ecCodewordsPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw]
const RS_SPEC = {
    1:  { L: [7, 1, 19, 0, 0],   M: [10, 1, 16, 0, 0],  Q: [13, 1, 13, 0, 0],   H: [17, 1, 9, 0, 0] },
    2:  { L: [10, 1, 34, 0, 0],  M: [16, 1, 28, 0, 0],  Q: [22, 1, 22, 0, 0],   H: [28, 1, 16, 0, 0] },
    3:  { L: [15, 1, 55, 0, 0],  M: [26, 1, 44, 0, 0],  Q: [18, 2, 17, 0, 0],   H: [22, 2, 13, 0, 0] },
    4:  { L: [20, 1, 80, 0, 0],  M: [18, 2, 32, 0, 0],  Q: [26, 2, 24, 0, 0],   H: [16, 4, 9, 0, 0] },
    5:  { L: [26, 1, 108, 0, 0], M: [24, 2, 43, 0, 0],  Q: [18, 2, 15, 2, 16],  H: [22, 2, 11, 2, 12] },
    6:  { L: [18, 2, 68, 0, 0],  M: [16, 4, 27, 0, 0],  Q: [24, 4, 19, 0, 0],   H: [28, 4, 15, 0, 0] },
    7:  { L: [20, 2, 78, 0, 0],  M: [18, 4, 31, 0, 0],  Q: [18, 2, 14, 4, 15],  H: [26, 4, 13, 1, 14] },
    8:  { L: [24, 2, 97, 0, 0],  M: [22, 2, 38, 2, 39], Q: [22, 4, 18, 2, 19],  H: [26, 4, 14, 2, 15] },
    9:  { L: [30, 2, 116, 0, 0], M: [22, 3, 36, 2, 37], Q: [20, 4, 16, 4, 17],  H: [24, 4, 12, 4, 13] },
    10: { L: [18, 2, 68, 2, 69], M: [26, 4, 43, 1, 44], Q: [24, 6, 19, 2, 20],  H: [28, 6, 15, 2, 16] },
    11: { L: [20, 4, 81, 0, 0],  M: [30, 1, 50, 4, 51], Q: [28, 4, 22, 4, 23],  H: [24, 3, 12, 8, 13] },
    12: { L: [24, 2, 92, 2, 93], M: [22, 6, 36, 2, 37], Q: [26, 4, 20, 6, 21],  H: [28, 7, 14, 4, 15] },
    13: { L: [26, 4, 107, 0, 0], M: [22, 8, 37, 1, 38], Q: [24, 8, 20, 4, 21],  H: [22, 12, 11, 4, 12] },
    14: { L: [30, 3, 115, 1, 116], M: [24, 4, 40, 5, 41], Q: [20, 11, 16, 5, 17], H: [24, 11, 12, 5, 13] },
    15: { L: [22, 5, 87, 1, 88], M: [24, 5, 41, 5, 42], Q: [30, 5, 24, 7, 25],  H: [24, 11, 12, 7, 13] },
    16: { L: [24, 5, 98, 1, 99], M: [28, 7, 45, 3, 46], Q: [24, 15, 19, 2, 20], H: [30, 3, 15, 13, 16] }
};

const ALIGN_POS = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
    7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
    11: [6, 30, 54], 12: [6, 32, 58], 13: [6, 34, 62], 14: [6, 26, 46, 66],
    15: [6, 26, 48, 70], 16: [6, 26, 50, 74]
};

const ECC_BITS = { L: 1, M: 0, Q: 3, H: 2 };

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

const POLY_CACHE = new Map();
function rsGeneratorPoly(degree) {
    if (POLY_CACHE.has(degree)) return POLY_CACHE.get(degree);
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i++) {
        const next = new Uint8Array(poly.length + 1);
        const factor = GF_EXP[i];
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
    }
    POLY_CACHE.set(degree, poly);
    return poly;
}

function rsComputeEcc(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const buf = new Uint8Array(data.length + ecCount);
    buf.set(data, 0);
    for (let i = 0; i < data.length; i++) {
        const coef = buf[i];
        if (coef !== 0) {
            for (let j = 0; j < gen.length; j++) {
                buf[i + j] ^= gfMul(gen[j], coef);
            }
        }
    }
    return buf.slice(data.length);
}

function encodeQrMatrix(text, eccLevel = 'M') {
    const bytes = new TextEncoder().encode(text);
    let version = 0;
    let spec = null;

    for (let v = 1; v <= 16; v++) {
        const s = RS_SPEC[v][eccLevel];
        const totalDataCw = s[1] * s[2] + s[3] * s[4];
        const headerBits = 4 + (v <= 9 ? 8 : 16);
        const neededBits = headerBits + bytes.length * 8;
        if (neededBits <= totalDataCw * 8) {
            version = v;
            spec = s;
            break;
        }
    }

    if (!version) {
        throw new Error('Conteúdo excede a capacidade máxima suportada (Versão 16). Reduza o texto ou o nível de correção.');
    }

    const totalDataCw = spec[1] * spec[2] + spec[3] * spec[4];
    const bits = [];
    const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Byte mode indicator (0100) + length
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);

    // Terminator + padding to byte boundary
    const maxBits = totalDataCw * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    pushBits(0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCw = new Uint8Array(totalDataCw);
    for (let i = 0; i < bits.length; i += 8) {
        let v = 0;
        for (let b = 0; b < 8; b++) v = (v << 1) | bits[i + b];
        dataCw[i >> 3] = v;
    }
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    for (let i = bits.length >> 3; i < totalDataCw; i++) {
        dataCw[i] = padBytes[padIdx % 2];
        padIdx++;
    }

    // Split into RS blocks & compute ECC
    const [ecPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw] = spec;
    const dataBlocks = [];
    const eccBlocks = [];
    let offset = 0;
    for (let b = 0; b < g1Blocks; b++) {
        const blk = dataCw.slice(offset, offset + g1DataCw);
        offset += g1DataCw;
        dataBlocks.push(blk);
        eccBlocks.push(rsComputeEcc(blk, ecPerBlock));
    }
    for (let b = 0; b < g2Blocks; b++) {
        const blk = dataCw.slice(offset, offset + g2DataCw);
        offset += g2DataCw;
        dataBlocks.push(blk);
        eccBlocks.push(rsComputeEcc(blk, ecPerBlock));
    }

    const interleaved = [];
    const maxDataLen = Math.max(g1DataCw, g2DataCw || 0);
    for (let i = 0; i < maxDataLen; i++) {
        for (const blk of dataBlocks) {
            if (i < blk.length) interleaved.push(blk[i]);
        }
    }
    for (let i = 0; i < ecPerBlock; i++) {
        for (const blk of eccBlocks) interleaved.push(blk[i]);
    }

    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, dark) => {
        if (r < 0 || r >= size || c < 0 || c >= size) return;
        modules[r][c] = dark ? 1 : 0;
        isFunc[r][c] = 1;
    };

    const drawFinder = (row, col) => {
        for (let dr = -1; dr <= 7; dr++) {
            for (let dc = -1; dc <= 7; dc++) {
                const r = row + dr;
                const c = col + dc;
                if (r < 0 || r >= size || c < 0 || c >= size) continue;
                const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                const dark = inBox && (
                    dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
                    (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
                );
                setFunc(r, c, dark);
            }
        }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const pos = ALIGN_POS[version];
    for (let i = 0; i < pos.length; i++) {
        for (let j = 0; j < pos.length; j++) {
            const cr = pos[i];
            const cc = pos[j];
            if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) continue;
            for (let dr = -2; dr <= 2; dr++) {
                for (let dc = -2; dc <= 2; dc++) {
                    const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
                    setFunc(cr + dr, cc + dc, dark);
                }
            }
        }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
        const dark = i % 2 === 0;
        if (!isFunc[6][i]) setFunc(6, i, dark);
        if (!isFunc[i][6]) setFunc(i, 6, dark);
    }

    // Dark module
    setFunc(version * 4 + 9, 8, true);

    // Reserve format info cells
    for (let i = 0; i < 9; i++) {
        if (!isFunc[8][i]) setFunc(8, i, false);
        if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
        setFunc(8, size - 1 - i, false);
    }
    for (let i = 0; i < 7; i++) {
        setFunc(size - 1 - i, 8, false);
    }

    // Version info for versions >= 7 (18-bit BCH)
    if (version >= 7) {
        let rem = version;
        for (let i = 0; i < 12; i++) rem = (rem << 1) ^ (((rem >>> 11) & 1) * 0x1f25);
        const vBits = (version << 12) | rem;
        for (let i = 0; i < 18; i++) {
            const bit = Boolean((vBits >>> i) & 1);
            const r = Math.floor(i / 3);
            const c = size - 11 + (i % 3);
            setFunc(r, c, bit);
            setFunc(c, r, bit);
        }
    }

    // Place data bits in zig-zag order
    const allBits = [];
    for (const byte of interleaved) {
        for (let b = 7; b >= 0; b--) allBits.push((byte >>> b) & 1);
    }
    let bitIdx = 0;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let step = 0; step < size; step++) {
            const r = upward ? size - 1 - step : step;
            for (let dx = 0; dx < 2; dx++) {
                const c = right - dx;
                if (!isFunc[r][c]) {
                    const bit = bitIdx < allBits.length ? allBits[bitIdx] : 0;
                    modules[r][c] = bit;
                    bitIdx++;
                }
            }
        }
        upward = !upward;
    }

    const maskFn = (mask, r, c) => {
        switch (mask) {
            case 0: return (r + c) % 2 === 0;
            case 1: return r % 2 === 0;
            case 2: return c % 3 === 0;
            case 3: return (r + c) % 3 === 0;
            case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
            case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
            case 6: return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
            case 7: return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
            default: return false;
        }
    };

    const writeFormatBits = (grid, mask) => {
        const data = (ECC_BITS[eccLevel] << 3) | mask;
        let rem = data;
        for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
        const fBits = ((data << 10) | rem) ^ 0x5412;
        for (let i = 0; i <= 5; i++) grid[8][i] = (fBits >>> i) & 1;
        grid[8][7] = (fBits >>> 6) & 1;
        grid[8][8] = (fBits >>> 7) & 1;
        grid[7][8] = (fBits >>> 8) & 1;
        for (let i = 9; i < 15; i++) grid[14 - i][8] = (fBits >>> i) & 1;
        for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = (fBits >>> i) & 1;
        for (let i = 8; i < 15; i++) grid[size - 15 + i][8] = (fBits >>> i) & 1;
    };

    const evalPenalty = (grid) => {
        let penalty = 0;
        // Rule 1: 5+ adjacent same color in row/col
        for (let r = 0; r < size; r++) {
            let run = 1;
            for (let c = 1; c < size; c++) {
                if (grid[r][c] === grid[r][c - 1]) {
                    run++;
                    if (run === 5) penalty += 3;
                    else if (run > 5) penalty += 1;
                } else run = 1;
            }
        }
        for (let c = 0; c < size; c++) {
            let run = 1;
            for (let r = 1; r < size; r++) {
                if (grid[r][c] === grid[r - 1][c]) {
                    run++;
                    if (run === 5) penalty += 3;
                    else if (run > 5) penalty += 1;
                } else run = 1;
            }
        }
        // Rule 2: 2x2 blocks
        for (let r = 0; r < size - 1; r++) {
            for (let c = 0; c < size - 1; c++) {
                const v = grid[r][c];
                if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) penalty += 3;
            }
        }
        // Rule 3: finder-like patterns
        const matchPattern = (line) => {
            let count = 0;
            for (let i = 0; i <= line.length - 11; i++) {
                const p1 = line[i] === 1 && line[i + 1] === 0 && line[i + 2] === 1 && line[i + 3] === 1 && line[i + 4] === 1 && line[i + 5] === 0 && line[i + 6] === 1 && line[i + 7] === 0 && line[i + 8] === 0 && line[i + 9] === 0 && line[i + 10] === 0;
                const p2 = line[i] === 0 && line[i + 1] === 0 && line[i + 2] === 0 && line[i + 3] === 0 && line[i + 4] === 1 && line[i + 5] === 0 && line[i + 6] === 1 && line[i + 7] === 1 && line[i + 8] === 1 && line[i + 9] === 0 && line[i + 10] === 1;
                if (p1 || p2) count++;
            }
            return count;
        };
        for (let r = 0; r < size; r++) penalty += matchPattern(grid[r]) * 40;
        const colBuf = new Uint8Array(size);
        for (let c = 0; c < size; c++) {
            for (let r = 0; r < size; r++) colBuf[r] = grid[r][c];
            penalty += matchPattern(colBuf) * 40;
        }
        // Rule 4: dark ratio
        let dark = 0;
        for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) dark += grid[r][c];
        const ratio = (dark * 100) / (size * size);
        const prev5 = Math.abs(Math.floor(ratio / 5) * 5 - 50) / 5;
        const next5 = Math.abs(Math.ceil(ratio / 5) * 5 - 50) / 5;
        penalty += Math.min(prev5, next5) * 10;
        return penalty;
    };

    let bestGrid = null;
    let bestScore = Infinity;

    for (let m = 0; m < 8; m++) {
        const candidate = modules.map((row, r) => {
            const copy = new Uint8Array(row);
            for (let c = 0; c < size; c++) {
                if (!isFunc[r][c] && maskFn(m, r, c)) copy[c] ^= 1;
            }
            return copy;
        });
        writeFormatBits(candidate, m);
        const score = evalPenalty(candidate);
        if (score < bestScore) {
            bestScore = score;
            bestGrid = candidate;
        }
    }

    return {
        version,
        size,
        eccLevel,
        byteLength: bytes.length,
        matrix: bestGrid
    };
}

const BUILTIN_TEMPLATES = [
    {
        id: 'tpl-url',
        name: 'Site / Portfólio',
        mode: 'url',
        url: 'https://pluggeding.org',
        moduleColor: '#00838f',
        bgColor: '#ffffff',
        moduleStyle: 'rounded',
        eyeStyle: 'rounded',
        badgeEnabled: true,
        badgeText: 'WEB',
        badgeColor: '#00838f'
    },
    {
        id: 'tpl-wifi',
        name: 'Wi-Fi Visitantes',
        mode: 'wifi',
        wifiSsid: 'Rede_Visitantes',
        wifiPass: 'BemVindo2026',
        wifiSecurity: 'WPA',
        wifiHidden: false,
        moduleColor: '#0f172a',
        bgColor: '#ffffff',
        moduleStyle: 'square',
        eyeStyle: 'rounded',
        badgeEnabled: true,
        badgeText: 'WiFi',
        badgeColor: '#0284c7'
    },
    {
        id: 'tpl-vcard',
        name: 'Cartão de Visita Digital',
        mode: 'vcard',
        vcardName: 'Ana Clara Silva',
        vcardPhone: '+55 11 99999-0000',
        vcardEmail: 'ana@estudio.com.br',
        vcardOrg: 'Estúdio Criativo',
        moduleColor: '#1e3a8a',
        bgColor: '#ffffff',
        moduleStyle: 'dots',
        eyeStyle: 'circle',
        badgeEnabled: true,
        badgeText: 'AC',
        badgeColor: '#1e3a8a'
    }
];

const COLOR_SWATCHES = ['#0f172a', '#00838f', '#01875f', '#1d4ed8', '#6d28d9', '#b91c1c'];
const BG_SWATCHES = ['#ffffff', '#f0fdfa', '#f8fafc', '#fefce8', '#eef2ff'];

function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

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

function hasStoragePerm() {
    return Boolean(window.pluggeding?.granted?.includes('storage:local'));
}

function hasImageDownloadPerm() {
    return Boolean(window.pluggeding?.granted?.includes('image:download'));
}

function copyText(text) {
    let ok = false;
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
    try {
        ok = document.execCommand('copy');
    } catch {
        ok = false;
    }
    ta.remove();
    if (!ok && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
        return true;
    }
    return ok;
}

function escapeWifiField(val) {
    return String(val || '').replace(/([\\;,:"])/g, '\\$1');
}

function hexLuminance(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    if (clean.length !== 6) return 0;
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(hexA, hexB) {
    const l1 = hexLuminance(hexA);
    const l2 = hexLuminance(hexB);
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
}

function isInFinderZone(r, c, size) {
    if (r < 7 && c < 7) return true;
    if (r < 7 && c >= size - 7) return true;
    if (r >= size - 7 && c < 7) return true;
    return false;
}

function isInCenterLogoZone(r, c, size, badgeEnabled) {
    if (!badgeEnabled) return false;
    const half = Math.max(2, Math.floor(size * 0.12));
    const center = (size - 1) / 2;
    return Math.abs(r - center) <= half && Math.abs(c - center) <= half;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, rad);
    } else {
        ctx.moveTo(x + rad, y);
        ctx.lineTo(x + w - rad, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
        ctx.lineTo(x + w, y + h - rad);
        ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
        ctx.lineTo(x + rad, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
        ctx.lineTo(x, y + rad);
        ctx.quadraticCurveTo(x, y, x + rad, y);
    }
    ctx.closePath();
}

function drawFinderOnCanvas(ctx, row, col, modPx, originX, originY, style, fg, bg) {
    const x = originX + col * modPx;
    const y = originY + row * modPx;
    const outerSize = 7 * modPx;
    const midSize = 5 * modPx;
    const innerSize = 3 * modPx;

    ctx.fillStyle = fg;
    if (style === 'circle') {
        ctx.beginPath();
        ctx.arc(x + outerSize / 2, y + outerSize / 2, outerSize / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(x + outerSize / 2, y + outerSize / 2, midSize / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(x + outerSize / 2, y + outerSize / 2, innerSize / 2, 0, Math.PI * 2);
        ctx.fill();
    } else if (style === 'rounded') {
        drawRoundedRectPath(ctx, x, y, outerSize, outerSize, modPx * 1.4);
        ctx.fill();
        ctx.fillStyle = bg;
        drawRoundedRectPath(ctx, x + modPx, y + modPx, midSize, midSize, modPx * 0.9);
        ctx.fill();
        ctx.fillStyle = fg;
        drawRoundedRectPath(ctx, x + modPx * 2, y + modPx * 2, innerSize, innerSize, modPx * 0.7);
        ctx.fill();
    } else {
        ctx.fillRect(x, y, outerSize, outerSize);
        ctx.fillStyle = bg;
        ctx.fillRect(x + modPx, y + modPx, midSize, midSize);
        ctx.fillStyle = fg;
        ctx.fillRect(x + modPx * 2, y + modPx * 2, innerSize, innerSize);
    }
}

function renderQrToCanvas(canvas, encoded, opts) {
    const pxSize = opts.pxSize;
    const margin = opts.margin;
    const totalModules = encoded.size + margin * 2;
    const modPx = pxSize / totalModules;
    canvas.width = pxSize;
    canvas.height = pxSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = opts.bgColor;
    ctx.fillRect(0, 0, pxSize, pxSize);

    const origin = margin * modPx;

    // Draw 3 finder patterns cleanly
    drawFinderOnCanvas(ctx, 0, 0, modPx, origin, origin, opts.eyeStyle, opts.moduleColor, opts.bgColor);
    drawFinderOnCanvas(ctx, 0, encoded.size - 7, modPx, origin, origin, opts.eyeStyle, opts.moduleColor, opts.bgColor);
    drawFinderOnCanvas(ctx, encoded.size - 7, 0, modPx, origin, origin, opts.eyeStyle, opts.moduleColor, opts.bgColor);

    // Draw data & timing modules
    ctx.fillStyle = opts.moduleColor;
    for (let r = 0; r < encoded.size; r++) {
        for (let c = 0; c < encoded.size; c++) {
            if (isInFinderZone(r, c, encoded.size)) continue;
            if (isInCenterLogoZone(r, c, encoded.size, opts.badgeEnabled && opts.badgeText.trim())) continue;
            if (!encoded.matrix[r][c]) continue;
            const x = origin + c * modPx;
            const y = origin + r * modPx;
            if (opts.moduleStyle === 'dots') {
                ctx.beginPath();
                ctx.arc(x + modPx / 2, y + modPx / 2, modPx * 0.42, 0, Math.PI * 2);
                ctx.fill();
            } else if (opts.moduleStyle === 'rounded') {
                drawRoundedRectPath(ctx, x + modPx * 0.05, y + modPx * 0.05, modPx * 0.9, modPx * 0.9, modPx * 0.28);
                ctx.fill();
            } else {
                ctx.fillRect(x, y, Math.ceil(modPx * 100) / 100, Math.ceil(modPx * 100) / 100);
            }
        }
    }

    // Center badge/logo
    const badgeLabel = opts.badgeText.trim().slice(0, 4);
    if (opts.badgeEnabled && badgeLabel) {
        const boxSize = Math.round(encoded.size * 0.22 * modPx);
        const cx = pxSize / 2;
        const cy = pxSize / 2;
        ctx.fillStyle = opts.bgColor;
        drawRoundedRectPath(ctx, cx - boxSize / 2 - 4, cy - boxSize / 2 - 4, boxSize + 8, boxSize + 8, boxSize * 0.26);
        ctx.fill();
        ctx.fillStyle = opts.badgeColor || opts.moduleColor;
        drawRoundedRectPath(ctx, cx - boxSize / 2, cy - boxSize / 2, boxSize, boxSize, boxSize * 0.22);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${Math.max(12, Math.round(boxSize * 0.42))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeLabel, cx, cy + 1);
    }
}

function escapeXml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildQrSvg(encoded, opts) {
    const px = opts.pxSize;
    const totalMods = encoded.size + opts.margin * 2;
    const m = px / totalMods;
    const off = opts.margin * m;
    const parts = [];
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${px} ${px}" width="${px}" height="${px}">`);
    parts.push(`<rect width="${px}" height="${px}" fill="${escapeXml(opts.bgColor)}"/>`);

    const addFinder = (row, col) => {
        const x = (off + col * m).toFixed(2);
        const y = (off + row * m).toFixed(2);
        const o = (7 * m).toFixed(2);
        const mid = (5 * m).toFixed(2);
        const inn = (3 * m).toFixed(2);
        const fg = escapeXml(opts.moduleColor);
        const bg = escapeXml(opts.bgColor);
        if (opts.eyeStyle === 'circle') {
            const cx = (off + (col + 3.5) * m).toFixed(2);
            const cy = (off + (row + 3.5) * m).toFixed(2);
            parts.push(`<circle cx="${cx}" cy="${cy}" r="${(3.5 * m).toFixed(2)}" fill="${fg}"/>`);
            parts.push(`<circle cx="${cx}" cy="${cy}" r="${(2.5 * m).toFixed(2)}" fill="${bg}"/>`);
            parts.push(`<circle cx="${cx}" cy="${cy}" r="${(1.5 * m).toFixed(2)}" fill="${fg}"/>`);
        } else {
            const r1 = opts.eyeStyle === 'rounded' ? (m * 1.4).toFixed(2) : '0';
            const r2 = opts.eyeStyle === 'rounded' ? (m * 0.9).toFixed(2) : '0';
            const r3 = opts.eyeStyle === 'rounded' ? (m * 0.7).toFixed(2) : '0';
            parts.push(`<rect x="${x}" y="${y}" width="${o}" height="${o}" rx="${r1}" fill="${fg}"/>`);
            parts.push(`<rect x="${(off + (col + 1) * m).toFixed(2)}" y="${(off + (row + 1) * m).toFixed(2)}" width="${mid}" height="${mid}" rx="${r2}" fill="${bg}"/>`);
            parts.push(`<rect x="${(off + (col + 2) * m).toFixed(2)}" y="${(off + (row + 2) * m).toFixed(2)}" width="${inn}" height="${inn}" rx="${r3}" fill="${fg}"/>`);
        }
    };

    addFinder(0, 0);
    addFinder(0, encoded.size - 7);
    addFinder(encoded.size - 7, 0);

    const fg = escapeXml(opts.moduleColor);
    const badgeActive = opts.badgeEnabled && opts.badgeText.trim();
    for (let r = 0; r < encoded.size; r++) {
        for (let c = 0; c < encoded.size; c++) {
            if (isInFinderZone(r, c, encoded.size)) continue;
            if (isInCenterLogoZone(r, c, encoded.size, badgeActive)) continue;
            if (!encoded.matrix[r][c]) continue;
            const x = off + c * m;
            const y = off + r * m;
            if (opts.moduleStyle === 'dots') {
                parts.push(`<circle cx="${(x + m / 2).toFixed(2)}" cy="${(y + m / 2).toFixed(2)}" r="${(m * 0.42).toFixed(2)}" fill="${fg}"/>`);
            } else if (opts.moduleStyle === 'rounded') {
                parts.push(`<rect x="${(x + m * 0.05).toFixed(2)}" y="${(y + m * 0.05).toFixed(2)}" width="${(m * 0.9).toFixed(2)}" height="${(m * 0.9).toFixed(2)}" rx="${(m * 0.28).toFixed(2)}" fill="${fg}"/>`);
            } else {
                parts.push(`<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${m.toFixed(2)}" height="${m.toFixed(2)}" fill="${fg}"/>`);
            }
        }
    }

    const badgeLabel = opts.badgeText.trim().slice(0, 4);
    if (opts.badgeEnabled && badgeLabel) {
        const box = Math.round(encoded.size * 0.22 * m);
        const cx = px / 2;
        const cy = px / 2;
        const pad = 4;
        parts.push(`<rect x="${(cx - box / 2 - pad).toFixed(1)}" y="${(cy - box / 2 - pad).toFixed(1)}" width="${box + pad * 2}" height="${box + pad * 2}" rx="${(box * 0.26).toFixed(1)}" fill="${escapeXml(opts.bgColor)}"/>`);
        parts.push(`<rect x="${(cx - box / 2).toFixed(1)}" y="${(cy - box / 2).toFixed(1)}" width="${box}" height="${box}" rx="${(box * 0.22).toFixed(1)}" fill="${escapeXml(opts.badgeColor || opts.moduleColor)}"/>`);
        parts.push(`<text x="${cx}" y="${cy + 1}" font-family="system-ui, sans-serif" font-size="${Math.max(12, Math.round(box * 0.42))}" font-weight="700" fill="#ffffff" text-anchor="middle" dominant-baseline="central">${escapeXml(badgeLabel)}</text>`);
    }

    parts.push('</svg>');
    return parts.join('');
}

const DEFAULT_DRAFT = {
    mode: 'url',
    url: 'https://pluggeding.org',
    text: 'Olá! Este QR Code foi gerado localmente sem conexão externa.',
    wifiSsid: 'MinhaRedeWiFi',
    wifiPass: 'SenhaForte123',
    wifiSecurity: 'WPA',
    wifiHidden: false,
    vcardName: 'Maria Oliveira',
    vcardPhone: '+55 11 98765-4321',
    vcardEmail: 'maria@exemplo.com.br',
    vcardOrg: 'Pluggeding Studio',
    customScheme: 'mailto:',
    customValue: 'contato@exemplo.com.br',
    moduleColor: '#0f172a',
    bgColor: '#ffffff',
    pxSize: 360,
    margin: 2,
    eccLevel: 'M',
    moduleStyle: 'rounded',
    eyeStyle: 'rounded',
    badgeEnabled: false,
    badgeText: 'QR',
    badgeColor: '#00838f'
};

let state = {
    tab: 'gerador',
    draft: { ...DEFAULT_DRAFT },
    history: [],
    templates: [],
    statusMsg: ''
};

let statusTimer = null;

function buildPayload(d) {
    switch (d.mode) {
        case 'url': {
            const raw = (d.url || '').trim();
            if (!raw) return { payload: '', error: 'Informe uma URL ou endereço para gerar o QR Code.' };
            const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ? raw : `https://${raw}`;
            let warning = '';
            try {
                new URL(normalized);
            } catch {
                warning = 'A URL informada parece incompleta, mas o QR Code será gerado com o texto digitado.';
            }
            return { payload: normalized, warning };
        }
        case 'text': {
            const raw = (d.text || '').trim();
            if (!raw) return { payload: '', error: 'Digite algum texto para gerar o QR Code.' };
            return { payload: d.text };
        }
        case 'wifi': {
            const ssid = (d.wifiSsid || '').trim();
            if (!ssid) return { payload: '', error: 'Informe o nome da rede Wi-Fi (SSID).' };
            const sec = d.wifiSecurity || 'WPA';
            const pass = sec === 'nopass' ? '' : (d.wifiPass || '');
            const hidden = d.wifiHidden ? 'true' : 'false';
            return {
                payload: `WIFI:T:${sec};S:${escapeWifiField(ssid)};P:${escapeWifiField(pass)};H:${hidden};;`
            };
        }
        case 'vcard': {
            const fn = (d.vcardName || '').trim();
            if (!fn) return { payload: '', error: 'Informe ao menos o nome do contato para o vCard.' };
            const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${fn}`];
            if (d.vcardPhone.trim()) lines.push(`TEL:${d.vcardPhone.trim()}`);
            if (d.vcardEmail.trim()) lines.push(`EMAIL:${d.vcardEmail.trim()}`);
            if (d.vcardOrg.trim()) lines.push(`ORG:${d.vcardOrg.trim()}`);
            lines.push('END:VCARD');
            return { payload: lines.join('\n') };
        }
        case 'custom': {
            const val = (d.customValue || '').trim();
            if (!val) return { payload: '', error: 'Informe o conteúdo personalizado.' };
            return { payload: `${d.customScheme || ''}${val}` };
        }
        default:
            return { payload: '' };
    }
}

async function persistData() {
    if (!hasStoragePerm()) return;
    try {
        await window.pluggeding.storage.set(STORAGE_KEY, {
            draft: state.draft,
            history: state.history.slice(0, 30),
            templates: state.templates.slice(0, 30)
        });
    } catch {
        // Ignore persistence errors silently when revoked
    }
}

async function loadData() {
    if (!hasStoragePerm()) return;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && typeof saved === 'object') {
            if (saved.draft) state.draft = { ...DEFAULT_DRAFT, ...saved.draft };
            if (Array.isArray(saved.history)) state.history = saved.history;
            if (Array.isArray(saved.templates)) state.templates = saved.templates;
        }
    } catch {
        // Ignore storage errors
    }
}

function showStatus(msg) {
    state.statusMsg = msg;
    const box = document.getElementById('qr-status-box');
    if (box) {
        box.textContent = msg;
        box.hidden = !msg;
    }
    if (statusTimer) clearTimeout(statusTimer);
    if (msg) {
        statusTimer = setTimeout(() => {
            state.statusMsg = '';
            const b = document.getElementById('qr-status-box');
            if (b) b.hidden = true;
        }, 3200);
    }
}

function addHistoryEntry(payload) {
    if (!payload) return;
    const first = state.history[0];
    if (first && first.payload === payload && first.mode === state.draft.mode) return;
    state.history.unshift({
        id: uid(),
        mode: state.draft.mode,
        payload,
        createdAt: new Date().toLocaleString('pt-BR'),
        snapshot: { ...state.draft }
    });
    state.history = state.history.slice(0, 25);
    persistData();
}

function updatePreviewOnly() {
    const canvas = document.getElementById('qr-live-canvas');
    const metaEl = document.getElementById('qr-meta-line');
    const errEl = document.getElementById('qr-validation-box');
    const payloadEl = document.getElementById('qr-payload-preview');
    if (!canvas || !metaEl || !errEl) return;

    const { payload, error, warning } = buildPayload(state.draft);
    if (payloadEl) payloadEl.textContent = payload || '(aguardando conteúdo válido)';

    if (error) {
        errEl.className = 'qr-error';
        errEl.textContent = error;
        errEl.hidden = false;
        metaEl.textContent = 'Preencha os campos obrigatórios para gerar.';
        return null;
    }

    const effectiveEcc = state.draft.badgeEnabled && state.draft.badgeText.trim()
        ? 'H'
        : state.draft.eccLevel;

    try {
        const encoded = encodeQrMatrix(payload, effectiveEcc);
        renderQrToCanvas(canvas, encoded, state.draft);

        const ratio = contrastRatio(state.draft.moduleColor, state.draft.bgColor);
        const warnings = [];
        if (warning) warnings.push(warning);
        if (ratio < 3) {
            warnings.push('Contraste baixo entre módulos e fundo: câmeras podem ter dificuldade para ler o código.');
        }
        if (warnings.length) {
            errEl.className = 'qr-notice';
            errEl.textContent = warnings.join(' ');
            errEl.hidden = false;
        } else {
            errEl.hidden = true;
        }

        const badgeHint = effectiveEcc !== state.draft.eccLevel ? ' (elevado para H pelo emblema)' : '';
        metaEl.textContent = `Versão ${encoded.version} (${encoded.size}×${encoded.size} módulos) • Correção ${encoded.eccLevel}${badgeHint} • ${encoded.byteLength} bytes`;
        return { payload, encoded };
    } catch (e) {
        errEl.className = 'qr-error';
        errEl.textContent = e?.message || 'Falha ao codificar QR Code.';
        errEl.hidden = false;
        return null;
    }
}

function renderModeFields(container) {
    const d = state.draft;
    const onUpdate = () => {
        updatePreviewOnly();
        persistData();
    };

    if (d.mode === 'url') {
        const inp = el('input', { class: 'qr-input', type: 'url', placeholder: 'https://exemplo.com.br', value: d.url });
        inp.addEventListener('input', (e) => { d.url = e.target.value; onUpdate(); });
        container.append(el('div', { class: 'qr-field' }, [
            el('label', { text: 'Endereço / URL' }),
            inp
        ]));
    } else if (d.mode === 'text') {
        const ta = el('textarea', { class: 'qr-textarea', placeholder: 'Digite qualquer mensagem, código ou nota...' });
        ta.value = d.text;
        ta.addEventListener('input', (e) => { d.text = e.target.value; onUpdate(); });
        container.append(el('div', { class: 'qr-field' }, [
            el('label', { text: 'Texto livre' }),
            ta
        ]));
    } else if (d.mode === 'wifi') {
        const ssidInp = el('input', { class: 'qr-input', placeholder: 'Nome da rede Wi-Fi', value: d.wifiSsid });
        ssidInp.addEventListener('input', (e) => { d.wifiSsid = e.target.value; onUpdate(); });

        const passInp = el('input', { class: 'qr-input', type: 'text', placeholder: 'Senha da rede', value: d.wifiPass });
        passInp.disabled = d.wifiSecurity === 'nopass';
        passInp.addEventListener('input', (e) => { d.wifiPass = e.target.value; onUpdate(); });

        const secSel = el('select', { class: 'qr-select' }, [
            el('option', { value: 'WPA', text: 'WPA / WPA2 / WPA3' }),
            el('option', { value: 'WEP', text: 'WEP' }),
            el('option', { value: 'nopass', text: 'Sem senha (Aberta)' })
        ]);
        secSel.value = d.wifiSecurity;
        secSel.addEventListener('change', (e) => {
            d.wifiSecurity = e.target.value;
            passInp.disabled = d.wifiSecurity === 'nopass';
            onUpdate();
        });

        const hiddenChk = el('input', { type: 'checkbox' });
        hiddenChk.checked = Boolean(d.wifiHidden);
        hiddenChk.addEventListener('change', (e) => { d.wifiHidden = e.target.checked; onUpdate(); });

        container.append(
            el('div', { class: 'qr-two-cols' }, [
                el('div', { class: 'qr-field' }, [el('label', { text: 'Nome da rede (SSID)' }), ssidInp]),
                el('div', { class: 'qr-field' }, [el('label', { text: 'Tipo de segurança' }), secSel])
            ]),
            el('div', { class: 'qr-field' }, [el('label', { text: 'Senha' }), passInp]),
            el('label', { class: 'qr-check' }, [hiddenChk, document.createTextNode('Rede Wi-Fi oculta')])
        );
    } else if (d.mode === 'vcard') {
        const nameInp = el('input', { class: 'qr-input', placeholder: 'Nome completo', value: d.vcardName });
        nameInp.addEventListener('input', (e) => { d.vcardName = e.target.value; onUpdate(); });

        const phoneInp = el('input', { class: 'qr-input', placeholder: '+55 11 99999-0000', value: d.vcardPhone });
        phoneInp.addEventListener('input', (e) => { d.vcardPhone = e.target.value; onUpdate(); });

        const emailInp = el('input', { class: 'qr-input', type: 'email', placeholder: 'nome@empresa.com', value: d.vcardEmail });
        emailInp.addEventListener('input', (e) => { d.vcardEmail = e.target.value; onUpdate(); });

        const orgInp = el('input', { class: 'qr-input', placeholder: 'Empresa / Organização', value: d.vcardOrg });
        orgInp.addEventListener('input', (e) => { d.vcardOrg = e.target.value; onUpdate(); });

        container.append(
            el('div', { class: 'qr-two-cols' }, [
                el('div', { class: 'qr-field' }, [el('label', { text: 'Nome completo' }), nameInp]),
                el('div', { class: 'qr-field' }, [el('label', { text: 'Telefone' }), phoneInp])
            ]),
            el('div', { class: 'qr-two-cols' }, [
                el('div', { class: 'qr-field' }, [el('label', { text: 'E-mail' }), emailInp]),
                el('div', { class: 'qr-field' }, [el('label', { text: 'Organização' }), orgInp])
            ])
        );
    } else if (d.mode === 'custom') {
        const schemeSel = el('select', { class: 'qr-select' }, [
            el('option', { value: 'mailto:', text: 'E-mail (mailto:)' }),
            el('option', { value: 'tel:', text: 'Ligação (tel:)' }),
            el('option', { value: 'smsto:', text: 'SMS (smsto:)' }),
            el('option', { value: 'geo:', text: 'Coordenadas (geo:)' }),
            el('option', { value: '', text: 'String bruta (sem prefixo)' })
        ]);
        schemeSel.value = d.customScheme;
        schemeSel.addEventListener('change', (e) => { d.customScheme = e.target.value; onUpdate(); });

        const valInp = el('input', { class: 'qr-input', placeholder: 'Ex.: contato@dominio.com ou -23.55,-46.63', value: d.customValue });
        valInp.addEventListener('input', (e) => { d.customValue = e.target.value; onUpdate(); });

        container.append(
            el('div', { class: 'qr-two-cols' }, [
                el('div', { class: 'qr-field' }, [el('label', { text: 'Prefixo / Esquema' }), schemeSel]),
                el('div', { class: 'qr-field' }, [el('label', { text: 'Valor' }), valInp])
            ])
        );
    }
}

function renderGeneratorTab(main) {
    const d = state.draft;
    const grid = el('div', { class: 'qr-grid' });

    // Left column: Configuration
    const leftCard = el('div', { class: 'qr-card' });
    leftCard.append(el('h3', { class: 'qr-section-title', text: 'Conteúdo do QR Code' }));

    const modes = [
        { id: 'url', label: 'URL / Link' },
        { id: 'text', label: 'Texto' },
        { id: 'wifi', label: 'Wi-Fi' },
        { id: 'vcard', label: 'Contato' },
        { id: 'custom', label: 'Personalizado' }
    ];
    const modeRow = el('div', { class: 'qr-mode-row' });
    const fieldsHost = el('div', { class: 'qr-field' });

    for (const m of modes) {
        const b = el('button', { type: 'button', class: `qr-mode-btn${d.mode === m.id ? ' active' : ''}`, text: m.label });
        b.addEventListener('click', () => {
            d.mode = m.id;
            render();
            persistData();
        });
        modeRow.append(b);
    }
    renderModeFields(fieldsHost);
    leftCard.append(modeRow, fieldsHost);

    leftCard.append(el('h3', { class: 'qr-section-title', text: 'Aparência e Estilo' }));

    // Module Color Swatches
    const fgSwatches = el('div', { class: 'qr-swatches' });
    for (const hex of COLOR_SWATCHES) {
        const sw = el('button', { type: 'button', class: `qr-swatch${d.moduleColor === hex ? ' active' : ''}`, title: hex });
        sw.style.backgroundColor = hex;
        sw.addEventListener('click', () => { d.moduleColor = hex; render(); persistData(); });
        fgSwatches.append(sw);
    }
    const fgPicker = el('input', { type: 'color', class: 'qr-color-input', value: d.moduleColor, title: 'Cor personalizada dos módulos' });
    fgPicker.addEventListener('input', (e) => { d.moduleColor = e.target.value; updatePreviewOnly(); persistData(); });
    fgSwatches.append(fgPicker);

    // Background Color Swatches
    const bgSwatches = el('div', { class: 'qr-swatches' });
    for (const hex of BG_SWATCHES) {
        const sw = el('button', { type: 'button', class: `qr-swatch${d.bgColor === hex ? ' active' : ''}`, title: hex });
        sw.style.backgroundColor = hex;
        sw.addEventListener('click', () => { d.bgColor = hex; render(); persistData(); });
        bgSwatches.append(sw);
    }
    const bgPicker = el('input', { type: 'color', class: 'qr-color-input', value: d.bgColor, title: 'Cor de fundo personalizada' });
    bgPicker.addEventListener('input', (e) => { d.bgColor = e.target.value; updatePreviewOnly(); persistData(); });
    bgSwatches.append(bgPicker);

    leftCard.append(el('div', { class: 'qr-two-cols' }, [
        el('div', { class: 'qr-field' }, [el('label', { text: 'Cor dos módulos' }), fgSwatches]),
        el('div', { class: 'qr-field' }, [el('label', { text: 'Cor de fundo' }), bgSwatches])
    ]));

    // Style & Eyes
    const modStyleSel = el('select', { class: 'qr-select' }, [
        el('option', { value: 'square', text: 'Quadrado clássico' }),
        el('option', { value: 'rounded', text: 'Arredondado' }),
        el('option', { value: 'dots', text: 'Pontos circulares' })
    ]);
    modStyleSel.value = d.moduleStyle;
    modStyleSel.addEventListener('change', (e) => { d.moduleStyle = e.target.value; updatePreviewOnly(); persistData(); });

    const eyeStyleSel = el('select', { class: 'qr-select' }, [
        el('option', { value: 'square', text: 'Cantos quadrados' }),
        el('option', { value: 'rounded', text: 'Cantos arredondados' }),
        el('option', { value: 'circle', text: 'Cantos circulares' })
    ]);
    eyeStyleSel.value = d.eyeStyle;
    eyeStyleSel.addEventListener('change', (e) => { d.eyeStyle = e.target.value; updatePreviewOnly(); persistData(); });

    leftCard.append(el('div', { class: 'qr-two-cols' }, [
        el('div', { class: 'qr-field' }, [el('label', { text: 'Estilo dos módulos' }), modStyleSel]),
        el('div', { class: 'qr-field' }, [el('label', { text: 'Estilo dos cantos' }), eyeStyleSel])
    ]));

    // Size, Margin, ECC
    const sizeSel = el('select', { class: 'qr-select' }, [
        el('option', { value: '240', text: '240 × 240 px' }),
        el('option', { value: '360', text: '360 × 360 px' }),
        el('option', { value: '512', text: '512 × 512 px' }),
        el('option', { value: '768', text: '768 × 768 px' })
    ]);
    sizeSel.value = String(d.pxSize);
    sizeSel.addEventListener('change', (e) => { d.pxSize = Number(e.target.value) || 360; updatePreviewOnly(); persistData(); });

    const marginSel = el('select', { class: 'qr-select' }, [
        el('option', { value: '0', text: 'Sem margem (0)' }),
        el('option', { value: '1', text: 'Compacta (1)' }),
        el('option', { value: '2', text: 'Padrão (2)' }),
        el('option', { value: '4', text: 'Ampla (4)' })
    ]);
    marginSel.value = String(d.margin);
    marginSel.addEventListener('change', (e) => { d.margin = Number(e.target.value); updatePreviewOnly(); persistData(); });

    const eccSel = el('select', { class: 'qr-select' }, [
        el('option', { value: 'L', text: 'Baixa (L - 7%)' }),
        el('option', { value: 'M', text: 'Média (M - 15%)' }),
        el('option', { value: 'Q', text: 'Alta (Q - 25%)' }),
        el('option', { value: 'H', text: 'Máxima (H - 30%)' })
    ]);
    eccSel.value = d.eccLevel;
    eccSel.addEventListener('change', (e) => { d.eccLevel = e.target.value; updatePreviewOnly(); persistData(); });

    leftCard.append(el('div', { class: 'qr-two-cols' }, [
        el('div', { class: 'qr-field' }, [el('label', { text: 'Resolução de exportação' }), sizeSel]),
        el('div', { class: 'qr-field' }, [el('label', { text: 'Margem externa' }), marginSel])
    ]));

    // Center Badge Controls
    const badgeChk = el('input', { type: 'checkbox' });
    badgeChk.checked = Boolean(d.badgeEnabled);
    badgeChk.addEventListener('change', (e) => { d.badgeEnabled = e.target.checked; updatePreviewOnly(); persistData(); });

    const badgeTxt = el('input', { class: 'qr-input', maxlength: '4', placeholder: 'QR, ★, @', value: d.badgeText });
    badgeTxt.addEventListener('input', (e) => { d.badgeText = e.target.value; updatePreviewOnly(); persistData(); });

    const badgeCol = el('input', { type: 'color', class: 'qr-color-input', value: d.badgeColor, title: 'Cor do emblema central' });
    badgeCol.addEventListener('input', (e) => { d.badgeColor = e.target.value; updatePreviewOnly(); persistData(); });

    leftCard.append(
        el('div', { class: 'qr-two-cols' }, [
            el('div', { class: 'qr-field' }, [el('label', { text: 'Nível de correção de erro' }), eccSel]),
            el('div', { class: 'qr-field' }, [
                el('label', { text: 'Emblema / Monograma central' }),
                el('div', { class: 'qr-swatches' }, [badgeTxt, badgeCol])
            ])
        ]),
        el('label', { class: 'qr-check' }, [badgeChk, document.createTextNode('Exibir emblema central (ativa correção H automática)')])
    );

    // Right column: Preview & Export
    const rightCard = el('div', { class: 'qr-card' });
    rightCard.append(el('h3', { class: 'qr-section-title', text: 'Pré-visualização em tempo real' }));

    const previewBox = el('div', { class: 'qr-preview-box' });
    const canvas = el('canvas', { id: 'qr-live-canvas', class: 'qr-canvas' });
    const metaLine = el('div', { id: 'qr-meta-line', class: 'qr-meta-line' });
    previewBox.append(canvas, metaLine);

    const validationBox = el('div', { id: 'qr-validation-box' });
    validationBox.hidden = true;

    const payloadBox = el('div', { class: 'qr-field' }, [
        el('label', { text: 'Conteúdo codificado' }),
        el('div', { id: 'qr-payload-preview', class: 'qr-item-sub' })
    ]);

    const actions = el('div', { class: 'qr-actions' });
    const canDownload = hasImageDownloadPerm();

    const pngBtn = el('button', { type: 'button', class: 'qr-btn qr-btn-primary', text: 'Exportar PNG' });
    pngBtn.disabled = !canDownload;
    pngBtn.addEventListener('click', async () => {
        const res = updatePreviewOnly();
        if (!res) return;
        if (!hasImageDownloadPerm()) {
            showStatus('Permissão opcional "image:download" desativada. Ative em Aplicativos Instalados para exportar arquivos.');
            return;
        }
        const hiCanvas = document.createElement('canvas');
        renderQrToCanvas(hiCanvas, res.encoded, state.draft);
        const dataUrl = hiCanvas.toDataURL('image/png');
        const slug = `qrcode-${state.draft.mode}-${Date.now()}.png`;
        try {
            await window.pluggeding.files.downloadImage(slug, dataUrl);
            addHistoryEntry(res.payload);
            showStatus('QR Code PNG exportado com sucesso.');
        } catch (err) {
            showStatus(err?.message || 'Não foi possível exportar a imagem PNG.');
        }
    });

    const svgBtn = el('button', { type: 'button', class: 'qr-btn qr-btn-dark', text: 'Exportar SVG' });
    svgBtn.disabled = !canDownload;
    svgBtn.addEventListener('click', async () => {
        const res = updatePreviewOnly();
        if (!res) return;
        if (!hasImageDownloadPerm()) {
            showStatus('Permissão opcional "image:download" desativada. Use "Copiar SVG" ou ative a permissão.');
            return;
        }
        const svgStr = buildQrSvg(res.encoded, state.draft);
        const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;
        const slug = `qrcode-${state.draft.mode}-${Date.now()}.svg`;
        try {
            await window.pluggeding.files.downloadImage(slug, dataUrl);
            addHistoryEntry(res.payload);
            showStatus('QR Code SVG exportado com sucesso.');
        } catch (err) {
            showStatus(err?.message || 'Não foi possível exportar o arquivo SVG.');
        }
    });

    const copyPayloadBtn = el('button', { type: 'button', class: 'qr-btn', text: 'Copiar conteúdo' });
    copyPayloadBtn.addEventListener('click', () => {
        const res = updatePreviewOnly();
        if (!res) return;
        copyText(res.payload);
        addHistoryEntry(res.payload);
        showStatus('Conteúdo do QR Code copiado.');
    });

    const copySvgBtn = el('button', { type: 'button', class: 'qr-btn', text: 'Copiar código SVG' });
    copySvgBtn.addEventListener('click', () => {
        const res = updatePreviewOnly();
        if (!res) return;
        const svgStr = buildQrSvg(res.encoded, state.draft);
        copyText(svgStr);
        addHistoryEntry(res.payload);
        showStatus('Código SVG vetorial copiado.');
    });

    const saveHistBtn = el('button', { type: 'button', class: 'qr-btn', text: 'Salvar no histórico' });
    saveHistBtn.addEventListener('click', () => {
        const res = updatePreviewOnly();
        if (!res) return;
        addHistoryEntry(res.payload);
        showStatus(hasStoragePerm() ? 'QR Code salvo no histórico local.' : 'Salvo no histórico desta sessão.');
    });

    const saveTplBtn = el('button', { type: 'button', class: 'qr-btn', text: 'Salvar como modelo' });
    saveTplBtn.addEventListener('click', () => {
        const { payload } = buildPayload(state.draft);
        const name = `${state.draft.mode.toUpperCase()} • ${(payload || 'Personalizado').slice(0, 26)}`;
        state.templates.unshift({
            id: uid(),
            name,
            ...state.draft
        });
        state.templates = state.templates.slice(0, 20);
        persistData();
        showStatus('Modelo reutilizável salvo na aba Modelos.');
    });

    actions.append(pngBtn, svgBtn, copyPayloadBtn, copySvgBtn, saveHistBtn, saveTplBtn);
    rightCard.append(previewBox, validationBox, payloadBox, actions);

    if (!canDownload) {
        rightCard.append(el('div', {
            class: 'qr-notice',
            text: 'Permissão opcional "image:download" está desativada. A geração, pré-visualização e cópia do conteúdo/SVG funcionam normalmente; ative a permissão nos detalhes do app para baixar arquivos PNG/SVG.'
        }));
    }

    grid.append(leftCard, rightCard);
    main.append(grid);
    updatePreviewOnly();
}

function renderTemplatesTab(main) {
    const list = el('div', { class: 'qr-list' });
    const all = [
        ...state.templates.map((t) => ({ ...t, custom: true })),
        ...BUILTIN_TEMPLATES.map((t) => ({ ...t, custom: false }))
    ];

    for (const tpl of all) {
        const item = el('div', { class: 'qr-list-item' });
        const info = el('div', { class: 'qr-item-info' }, [
            el('span', { class: 'qr-badge-tag', text: tpl.custom ? 'Modelo salvo' : 'Modelo pronto' }),
            el('div', { class: 'qr-item-title', text: tpl.name }),
            el('div', { class: 'qr-item-sub', text: `Modo: ${tpl.mode.toUpperCase()} • Módulos: ${tpl.moduleStyle} • Cor: ${tpl.moduleColor}` })
        ]);
        const btns = el('div', { class: 'qr-mode-row' });
        const applyBtn = el('button', { type: 'button', class: 'qr-btn qr-btn-primary qr-btn-sm', text: 'Aplicar modelo' });
        applyBtn.addEventListener('click', () => {
            const clean = { ...tpl };
            delete clean.id;
            delete clean.name;
            delete clean.custom;
            state.draft = { ...state.draft, ...clean };
            state.tab = 'gerador';
            persistData();
            render();
            showStatus(`Modelo "${tpl.name}" aplicado.`);
        });
        btns.append(applyBtn);

        if (tpl.custom) {
            const delBtn = el('button', { type: 'button', class: 'qr-btn qr-btn-danger qr-btn-sm', text: 'Excluir' });
            delBtn.addEventListener('click', () => {
                state.templates = state.templates.filter((x) => x.id !== tpl.id);
                persistData();
                render();
            });
            btns.append(delBtn);
        }
        item.append(info, btns);
        list.append(item);
    }

    main.append(list);
}

function renderHistoryTab(main) {
    if (!state.history.length) {
        main.append(el('div', {
            class: 'qr-empty',
            text: 'Nenhum QR Code registrado no histórico ainda. Exporte, copie ou salve um QR Code no Gerador.'
        }));
        return;
    }

    const header = el('div', { class: 'qr-topbar' }, [
        el('span', { class: 'qr-item-sub', text: `${state.history.length} item(ns) no histórico` }),
        (() => {
            const clr = el('button', { type: 'button', class: 'qr-btn qr-btn-danger qr-btn-sm', text: 'Limpar histórico' });
            clr.addEventListener('click', () => {
                state.history = [];
                persistData();
                render();
            });
            return clr;
        })()
    ]);

    const list = el('div', { class: 'qr-list' });
    for (const entry of state.history) {
        const item = el('div', { class: 'qr-list-item' });
        const info = el('div', { class: 'qr-item-info' }, [
            el('span', { class: 'qr-badge-tag', text: `${String(entry.mode || 'QR').toUpperCase()} • ${entry.createdAt}` }),
            el('div', { class: 'qr-item-sub', text: entry.payload })
        ]);
        const btns = el('div', { class: 'qr-mode-row' });

        const loadBtn = el('button', { type: 'button', class: 'qr-btn qr-btn-primary qr-btn-sm', text: 'Carregar' });
        loadBtn.addEventListener('click', () => {
            if (entry.snapshot) state.draft = { ...DEFAULT_DRAFT, ...entry.snapshot };
            state.tab = 'gerador';
            persistData();
            render();
        });

        const cpBtn = el('button', { type: 'button', class: 'qr-btn qr-btn-sm', text: 'Copiar' });
        cpBtn.addEventListener('click', () => {
            copyText(entry.payload);
            showStatus('Conteúdo copiado do histórico.');
        });

        const rmBtn = el('button', { type: 'button', class: 'qr-btn qr-btn-danger qr-btn-sm', text: 'Remover' });
        rmBtn.addEventListener('click', () => {
            state.history = state.history.filter((h) => h.id !== entry.id);
            persistData();
            render();
        });

        btns.append(loadBtn, cpBtn, rmBtn);
        item.append(info, btns);
        list.append(item);
    }

    main.append(header, list);
}

function render() {
    const root = getRoot();
    root.textContent = '';

    const app = el('div', { class: 'qr-app' });
    const topbar = el('div', { class: 'qr-topbar' });
    const tabs = el('div', { class: 'qr-tabs' });

    const tabDefs = [
        { id: 'gerador', label: 'Gerador' },
        { id: 'modelos', label: `Modelos (${BUILTIN_TEMPLATES.length + state.templates.length})` },
        { id: 'historico', label: `Histórico (${state.history.length})` }
    ];
    for (const t of tabDefs) {
        const b = el('button', { type: 'button', class: `qr-tab${state.tab === t.id ? ' active' : ''}`, text: t.label });
        b.addEventListener('click', () => { state.tab = t.id; render(); });
        tabs.append(b);
    }

    const resetBtn = el('button', { type: 'button', class: 'qr-btn qr-btn-sm', text: 'Restaurar padrão' });
    resetBtn.addEventListener('click', () => {
        state.draft = { ...DEFAULT_DRAFT };
        state.tab = 'gerador';
        persistData();
        render();
        showStatus('Configurações restauradas para o padrão.');
    });

    topbar.append(tabs, resetBtn);
    app.append(topbar);

    if (!hasStoragePerm()) {
        app.append(el('div', {
            class: 'qr-notice',
            text: 'Modo sem persistência: a permissão opcional "storage:local" está desativada. Histórico e modelos ficam disponíveis apenas nesta sessão.'
        }));
    }

    const statusBox = el('div', { id: 'qr-status-box', class: 'qr-status', text: state.statusMsg });
    statusBox.hidden = !state.statusMsg;
    app.append(statusBox);

    const main = el('div');
    if (state.tab === 'gerador') renderGeneratorTab(main);
    else if (state.tab === 'modelos') renderTemplatesTab(main);
    else renderHistoryTab(main);

    app.append(main);
    root.append(app);
}

let initialized = false;
async function init() {
    if (initialized) return;
    initialized = true;
    await loadData();
    render();
}

document.addEventListener('pluggeding:init', init);
document.addEventListener('pluggeding:permissions-updated', async () => {
    await loadData();
    render();
});

if (window.pluggeding?.initialized) {
    init();
}
