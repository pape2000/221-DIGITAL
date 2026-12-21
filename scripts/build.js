'use strict';
/* Construit l'application (espace client + éditeur + administration) dans app/assets. */
const esbuild = require('esbuild');
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, '..', 'app', 'assets');
fs.mkdirSync(out, { recursive: true });
esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'src', 'main.jsx')],
  bundle: true, minify: true, sourcemap: false, format: 'esm', target: ['es2020'],
  outfile: path.join(out, 'app.js'), jsx: 'automatic', loader: { '.js': 'jsx' },
  define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'none',
});
fs.copyFileSync(path.join(__dirname, '..', 'src', 'app.css'), path.join(out, 'app.css'));
fs.copyFileSync(path.join(__dirname, '..', 'lib', 'render', 'index.js'), path.join(out, 'render.js'));
const size = (f) => (fs.statSync(path.join(out, f)).size / 1024).toFixed(0) + ' Ko';
console.log('app.js', size('app.js'), '· app.css', size('app.css'));
