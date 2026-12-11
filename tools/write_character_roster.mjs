import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {characterNames} from '../dist/creatures.js';

const output=process.argv[2];
mkdirSync(dirname(output),{recursive:true});
const roster=JSON.stringify(characterNames)+'\n';
writeFileSync(output,roster);
