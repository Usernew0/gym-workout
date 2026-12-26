#!/usr/bin/env python3
"""Segment each muscle out of the anatomy plates themselves.

The plates are greyscale anatomical illustrations whose muscles are separated
by drawn boundary lines. This script seeds every muscle (and every non-muscle
region: head, hands, briefs, knees, shins, feet) and floods the plate with a
multi-source Dijkstra whose step cost rises with the local image gradient, so
region borders settle on the artwork's own drawn lines instead of on a
hand-approximated blob. The result is one mask per muscle per view, in the
plate's exact pixel coordinates, embedded as PNG data URIs in
src/components/gym/anatomy/muscleMasks.ts (text, so the files can be pushed
through the GitHub connector), plus a traced outline per muscle for the
selection ring and hit testing (src/components/gym/anatomy/muscleShapes.ts).

Re-run after replacing a plate or adjusting a seed:
    python3 scripts/segment-muscles.py
Needs numpy, scipy, Pillow. Seeds are plate pixel coordinates; F/B mirror a
viewer-left point around the plate midline. The front calves are seeded per
side because the artwork's legs are not symmetric.
"""
import base64
import heapq
import io
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_closing, gaussian_filter, label as cc_label

ROOT = Path(__file__).resolve().parent.parent
PLATES = ROOT / 'src/assets/anatomy'
MASKS_TS = ROOT / 'src/components/gym/anatomy/muscleMasks.ts'
SHAPES = ROOT / 'src/components/gym/anatomy/muscleShapes.ts'
# Plate placement inside the BodyMap viewBox (0 0 535 1000); outlines are
# emitted in viewBox coordinates, masks stay in plate pixels and are placed
# with the same x/y/width/height as the plate image.
OFFSET = {'front': (0, 2.5), 'back': (7, 3.5)}
ORDER = {
    'front': ['adductors', 'biceps', 'calves', 'chest', 'core', 'forearms',
              'neck', 'quads', 'shoulders', 'traps'],
    'back': ['adductors', 'back', 'calves', 'forearms', 'glutes',
             'hamstrings', 'neck', 'shoulders', 'traps', 'triceps'],
}

def mir(mid, pts): return pts+[(2*mid-x,y) for x,y in pts]
F=lambda pts: mir(262,pts)
B=lambda pts: mir(260,pts)
FRONT={
 'other':[(262,60),(262,95),(262,122),(262,132),(350,760),(348,820),(345,880),(355,840)]+F([(215,85),(238,128),(70,455),(62,430),
   (105,275),(100,310),(185,662),(185,700),(180,760),(182,820),(198,855),
   (185,925),(185,965),(262,462),(262,492)]),
 'neck':F([(242,148),(248,170)]),
 'traps':F([(205,158),(185,170),(225,150)]),
 'shoulders':F([(140,200),(125,225),(150,240),(170,205)]),
 # Chest includes the serratus digitations under the lower/lateral pec: they
 # are part of the lower-chest wall the member sees, and leaving them in
 # 'other' made the lower chest look half-delineated.
 'chest':F([(235,195),(215,205),(210,245),(240,225),(185,230),(245,185),(250,210),
   (178,262),(172,292),(185,285),(188,312),(195,270)]),
 'biceps':F([(145,260),(140,295),(135,320),(142,338)]),
 'forearms':F([(90,355),(80,395),(125,375),(115,415),(78,428)]),
 'core':[(262,340)]+F([(240,300),(240,340),(240,380),(240,415),(205,320),(200,365),(205,405)]),
 'quads':F([(175,500),(160,545),(215,520),(205,600),(170,600),(198,482),(188,640),(160,580),(210,625),(180,470),(215,475)]),
 'adductors':F([(245,510),(248,555),(240,530),(238,575),(242,600),(235,495)]),
 'calves':[(148,750),(212,755),(155,795),(210,800),(380,760),(375,800),(312,755),(315,800),(305,760),
   (322,730),(318,780),(325,820),(205,730),(225,820),(300,820)],
}
BACK={
 'other':[(260,60),(260,95),(260,122)]+B([(215,85),(233,128),(62,455),(55,430),
   (160,390),(190,680),(205,872),(190,925),(190,965)]),
 'neck':[(260,160)]+B([(248,148)]),
 'traps':[(260,170),(260,215),(260,260),(260,300)]+B([(215,175),(235,205),(195,190)]),
 'shoulders':B([(140,210),(125,235),(160,200)]),
 'triceps':B([(120,275),(115,315),(130,340)]),
 'forearms':B([(85,360),(75,405),(100,390),(72,430),(65,390)]),
 'back':B([(200,270),(205,320),(225,375),(245,395),(185,300),(220,410),(205,420)]),
 'glutes':B([(210,475),(205,505),(165,485),(170,525),(185,455),(245,440)]),
 'hamstrings':B([(195,565),(200,615),(230,580),(175,600),(170,560),(160,560),(163,545),(168,590),(158,520)]),
 'adductors':B([(243,575),(245,625)]),
 'calves':B([(195,740),(225,745),(200,785),(228,790),(208,828)]),
}

