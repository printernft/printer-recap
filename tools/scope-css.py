# Scope recap.css under .rc so it can live next to printer.fyi's fyi.css.
# Drops page-level rules printer.fyi already owns (body, header, footer, toast, root vars).
def split_top(sel):
    out, depth, cur = [], 0, ''
    for ch in sel:
        if ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        if ch == ',' and depth == 0:
            out.append(cur)
            cur = ''
        else:
            cur += ch
    out.append(cur)
    return [p.strip() for p in out]

import re, sys

src, out = sys.argv[1], sys.argv[2]
css = open(src, encoding='utf-8').read()
css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)

DROP = re.compile(r'^(\*|body|main|a|h1, h2, h3, p|button, input|:focus-visible|\.sr-only|\.top\b.*|\.brand\b.*|\.tag|\.cta\b.*|\.foot\b.*|\.toast\b.*|\.top-nav\b.*)$')

def blocks(s):
    i, n = 0, len(s)
    while i < n:
        j = s.find('{', i)
        if j < 0: break
        sel = s[i:j].strip()
        depth, k = 1, j + 1
        while depth and k < n:
            if s[k] == '{': depth += 1
            elif s[k] == '}': depth -= 1
            k += 1
        yield sel, s[j + 1:k - 1]
        i = k

def scope(sel):
    parts = split_top(sel)
    if all(DROP.match(p) for p in parts): return None
    return ', '.join((p if p.startswith('.rc') else '.rc ' + p) for p in parts if not DROP.match(p))

res = []
for sel, body in blocks(css):
    if sel.startswith('@font-face') or sel.startswith('@keyframes'):
        res.append(f'{sel} {{{body}}}')
    elif sel.startswith(':root'):
        continue
    elif sel.startswith('@media'):
        inner = []
        for s2, b2 in blocks(body):
            sc = scope(s2)
            if sc: inner.append(f'  {sc} {{{b2}}}')
        if inner: res.append(sel + ' {\n' + '\n'.join(inner) + '\n}')
    else:
        sc = scope(sel)
        if sc: res.append(f'{sc} {{{body}}}')
open(out, 'w', encoding='utf-8', newline='\n').write('/* generated from recap.css by tools/scope-css.py: edit recap.css */\n' + '\n'.join(res) + '\n')
print(len(res), 'rules')
