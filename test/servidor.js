// Servidor local para probar la pantalla contra el backend simulado.
// Uso: node test/servidor.js <datos2025.json> [puerto]
const http = require('http'), fs = require('fs'), path = require('path');
const datos = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const { ctx, hojas } = require('./mock').crearEntorno(datos);
// En el servidor de prueba nadie tiene que cambiar el PIN (salvo con FORZAR_PIN=1)
if (!process.env.FORZAR_PIN) hojas['Config'].d.find(f => f[0] === 'PIN inicial')[1] = 'sin-pin-inicial';
ctx.menuPrepararInventario();
if (process.env.SIMULAR) ctx.menuSimular2025();
if (process.env.DEMO) {
  // Datos de demostración: cierra reconteos en 0 y justifica con distintos motivos.
  const an = ctx.apiLogin('9001', '1234').token;
  ctx.apiUrgente(an).recontar.slice(0, 40).forEach(x => ctx.apiCerrarArticulo(an, x.clave));
  const motivos = ['M01', 'M02', 'M01', 'M01', 'M02'];
  ctx.apiUrgente(an).justificar.forEach((x, i) => ctx.apiJustificar(an, { clave: x.clave, motivo: motivos[i % motivos.length],
    detalle: i % 2 ? 'Consumo de producción sin notificar la semana del 30/11' : 'Se contaron cajas en lugar de unidades en la primera ronda' }));
  hojas['Config'].d.find(f => f[0] === 'Aprobaciones habilitadas')[1] = 'SI';
}
const dist = path.join(__dirname, '../dist');
const tipos = { '.html': 'text/html', '.js': 'application/javascript' };
http.createServer((req, res) => {
  if (req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => { res.setHeader('Content-Type', 'application/json'); res.end(ctx.doPost({ postData: { contents: body } })); });
    return;
  }
  if (req.url === '/config.js') { res.end("window.API_URL = '/api';"); return; }
  const f = path.join(dist, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!fs.existsSync(f)) { res.statusCode = 404; res.end(); return; }
  res.setHeader('Content-Type', tipos[path.extname(f)] || 'text/plain');
  res.end(fs.readFileSync(f));
}).listen(Number(process.argv[3] || 8787), () => console.log('Servidor listo'));