def segment(view, seeds):
    plate=np.asarray(Image.open(PLATES / f'{view}.png').convert('L'),dtype=np.float32)
    mask=np.asarray(Image.open(PLATES / f'{view}-mask.png'))[:,:,3]>10
    h,w=plate.shape
    blur=gaussian_filter(plate,1.2)
    gy,gx=np.gradient(blur)
    grad=np.hypot(gx,gy)
    cost=1.0+np.minimum((grad/5.0)**2,80.0)
    labels=list(seeds.keys())
    lab=np.zeros((h,w),dtype=np.int16)
    dist=np.full((h,w),1e18,dtype=np.float64)
    heap=[]
    for i,name in enumerate(labels,1):
        for (x,y) in seeds[name]:
            if mask[y,x] and dist[y,x]>0:
                dist[y,x]=0; lab[y,x]=i; heapq.heappush(heap,(0.0,y,x))
    while heap:
        d,y,x=heapq.heappop(heap)
        if d>dist[y,x]: continue
        l=lab[y,x]
        for ny,nx in ((y-1,x),(y+1,x),(y,x-1),(y,x+1)):
            if 0<=ny<h and 0<=nx<w and mask[ny,nx]:
                nd=d+cost[ny,nx]
                if nd<dist[ny,nx]-1e-9:
                    dist[ny,nx]=nd; lab[ny,nx]=l
                    heapq.heappush(heap,(nd,ny,nx))
    return plate,mask,lab,labels


def trace(mask):
    """Moore-Neighbour boundary of one component, as (x, y) plate pixels."""
    m = np.pad(mask, 1)
    ys, xs = np.nonzero(m)
    start = (ys[0], xs[0])
    dirs = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]
    path, cur, back = [start], start, 6
    for _ in range(200000):
        for k in range(8):
            d = (back + 1 + k) % 8
            ny, nx = cur[0] + dirs[d][0], cur[1] + dirs[d][1]
            if m[ny, nx]:
                back, cur = (d + 4) % 8, (ny, nx)
                break
        else:
            break
        if cur == start:
            break
        path.append(cur)
    return [(x - 1, y - 1) for y, x in path]


def simplify(pts, eps=1.4):
    """Douglas-Peucker."""
    if len(pts) <= 2:
        return pts
    a = np.array(pts[0], float)
    b = np.array(pts[-1], float)
    ab = b - a
    length = np.hypot(*ab)
    dmax, idx = 0.0, 0
    for i in range(1, len(pts) - 1):
        p = np.array(pts[i], float)
        d = abs(np.cross(ab, p - a)) / length if length else np.hypot(*(p - a))
        if d > dmax:
            dmax, idx = d, i
    if dmax > eps:
        return simplify(pts[:idx + 1], eps)[:-1] + simplify(pts[idx:], eps)
    return [pts[0], pts[-1]]


def outline(mask, offset):
    """One SVG path: every component of the muscle, in viewBox coordinates."""
    closed = binary_closing(mask, structure=np.ones((3, 3)))
    comps, count = cc_label(closed)
    parts = []
    for c in range(1, count + 1):
        comp = comps == c
        if comp.sum() < 80:
            continue
        pts = simplify(trace(comp))
        ox, oy = offset
        d = f'M {pts[0][0] + ox:.1f} {pts[0][1] + oy:.1f}'
        d += ''.join(f' L {x + ox:.1f} {y + oy:.1f}' for x, y in pts[1:])
        parts.append(d + ' Z')
    return ' '.join(parts)


def main():
    mask_lines = [
        "import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';",
        '',
        '/**',
        ' * One mask per muscle per view, segmented from the plate itself',
        ' * (scripts/segment-muscles.py) and embedded as PNG data URIs so the',
        ' * repository stays text-only for connector pushes. The pixels are the',
        " * plate's own coordinates; BodyMap places each mask at the plate's",
        ' * exact geometry. Generated file: adjust seeds in the script, not here.',
        ' */',
        "export const MUSCLE_MASKS: Record<'front' | 'back', Partial<Record<MuscleId, string>>> = {",
    ]
    lines = [
        "import type { MuscleId } from '../../../lib/exerciseCatalog/taxonomy';",
        '',
        '/**',
        ' * One outline per muscle, traced from the segmentation of the plate itself',
        ' * (scripts/segment-muscles.py): the border follows the boundary line drawn',
        ' * in the artwork, at plate resolution. Used for the selection ring and hit',
        ' * testing; the colour fill uses the matching mask in muscleMasks.ts,',
        ' * placed at the plate\'s exact geometry.',
        ' * Generated file: adjust seeds in the script, not here.',
        ' */',
        "export const MUSCLE_SHAPES: Record<'front' | 'back', Partial<Record<MuscleId, string>>> = {",
    ]
    for view, seeds in (('front', FRONT), ('back', BACK)):
        plate, mask, lab, labels = segment(view, seeds)
        lines.append(f'  {view}: {{')
        mask_lines.append(f'  {view}: {{')
        for name in ORDER[view]:
            m = lab == (labels.index(name) + 1)
            alpha = gaussian_filter(m.astype(np.float32), 0.7)
            rgba = np.zeros((*m.shape, 4), dtype=np.uint8)
            rgba[..., :3] = 255
            rgba[..., 3] = np.clip(alpha * 255, 0, 255).astype(np.uint8)
            buf = io.BytesIO()
            Image.fromarray(rgba).save(buf, format='PNG')
            b64 = base64.b64encode(buf.getvalue()).decode()
            mask_lines.append(f"    {name}: 'data:image/png;base64,{b64}',")
            lines.append(f"    {name}: '{outline(m, OFFSET[view])}',")
            print(view, name, int(m.sum()), 'px')
        lines.append('  },')
        mask_lines.append('  },')
    lines.append('};')
    mask_lines.append('};')
    SHAPES.write_text('\n'.join(lines) + '\n')
    MASKS_TS.write_text('\n'.join(mask_lines) + '\n')
    print('wrote', SHAPES, 'and', MASKS_TS)


if __name__ == '__main__':
    main()
