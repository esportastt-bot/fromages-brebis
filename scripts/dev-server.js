const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function resolveSafePath(urlPath) {
  let cleanPath = decodeURIComponent(String(urlPath || '/').split('?')[0]);
  if (cleanPath === '/' || cleanPath === '') {
    cleanPath = '/index.html';
  } else if (cleanPath === '/admin') {
    cleanPath = '/admin.html';
  } else if (cleanPath.endsWith('/')) {
    cleanPath = `${cleanPath}index.html`;
  }

  const candidate = path.resolve(ROOT_DIR, `.${cleanPath}`);
  if (candidate !== ROOT_DIR && !candidate.startsWith(ROOT_DIR + path.sep)) {
    return null;
  }
  return candidate;
}

function startDevServer(port = PORT) {
  const server = http.createServer((req, res) => {
    const filePath = resolveSafePath(req.url);
    if (!filePath) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Accès refusé');
    }

    let finalPath = filePath;
    if (fs.existsSync(finalPath) && fs.statSync(finalPath).isDirectory()) {
      finalPath = path.join(finalPath, 'index.html');
    }

    if (!fs.existsSync(finalPath) || !fs.statSync(finalPath).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Fichier introuvable');
    }

    const ext = path.extname(finalPath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    });
    if (req.method === 'HEAD') {
      return res.end();
    }
    return fs.createReadStream(finalPath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE' && require.main === module) {
        console.log('');
        console.log(`Le serveur d'apercu est deja en cours d'execution sur http://localhost:${port}`);
        console.log('Vous pouvez utiliser les onglets deja ouverts dans votre navigateur.');
        console.log('');
        return resolve(null);
      }
      return reject(err);
    });

    server.listen(port, HOST, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      if (require.main === module) {
        console.log('');
        console.log('======================================================');
        console.log('  La Bergerie des Collègues — Aperçu statique prêt !');
        console.log(`  Page client    : http://localhost:${actualPort}`);
        console.log(`  Espace pilotage: http://localhost:${actualPort}/admin.html`);
        console.log('======================================================');
        console.log('');
      }
      resolve(server);
    });
  });
}

if (require.main === module) {
  startDevServer(PORT);
}

module.exports = { startDevServer };
