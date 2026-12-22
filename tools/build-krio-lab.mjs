// Build one portable offline file. No audio, participant details or scores enter the repository.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const prompts = JSON.parse(readFileSync(new URL('../tests/fixtures/krio-shop.json', import.meta.url), 'utf8'));
if (prompts.length !== 100 || new Set(prompts.map(p => p.text)).size !== 100) throw new Error('Expected 100 distinct prompts');
const template = readFileSync(new URL('./krio-lab.template.html', import.meta.url), 'utf8');
const dest = resolve(process.argv[2] ?? 'Kopor-Krio-Lab.html');
const encoded = JSON.stringify(prompts).replaceAll('<', '\\u003c');
writeFileSync(dest, template.replace('/*PHRASES*/[]', () => encoded));
console.log(dest);
