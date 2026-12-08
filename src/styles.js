// SPDX-FileCopyrightText: Malte Janduda
// SPDX-License-Identifier: Apache-2.0

// The look of the plugin's views, on Thatch's theme variables (the frame
// gets them from the window, light or dark), and h(), which makes
// elements. Put into the frame's page as a style element.

export const CSS = `
:root { --i-line: var(--border-soft, #dde2e9); --i-sub: color-mix(in srgb, var(--panel2, #f0f2f6) 60%, transparent); --i-r: var(--radius, 10px); --i-rs: var(--radius-sm, 6px); }
.i { display: grid; gap: 14px; color: var(--text); }
.i * { box-sizing: border-box; }
.i-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.i-spread { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; }
.i-grow { flex: 1; min-width: 0; }
.i-muted { color: var(--muted); } .i-faint { color: var(--faint); }
.i-small { font-size: 12px; } .i-tiny { font-size: 11px; }
.i-mono { font-family: var(--mono); font-size: 12px; font-variant-ligatures: none; }
.i-num { font-variant-numeric: tabular-nums; }
.i-label { font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--muted); }
.i-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.i-link { color: var(--text); text-decoration: none; cursor: pointer; border-bottom: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); }
.i-link:hover { color: var(--accent); border-bottom-color: var(--accent); }

.i-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; display: inline-block; background: var(--faint); }
.i-dot.good { background: var(--ok); } .i-dot.bad { background: var(--danger); } .i-dot.warn { background: var(--warn); }
.i-dot.wait { background: var(--accent); animation: i-pulse 1.6s ease-in-out infinite; } .i-dot.sleep { background: var(--sleep); } .i-dot.off { background: var(--border); }
@keyframes i-pulse { 50% { opacity: .4; } }

.i-chip { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; border-radius: 999px; font-size: 12px; line-height: 1; white-space: nowrap;
  border: 1px solid var(--i-line); color: var(--muted); background: var(--panel); }
.i-chip.good { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 30%, transparent); background: color-mix(in srgb, var(--ok) 7%, var(--panel)); }
.i-chip.bad { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 30%, transparent); background: color-mix(in srgb, var(--danger) 7%, var(--panel)); }
.i-chip.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 35%, transparent); background: color-mix(in srgb, var(--warn) 8%, var(--panel)); }
.i-chip.wait { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 30%, transparent); background: color-mix(in srgb, var(--accent) 7%, var(--panel)); }
.i-chip.sleep { color: var(--sleep); border-color: color-mix(in srgb, var(--sleep) 30%, transparent); background: color-mix(in srgb, var(--sleep) 7%, var(--panel)); }

/* the head of a machine: its state, big, and its facts in a strip */
.i-hero { display: grid; gap: 14px; }
.i-hero-top { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.i-power { display: inline-flex; align-items: center; gap: 10px; }
.i-power-ring { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; border: 1px solid var(--i-line); background: var(--panel2); }
.i-power-ring svg { width: 16px; height: 16px; }
.i-power-ring.good { border-color: color-mix(in srgb, var(--ok) 40%, transparent); background: color-mix(in srgb, var(--ok) 10%, var(--panel)); color: var(--ok); }
.i-power-ring.sleep { color: var(--sleep); border-color: color-mix(in srgb, var(--sleep) 35%, transparent); background: color-mix(in srgb, var(--sleep) 8%, var(--panel)); }
.i-power-ring.wait { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 35%, transparent); background: color-mix(in srgb, var(--accent) 8%, var(--panel)); }
.i-power-ring.bad { color: var(--danger); }
.i-big { font-size: 17px; font-weight: 600; letter-spacing: -.01em; }
.i-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); border: 1px solid var(--i-line); border-radius: var(--i-rs); overflow: hidden; }
.i-strip > div { padding: 10px 12px; display: grid; gap: 3px; min-width: 0; border-right: 1px solid var(--i-line); }
.i-strip > div:last-child { border-right: 0; }
.i-strip dt { font-size: 11.5px; color: var(--muted); }
.i-strip dd { margin: 0; font-size: 13px; font-weight: 500; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.i-strip dd.i-mono { font-weight: 400; font-size: 12.5px; }

.i-facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px 22px; margin: 0; }
.i-fact { display: grid; gap: 3px; min-width: 0; align-content: start; }
.i-fact dt { font-size: 11.5px; color: var(--muted); }
.i-fact dd { margin: 0; font-size: 13px; min-width: 0; overflow-wrap: anywhere; }

.i-cmd { display: flex; align-items: center; gap: 8px; border: 1px solid var(--i-line); border-radius: var(--i-rs); padding: 6px 6px 6px 12px; background: var(--panel2); min-width: 0; }
.i-cmd code { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
.i-cmd .i-prompt { color: var(--faint); font-family: var(--mono); font-size: 12.5px; }

.i-btn { font: inherit; font-size: 12.5px; height: 28px; display: inline-flex; align-items: center; gap: 6px; padding: 0 11px; border-radius: var(--i-rs);
  border: 1px solid var(--border); background: var(--panel); color: var(--text); cursor: pointer; white-space: nowrap; }
.i-btn:hover:not(:disabled) { border-color: var(--accent); }
.i-btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink, #fff); }
.i-btn:disabled { opacity: .5; cursor: not-allowed; }
.i-btn.small { height: 24px; padding: 0 8px; font-size: 12px; }

.i-tablebox { border: 1px solid var(--i-line); border-radius: var(--i-rs); overflow: auto; }
.i-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.i-table th { text-align: left; font-weight: 500; color: var(--muted); font-size: 11.5px; padding: 7px 12px; border-bottom: 1px solid var(--i-line); white-space: nowrap; background: var(--i-sub); }
.i-table td { padding: 8px 12px; border-bottom: 1px solid var(--i-line); vertical-align: middle; }
.i-table tr:last-child td { border-bottom: 0; }
.i-table td.i-r, .i-table th.i-r { text-align: right; }

.i-section { display: grid; gap: 8px; }
.i-h { font-size: 13px; font-weight: 600; margin: 0; }
.i-note { border-radius: var(--i-rs); padding: 9px 12px; background: var(--i-sub); border: 1px solid var(--i-line); font-size: 12.5px; color: var(--muted); line-height: 1.55; }
.i-note b { color: var(--text); font-weight: 600; }
.i-note.warn { border-color: color-mix(in srgb, var(--warn) 35%, transparent); background: color-mix(in srgb, var(--warn) 6%, var(--panel)); }
.i-empty { padding: 18px; text-align: center; color: var(--muted); font-size: 12.5px; border: 1px dashed var(--i-line); border-radius: var(--i-rs); }

.i-meter { display: grid; gap: 5px; }
.i-meter-bar { height: 6px; border-radius: 3px; background: var(--panel2); overflow: hidden; position: relative; }
.i-meter-bar > i { position: absolute; inset: 0 auto 0 0; border-radius: 3px; background: var(--accent); }
.i-meter-bar.warn > i { background: var(--warn); } .i-meter-bar.bad > i { background: var(--danger); } .i-meter-bar.good > i { background: var(--ok); }
.i-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
.i-tile { border: 1px solid var(--i-line); border-radius: var(--i-rs); padding: 10px 12px; display: grid; gap: 2px; background: var(--panel); min-width: 0; }
.i-tile .i-v { font-size: 19px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
.i-tile .i-v small { font-size: 12px; font-weight: 500; color: var(--muted); margin-left: 3px; }

.i-heat { display: grid; gap: 1px; background: var(--i-line); border: 1px solid var(--i-line); border-radius: var(--i-rs); overflow: hidden; font-size: 12px; }
.i-heat > div { background: var(--panel); padding: 6px 10px; font-variant-numeric: tabular-nums; }
.i-heat .i-hd { background: var(--i-sub); color: var(--muted); font-size: 11.5px; }
.i-heat .i-cell { display: flex; align-items: center; gap: 8px; }
.i-heat .i-cell i { height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--ok) 60%, transparent); display: inline-block; }
.i-heat .i-cell.zero { color: var(--faint); }

/* the serial console */
.i-term { border-radius: var(--i-r); overflow: hidden; border: 1px solid #1f2430; background: #0d1117; color: #c9d1d9; display: grid; grid-template-rows: auto 1fr auto; min-height: 380px; }
.i-term-bar { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: #161b22; border-bottom: 1px solid #1f2430; font-size: 12px; color: #8b949e; }
.i-term-bar .i-dots { display: inline-flex; gap: 6px; } .i-term-bar .i-dots i { width: 10px; height: 10px; border-radius: 50%; background: #30363d; display: inline-block; }
.i-term-bar b { color: #c9d1d9; font-weight: 500; font-family: var(--mono); }
.i-term-body { padding: 14px 16px; font-family: var(--mono); font-size: 12.5px; line-height: 1.6; white-space: pre-wrap; overflow: auto; }
.i-term-body .c { color: #6e7681; } .i-term-body .g { color: #3fb950; } .i-term-body .y { color: #d29922; } .i-term-body .b { color: #79c0ff; }
.i-term-body .cursor { display: inline-block; width: 8px; height: 15px; background: #c9d1d9; vertical-align: -2px; opacity: .35; }
.i-term-foot { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: #161b22; border-top: 1px solid #1f2430; font-size: 12px; color: #8b949e; }
.i-term-foot .i-btn { background: #21262d; border-color: #30363d; color: #c9d1d9; }
.i-term-foot .i-btn.primary { background: #238636; border-color: #2ea043; color: #fff; }
.i-steps { margin: 0; padding-left: 18px; display: grid; gap: 4px; font-size: 12.5px; color: var(--muted); }
.i-steps code { color: var(--text); }
`;

