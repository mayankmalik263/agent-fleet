// A factory is the pillars set up for one kind of work: who does it, how it moves, and the rows it is held to. Software is the default.
// Its parts are called what a room in Agently calls them. test/standard.test.mjs keeps the rows and STANDARD.md the same.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFactory } from './factory.mjs';

export const FACTORIES = fileURLToPath(new URL('../factories/', import.meta.url));
export const FACTORY = fileURLToPath(new URL('../factories/software/', import.meta.url));
const text = (name) => fs.readFileSync(FACTORY + name, 'utf8').replace(/\r\n/g, '\n');
/** The names of its pages: roles first, then workflows and what both build on. */
export const PAGES = ['roles', 'workflows', 'extensions'].flatMap((kind) => fs.readdirSync(FACTORY + kind).sort().map((f) => `${kind}/${f}`));
export const DEFAULT = readFactory(PAGES, text);
export const { standard: ROWS } = DEFAULT;
