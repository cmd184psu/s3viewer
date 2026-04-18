#!/usr/bin/env node
// bundle.js - Concatenates compiled plain-JS files into a single browser IIFE
// Works because tsconfig uses module=none, so output is already plain statements.
const fs   = require('fs');
const path = require('path');

const order = ['types', 'ui', 'api', 'app'];
let bundle = '(function () {\n"use strict";\n\n';

for (const m of order) {
  const fp = path.join(__dirname, 'compiled', m + '.js');
  if (!fs.existsSync(fp)) { console.error('MISSING:', fp); process.exit(1); }
  bundle += `// === ${m}.ts ===\n`;
  bundle += fs.readFileSync(fp, 'utf8').trim();
  bundle += '\n\n';
}

bundle += '})();\n';

const out = path.join(__dirname, 'dist', 'app.js');
fs.writeFileSync(out, bundle);
console.log(`\u2705  dist/app.js written (${bundle.length} bytes)`);
