"""Tạo font Material Symbols rút gọn chỉ chứa icon thực sự dùng trong src/ (4 MB -> ~18 KB).

Chạy: python scripts/fonts/subset_icons.py node_modules/material-symbols/material-symbols-outlined.woff2 src/assets/fonts/material-symbols-outlined-subset.woff2 .
Cần fontTools; brotli.py cạnh file này dùng zlib của Node.js nên không cần cài gói brotli.
"""
import sys, re, glob, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding='utf-8')
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.varLib import instancer
src, out, root = sys.argv[1], sys.argv[2], sys.argv[3]
f = TTFont(src)
# Tên icon (chuỗi ligature) -> glyph đích, đọc từ bảng GSUB (một số tên là bí danh, khác tên glyph)
cmap = f.getBestCmap(); g2c = {g: chr(u) for u, g in cmap.items()}
lig = {}
for lk in f['GSUB'].table.LookupList.Lookup:
    for st in lk.SubTable:
        st = getattr(st, 'ExtSubTable', st)
        for first, ligs in getattr(st, 'ligatures', {}).items():
            for l in ligs:
                try: lig[''.join(g2c[g] for g in [first, *l.Component])] = l.LigGlyph
                except KeyError: pass
names = set(lig)
lits = set()
for p in glob.glob(root + '/src/**/*.ts*', recursive=True):
    if 'tests' in p: continue
    lits |= set(re.findall(r"['\"`]([a-z0-9_]{2,40})['\"`]", open(p, encoding='utf-8').read()))
icons = sorted(n for n in lits if n in names)
icon_glyphs = sorted({lig[n] for n in icons})
print('icons used', len(icons))
open(os.path.join(os.path.dirname(out), 'icons-used.txt'), 'w', newline='\n').write('\n'.join(icons))
# Giữ trục FILL (icon đặc/rỗng), cố định wght=400, GRAD=0, opsz=24 như CSS đang dùng
opts = subset.Options(); opts.layout_closure = False; opts.layout_features = ['*']; opts.flavor = 'woff2'; opts.name_IDs = ['*']; opts.notdef_outline = True
letters = [g for g in f.getGlyphOrder() if re.fullmatch(r'[a-z0-9_]|uni00[0-9A-F]{2}|underscore|zero|one|two|three|four|five|six|seven|eight|nine', g)]
s = subset.Subsetter(opts)
chars = [k for k in cmap if chr(k) in 'abcdefghijklmnopqrstuvwxyz0123456789_']
s.populate(glyphs=icon_glyphs, unicodes=chars)
s.subset(f)
axes = {a.axisTag for a in f['fvar'].axes}
f = instancer.instantiateVariableFont(f, {k: v for k, v in {'wght': 400, 'GRAD': 0, 'opsz': 24}.items() if k in axes})
f.flavor = 'woff2'; f.save(out)
print('glyphs kept', len(f.getGlyphOrder()), 'size', os.path.getsize(out))
