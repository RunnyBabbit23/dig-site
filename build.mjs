// Bundles src/ and three.js into one offline page: dist/index.html
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const out = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'safari16', write: false, legalComments: 'inline' });
const js = out.outputFiles[0].text.replaceAll('</script', '<\\/script');
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', readFileSync('src/index.html', 'utf8').replace('/*GAME*/', () => js));
console.log(`dist/index.html ${(js.length / 1024).toFixed(0)} KB`);
