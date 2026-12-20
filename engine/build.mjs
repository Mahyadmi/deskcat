import * as esbuild from 'esbuild';
import fs from 'fs';
const r = await esbuild.build({ entryPoints: ['src/engine.js'], bundle: true, format: 'iife', minify: true, write: false,
  loader: { '.glb': 'binary' }, target: ['safari16'], legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync('src/index.template.html', 'utf8').replace('/*__BUNDLE__*/', () => js);
fs.writeFileSync('dist/index.html', html);
console.log('dist/index.html', (html.length/1024/1024).toFixed(2), 'MB');
