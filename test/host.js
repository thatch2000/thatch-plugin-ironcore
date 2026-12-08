// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// Thatch's own modules, when a Thatch 0.4 checkout is at THATCH_SRC (or
// ../thatch): the manifest's validator, templates, predicates and the
// forms' derived fields, as Thatch runs them. Without one, the tests
// that need them are skipped.

import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const src = [process.env.THATCH_SRC, path.join(root, '..', 'thatch')].filter(Boolean)
  .map((p) => path.resolve(root, p)).find((p) => fs.existsSync(path.join(p, 'src', 'plugin-host', 'schemafrom.js')));

export const host = src
  ? {
    src,
    plugins: await import(path.join(src, 'src', 'plugins.js')),
    template: await import(path.join(src, 'src', 'plugin-host', 'template.js')),
    predicate: await import(path.join(src, 'src', 'plugin-host', 'predicate.js')),
    schemafrom: await import(path.join(src, 'src', 'plugin-host', 'schemafrom.js')),
    skills: fs.existsSync(path.join(src, 'src', 'plugin-host', 'skills.js')) ? await import(path.join(src, 'src', 'plugin-host', 'skills.js')) : null,
  }
  : null;

export const needsHost = host ? {} : { skip: 'no Thatch 0.4 checkout (set THATCH_SRC)' };
