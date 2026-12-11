#!/usr/bin/env node
// The protocol bindings are JavaScript, so the TypeScript compiler does not
// copy them to dist; place them beside the compiled modules.
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(path.join(root, 'dist', 'proto'), { recursive: true });
copyFileSync(path.join(root, 'src', 'proto', 'proto.js'), path.join(root, 'dist', 'proto', 'proto.js'));
