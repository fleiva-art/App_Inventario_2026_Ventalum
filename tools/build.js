// Genera las dos versiones de la pantalla a partir de web/index.html:
//  - apps-script/Index.html: para la app dentro de Google (librerías desde CDN, usa google.script.run).
//  - dist/: para GitHub Pages (librerías locales y config.js con la URL del servicio).
// Uso: node tools/build.js [URL_DEL_SERVICIO]
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(raiz, 'web/index.html'), 'utf8');
// Logo: si existe web/logo.png, .jpg o .svg se incrusta en la página (sirve igual dentro de Google y en GitHub Pages).
const tiposLogo = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml' };
const logo = Object.keys(tiposLogo).map(e => path.join(raiz, 'web/logo.' + e)).find(f => fs.existsSync(f));
if (logo) {
  const datos = 'data:' + tiposLogo[path.extname(logo).slice(1)] + ';base64,' + fs.readFileSync(logo).toString('base64');
  html = html.replace("var LOGO_SRC = '';", "var LOGO_SRC = '" + datos + "';");
}
const bloque = /<!--LIBS-->[\s\S]*?<!--\/LIBS-->/;
if (!bloque.test(html)) throw new Error('No se encontró el bloque LIBS');
const cdn = '<script src="https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js"></script>\n' +
  '<script src="https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"></script>';
fs.writeFileSync(path.join(raiz, 'apps-script/Index.html'), html.replace(bloque, cdn));
const dist = path.join(raiz, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'lib'), { recursive: true });
fs.writeFileSync(path.join(dist, 'index.html'), html);
fs.readdirSync(path.join(raiz, 'web/lib')).forEach(f => fs.copyFileSync(path.join(raiz, 'web/lib', f), path.join(dist, 'lib', f)));
const url = process.argv[2] || (fs.readFileSync(path.join(raiz, 'web/config.js'), 'utf8').match(/API_URL = '([^']*)'/) || [])[1] || '';
fs.writeFileSync(path.join(dist, 'config.js'), "window.API_URL = '" + url + "';\n");
fs.writeFileSync(path.join(dist, '.nojekyll'), '');
['manifest.json', 'icono-192.png', 'icono-512.png'].forEach(f => { if (fs.existsSync(path.join(raiz, 'web', f))) fs.copyFileSync(path.join(raiz, 'web', f), path.join(dist, f)); });
console.log('apps-script/Index.html y dist/ generados. API_URL =', url || '(vacía)', '· Logo:', logo ? path.basename(logo) : 'no hay (poner web/logo.png)');
