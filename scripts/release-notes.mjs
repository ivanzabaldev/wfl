#!/usr/bin/env node
// Prints the CHANGELOG.md section of a version. Fails if the version is not valid, does not match
// package.json, or has no section.
// Usage: node scripts/release-notes.mjs 1.0.0
import { readFile } from 'node:fs/promises';

function fail(message) {
  console.error(`release-notes: ${message}`);
  process.exit(1);
}

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');
const version = process.argv[2] ?? '';
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) fail(`"${version}" is not a version`);

const pkg = JSON.parse(await read('package.json'));
if (pkg.version !== version) fail(`package.json has version ${pkg.version}, not ${version}`);

const sections = (await read('CHANGELOG.md')).split(/^## /m);
const section = sections.find((text) => text.startsWith(`[${version}]`));
const notes = section?.slice(section.indexOf('\n')).trim();
if (!notes) fail(`CHANGELOG.md has no notes under "## [${version}]"`);
console.log(notes);
