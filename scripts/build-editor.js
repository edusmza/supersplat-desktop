// Clona (o actualiza) SuperSplat, le aplica los parches de la app de escritorio,
// lo compila y copia el resultado a ./editor
//
//   node scripts/build-editor.js            la versión fijada en SUPERSPLAT_VERSION
//   SUPERSPLAT_REF=main node scripts/...    otra etiqueta o rama (ej. la última)
//   node scripts/build-editor.js --no-pull  usar lo que ya está en vendor/
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'vendor', 'supersplat');
const out = path.join(root, 'editor');
const patchesDir = path.join(root, 'patches');
const repo = 'https://github.com/playcanvas/supersplat.git';
const versionFile = path.join(root, 'SUPERSPLAT_VERSION');
const ref = process.env.SUPERSPLAT_REF ||
    (fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : '');
console.log(`SuperSplat: ${ref || 'última versión (rama principal)'}`);

const run = (cmd, cwd = root) => {
    console.log(`> ${cmd}`);
    execSync(cmd, { cwd, stdio: 'inherit' });
};

// ---- 1. código fuente limpio de SuperSplat
if (!fs.existsSync(path.join(src, '.git'))) {
    fs.rmSync(src, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(src), { recursive: true });
    run(`git clone --depth 1 ${ref ? `--branch ${ref} ` : ''}${repo} "${src}"`);
} else {
    // descartar parches de una compilación anterior antes de actualizar
    run('git reset --hard --quiet', src);
    if (!process.argv.includes('--no-pull')) {
        if (ref) {
            run(`git fetch --depth 1 origin tag ${ref} || git fetch --depth 1 origin ${ref}`, src);
            run('git checkout --quiet --detach FETCH_HEAD', src);
        } else {
            run('git pull --ff-only', src);
        }
    }
}

// ---- 2. parches al código de SuperSplat (patches/*.patch)
const patches = fs.existsSync(patchesDir)
    ? fs.readdirSync(patchesDir).filter((f) => f.endsWith('.patch')).sort()
    : [];
for (const p of patches) {
    try {
        run(`git apply --whitespace=nowarn "${path.join(patchesDir, p)}"`, src);
    } catch {
        console.error(
            `\nNo se pudo aplicar el parche ${p}: la versión nueva de SuperSplat cambió ese código.\n` +
            'Hay que actualizar el parche (o borrarlo si SuperSplat ya corrigió el problema).\n'
        );
        process.exit(1);
    }
}

run('npm ci', src);

// ---- 3. parches a dependencias ya instaladas
// splat-transform comprime los armónicos esféricos (SOG / exportar HTML) con un
// k-means en la GPU, en tandas de hasta 512K puntos contra 64K centroides. En
// placas modestas una tanda puede pasar los ~2 s del watchdog de Windows (TDR),
// que reinicia la GPU: "[Device] is lost". Tandas más chicas evitan el reinicio
// con un costo despreciable (solo más envíos a la cola).
const ASSIGN_FROM = 'const assignSub = 512 * 1024;';
const ASSIGN_TO = 'const assignSub = 32 * 1024; // [supersplat-desktop] antes 512 * 1024 (watchdog de Windows)';
const stDist = path.join(src, 'node_modules', '@playcanvas', 'splat-transform', 'dist');
let patched = 0;
for (const file of ['index.mjs', 'index.cjs']) {
    const p = path.join(stDist, file);
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, 'utf8');
    if (text.includes(ASSIGN_FROM)) {
        fs.writeFileSync(p, text.replace(ASSIGN_FROM, ASSIGN_TO));
        patched++;
    }
}
if (patched === 0) {
    console.warn('AVISO: no se encontró el tamaño de tanda del k-means en splat-transform; no se ajustó.');
} else {
    console.log(`splat-transform: tamaño de tanda del k-means reducido (${patched} archivo/s)`);
}

// ---- 4. compilar y copiar
run('npm run build', src);

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(src, 'dist'), out, {
    recursive: true,
    filter: (p) => !p.endsWith('.map')
});

// quitar el script de limpieza de service workers de la web (no aplica en escritorio)
const indexPath = path.join(out, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8')
    .replace(/<!--[^]*?-->\s*<script>\s*navigator\.serviceWorker[^]*?<\/script>/, '');
fs.writeFileSync(indexPath, html);

console.log(`Editor copiado a ${out}`);
