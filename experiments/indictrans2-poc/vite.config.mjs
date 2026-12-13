import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

function serveStaticPrefix(prefix, dirPath) {
  const root = path.resolve(dirPath);
  return {
    name: `serve-${prefix.replace(/\W+/g, '')}`,
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        if (!cleanUrl.startsWith(prefix)) return next();
        const rel = decodeURIComponent(cleanUrl.slice(prefix.length));
        const full = path.resolve(root, rel);
        if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        if (full.endsWith('.mjs') || full.endsWith('.js')) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        } else if (full.endsWith('.wasm')) {
          res.setHeader('Content-Type', 'application/wasm');
        } else if (full.endsWith('.json')) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
        } else {
          res.setHeader('Content-Type', 'application/octet-stream');
        }
        res.setHeader('Content-Length', String(fs.statSync(full).size));
        fs.createReadStream(full).pipe(res);
      });
    },
  };
}

export default defineConfig({
  root: path.resolve('experiments/indictrans2-poc'),
  publicDir: false,
  plugins: [
    serveStaticPrefix('/ort/', 'public/ort'),
    serveStaticPrefix('/model/', 'public/models/indictrans2-indic-en-int8'),
  ],
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  server: {
    port: 4188,
    strictPort: true,
    fs: {
      allow: [path.resolve('.')],
    },
  },
});