// useStyles puts the plugin's style into the frame's page, once.
export function useStyles(doc = document) {
  if (doc.getElementById('i-style')) return;
  const s = doc.createElement('style');
  s.id = 'i-style';
  s.textContent = CSS;
  doc.head.append(s);
}

// h makes an element: h('div.i-row', { title }, child, …). Children are
// nodes, text, or arrays of them; null and false are left out. Never
// HTML: text is text.
export function h(spec, attrs, ...kids) {
  const [tag, ...cls] = String(spec).split('.');
  const e = document.createElement(tag || 'div');
  if (cls.length) e.className = cls.join(' ');
  let children = kids;
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) children = [attrs, ...kids];
  else {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = [e.className, v].filter(Boolean).join(' ');
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : String(v));
    }
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  children.forEach(add);
  return e;
}

// svg makes a small icon of a path (the power symbol, a copy sign).
export function svg(d) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  for (const p of [].concat(d)) {
    const e = document.createElementNS(ns, 'path');
    e.setAttribute('d', p);
    s.append(e);
  }
  return s;
}

export const ICON = {
  power: ['M12 3v9', 'M6.3 7.3a8 8 0 1 0 11.4 0'],
  copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
  terminal: ['M4 17l6-6-6-6', 'M12 19h8'],
};
