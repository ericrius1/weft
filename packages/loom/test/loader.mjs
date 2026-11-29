// node --import ./test/loader.mjs: dist's imports are extensionless (written for bundlers); resolve them as Node needs
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
