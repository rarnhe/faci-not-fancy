import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startApplication} from './application.ts';

// Bundled entry: import.meta.url points to dist/main.js, not the source tree.
const ROOT=fileURLToPath(new URL('.',import.meta.url));
const assets=process.env.FACI_ASSETS?resolve(process.env.FACI_ASSETS):join(ROOT,'assets');
startApplication(assets,ROOT).catch(e=>{console.error(e);process.exitCode=1});
