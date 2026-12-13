import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

function copyDirSync(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function serveReadOnlyStaticDirs() {
  const dirs = [
    { prefix: '/starter-kit/', root: path.resolve('starter-kit') },
    { prefix: '/benchmarks/', root: path.resolve('benchmarks') },
  ];

  const middleware = (req, res, next) => {
    const cleanUrl = (req.url || '').split('?')[0];
    for (const { prefix, root } of dirs) {
      if (!cleanUrl.startsWith(prefix)) continue;
      const rel = decodeURIComponent(cleanUrl.slice(prefix.length));
      const full = path.resolve(root, rel);
      if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      res.setHeader('Content-Type', full.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8');
      fs.createReadStream(full).pipe(res);
      return;
    }
    next();
  };

  return {
    name: 'locallingo-readonly-assets',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
    writeBundle() {
      copyDirSync(path.resolve('starter-kit'), path.resolve('dist/starter-kit'));
      if (fs.existsSync(path.resolve('benchmarks/evaluation-results.json'))) {
        copyDirSync(path.resolve('benchmarks'), path.resolve('dist/benchmarks'));
      }
      for (const doc of ['THIRD_PARTY_NOTICES.md', 'MODELS.md']) {
        if (fs.existsSync(path.resolve(doc))) {
          fs.copyFileSync(path.resolve(doc), path.resolve('dist', doc));
        }
      }
      const tfLicense = path.resolve('node_modules/@huggingface/transformers/LICENSE');
      if (fs.existsSync(tfLicense)) {
        fs.copyFileSync(tfLicense, path.resolve('dist/APACHE-2.0-TRANSFORMERS-LICENSE.txt'));
      }
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  plugins: [serveReadOnlyStaticDirs()],
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
