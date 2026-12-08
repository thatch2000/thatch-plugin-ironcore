// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// Reading the cluster through Thatch (the frame's api): lists, kept for a
// few seconds so that a list's values and a page's views do not ask the
// same thing many times. A list that may not be read is empty, and says
// so in forbidden().

const TTL = 8000;
const cache = new Map();
const denied = new Set();

const META = 'application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1';

// listOf reads a list's items; [] when it cannot be read.
// metadataOnly: only names and labels (for Secrets: never a value).
export function listOf(api, path, { fresh = false, metadataOnly = false } = {}) {
  const key = `${metadataOnly ? 'm:' : ''}${path}`;
  const have = cache.get(key);
  if (!fresh && have && Date.now() - have.at < TTL) return have.p;
  const p = api.json(path, metadataOnly ? { accept: META } : {}).then((x) => {
    denied.delete(path);
    return Array.isArray(x && x.items) ? x.items : [];
  }, (e) => {
    if (e && (e.status === 403 || e.status === 401)) denied.add(path);
    return [];
  });
  cache.set(key, { at: Date.now(), p });
  return p;
}

// forbidden says whether the last read of a path was refused.
export const forbidden = (path) => denied.has(path);

// readOr reads one list and says whether it may: { items, denied }.
export async function readOr(api, path, opts) {
  const items = await listOf(api, path, opts);
  return { items, denied: forbidden(path) };
}

// nsOf is the namespace a step or view is for: the object's, the
// picker's, or '' for all.
export const nsOf = (x) => (x && ((x.object && x.object.metadata && x.object.metadata.namespace) || x.ns || x.namespace || (x.context && x.context.ns))) || '';

export function clearCache() { cache.clear(); denied.clear(); }
