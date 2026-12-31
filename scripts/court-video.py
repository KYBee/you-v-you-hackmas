#!/usr/bin/env python3
"""You v. You demo video: a drawn courtroom re-enactment of the third run on Sprites (2026-12-29/attempt-3).
Every number, date, event and quoted diary line is from that run. All art is drawn here with Skia.
usage: python3 scripts/court-video.py out.mp4   (needs skia-python, numpy, ffmpeg, and the Inter and Caladea fonts)
       python3 scripts/court-video.py --sheet out.png 0,12.5,40   (sample frames)
"""
import math, subprocess, sys
from multiprocessing import Pool
import numpy as np
import skia

W = H = 1080; FPS = 30
INK, PAPER, CREAM = 0xFF1D1D1F, 0xFFFFFDF7, 0xFFFFF1D6
RED, GREEN, GOLD, MUTED = 0xFFB3122E, 0xFF1F6B3A, 0xFFE2A72E, 0xFF55555A
WALL, WALL2, WOOD, WOOD2, WOOD3 = 0xFFF6E3C2, 0xFFEFD6AC, 0xFF8A5430, 0xFF6E4023, 0xFFA96B40
SKIN, HAIR, WHITE = 0xFFF0C39B, 0xFF3A2A22, 0xFFFFFFFF
F = '/usr/share/fonts/opentype/inter/'
_tf = {}
def tf(k):
    if k not in _tf:
        _tf[k] = skia.Typeface.MakeFromFile({
            'serif': '/usr/share/fonts/truetype/crosextra/Caladea-Bold.ttf',
            'serifi': '/usr/share/fonts/truetype/crosextra/Caladea-BoldItalic.ttf',
            'b': F+'Inter-Bold.otf', 'sb': F+'Inter-SemiBold.otf', 'm': F+'Inter-Medium.otf',
            'x': F+'InterDisplay-ExtraBold.otf', 'blk': F+'InterDisplay-Black.otf'}[k])
    return _tf[k]
def font(k, s):
    f = skia.Font(tf(k), s); f.setSubpixel(True); f.setEdging(skia.Font.Edging.kAntiAlias); return f
def P(c, w=None, a=1.0, dash=None, cap=True):
    p = skia.Paint(AntiAlias=True, Color=c)
    if a < 1: p.setAlphaf(max(0, a) * ((c >> 24) / 255))
    if w:
        p.setStyle(skia.Paint.kStroke_Style); p.setStrokeWidth(w)
        if cap: p.setStrokeCap(skia.Paint.kRound_Cap); p.setStrokeJoin(skia.Paint.kRound_Join)
        if dash: p.setPathEffect(skia.DashPathEffect.Make(dash, 0))
    return p
def clamp(x, a=0., b=1.): return max(a, min(b, x))
def seg(t, a, b): return clamp((t - a) / (b - a))
def ease(x): return 1 - (1 - x) ** 3
def io(x): return x * x * (3 - 2 * x)
def back(x):
    c = 1.70158; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2 if x > 0 else 0
def lerp(a, b, x): return a + (b - a) * x

def tw(s, k, z): return font(k, z).measureText(s)
def text(c, s, x, y, k, z, col=INK, al='c', a=1.0):
    f = font(k, z); w = f.measureText(s)
    x0 = x - w / 2 if al == 'c' else x - w if al == 'r' else x
    c.drawString(s, x0, y, f, P(col, a=a)); return w
def wrap(s, k, z, mw):
    out, cur = [], ''
    for w in s.split():
        n = (cur + ' ' + w).strip()
        if tw(n, k, z) > mw and cur: out.append(cur); cur = w
        else: cur = n
    return out + [cur]
def para(c, s, x, y, k, z, mw, col=INK, al='c', lh=1.22):
    for i, l in enumerate(wrap(s, k, z, mw)): text(c, l, x, y + i * z * lh, k, z, col, al)
def rr(c, x, y, w, h, r, p): c.drawRoundRect(skia.Rect.MakeXYWH(x, y, w, h), r, r, p)
def box(c, x, y, w, h, fill=WHITE, line=INK, lw=5, r=16, dash=None, shadow=True):
    if shadow: rr(c, x + 7, y + 9, w, h, r, P(0x33000000))
    rr(c, x, y, w, h, r, P(fill)); rr(c, x, y, w, h, r, P(line, lw, dash=dash, cap=not dash))
class pop:
    """scale-in about a point"""
    def __init__(s, c, x, y, k, rot=0): s.c, s.x, s.y, s.k, s.r = c, x, y, max(k, 1e-3), rot
    def __enter__(s):
        s.c.save(); s.c.translate(s.x, s.y); s.c.rotate(s.r); s.c.scale(s.k, s.k); s.c.translate(-s.x, -s.y)
    def __exit__(s, *a): s.c.restore()

def tag(c, s, x, y, col=INK, solid=True, z=24, al='l'):
    w = tw(s, 'b', z) + 24; h = z * 1.5
    if al == 'c': x -= w / 2
    if solid: rr(c, x, y, w, h, 6, P(col))
    else: rr(c, x, y, w, h, 6, P(WHITE)); rr(c, x, y, w, h, 6, P(col, 3, dash=[8, 6], cap=False))
    text(c, s, x + w / 2, y + h * .5 + z * .36, 'b', z, WHITE if solid else col); return w

def knit(c, y=0, h=40):
    c.drawRect(skia.Rect.MakeXYWH(0, y, W, h), P(RED))
    for i in range(-1, 46):
        p = skia.Path(); x = i * 24
        p.moveTo(x, y); p.lineTo(x + 12, y + 14); p.lineTo(x + 24, y); p.close(); c.drawPath(p, P(PAPER))
        q = skia.Path(); q.moveTo(x + 12, y + 18); q.lineTo(x + 19, y + 25); q.lineTo(x + 12, y + 32); q.lineTo(x + 5, y + 25); q.close(); c.drawPath(q, P(CREAM))
    c.drawRect(skia.Rect.MakeXYWH(0, y + h, W, 7), P(GREEN))

def dumbbell(c, x, y, s=1., rot=0):
    c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s)
    c.drawLine(-46, 0, 46, 0, P(0xFF77777F, 12))
    for d in (-1, 1):
        rr(c, d * 50 - 11, -34, 22, 68, 7, P(INK)); rr(c, d * 72 - 8, -24, 16, 48, 6, P(0xFF44444A))
    c.restore()
def page(c, x, y, s=1., rot=0, lines=4, prog=1.):
    c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s)
    rr(c, -36, -46, 72, 92, 7, P(WHITE)); rr(c, -36, -46, 72, 92, 7, P(INK, 5))
    for i in range(lines):
        k = clamp(prog * lines - i)
        if k > 0: c.drawLine(-22, -26 + i * 18, -22 + 44 * (k if i < lines - 1 else k * .6), -26 + i * 18, P(GREEN if i == 0 else 0xFF8A8A90, 6))
    c.restore()

def you(c, x, y, s, sweater, face=1, rh=None, lh=None, mouth='flat', brow=0, legs=False, look=0, bob=0, front=None):
    """One person, always the same head. (x, y) = bottom of the sweater. face: +1 looks right, -1 left."""
    c.save(); c.translate(x, y); c.scale(s, s)
    if legs:
        for d in (-1, 1):
            c.drawLine(d * 30, -8, d * 32, 92, P(0xFF2F3A56, 44)); rr(c, d * 32 - (22 if d < 0 else 30) + (0 if d < 0 else 4), 92, 56, 28, 13, P(INK))
    c.translate(0, bob)
    # body
    b = skia.Path(); b.moveTo(-74, 0); b.cubicTo(-80, -80, -86, -150, -46, -164); b.lineTo(46, -164); b.cubicTo(86, -150, 80, -80, 74, 0); b.close()
    c.drawPath(b, P(sweater)); c.save(); c.clipPath(b, doAntiAlias=True)
    for yy, col in ((-112, CREAM), (-84, WHITE)):
        z = skia.Path(); z.moveTo(-100, yy)
        for i in range(17): z.lineTo(-100 + i * 13, yy + (0 if i % 2 else 13))
        c.drawPath(z, P(col, 6))
    c.drawRect(skia.Rect.MakeXYWH(-100, -16, 200, 20), P(0x33000000)); c.restore()
    c.drawPath(b, P(INK, 5))
    # neck and head
    rr(c, -20, -190, 40, 40, 14, P(SKIN)); rr(c, -34, -174, 68, 22, 11, P(sweater)); rr(c, -34, -174, 68, 22, 11, P(INK, 4))
    hy = -244
    c.drawOval(skia.Rect.MakeXYWH(-64, hy - 74, 128, 140), P(HAIR))
    c.drawOval(skia.Rect.MakeXYWH(-54, hy - 56, 108, 118), P(SKIN))
    f = skia.Path(); f.moveTo(-58, hy - 12); f.cubicTo(-56, hy - 74, 50, hy - 86, 58, hy - 12)
    f.cubicTo(40, hy - 44, 4 * face + 10, hy - 48, -8 * face, hy - 42); f.cubicTo(-30, hy - 40, -48, hy - 32, -58, hy - 12); f.close(); c.drawPath(f, P(HAIR))
    ox = face * 11 + look
    for d in (-1, 1):
        c.drawCircle(ox + d * 20, hy + 2, 6.5, P(INK))
        c.drawLine(ox + d * 20 - 10, hy - 16 - d * brow * face * 0 + (-brow if d < 0 else -brow) * .3, ox + d * 20 + 10, hy - 16 + brow * (1 if d < 0 else -1) * .5, P(HAIR, 5))
        c.drawCircle(ox + d * 32, hy + 20, 9, P(0x55E0645A))
    m = skia.Path(); mx, my = ox, hy + 28
    if mouth == 'open': c.drawOval(skia.Rect.MakeXYWH(mx - 11, my - 8, 22, 20), P(0xFF7A1F25))
    else:
        d = {'smile': 9, 'flat': 0, 'sad': -9}[mouth]; m.moveTo(mx - 14, my - d * .3); m.quadTo(mx, my + d, mx + 14, my - d * .3); c.drawPath(m, P(INK, 5))
    # arms
    for side, hand in ((-1, lh), (1, rh)):
        hand = hand or (side * 86, -40)
        sx, sy = side * 62, -138
        mxx, myy = (sx + hand[0]) / 2 + side * 26, (sy + hand[1]) / 2 + 22
        p = skia.Path(); p.moveTo(sx, sy); p.quadTo(mxx, myy, *hand)
        c.drawPath(p, P(INK, 42)); c.drawPath(p, P(sweater, 33)); c.drawCircle(*hand, 19, P(INK)); c.drawCircle(*hand, 15, P(SKIN))
    if front: front(c)
    c.restore()

def caption(c, s, t0, t, link=None):
    c.drawRect(skia.Rect.MakeXYWH(0, 868, W, 212), P(INK)); c.drawRect(skia.Rect.MakeXYWH(0, 868, W, 7), P(GOLD))
    k = ease(seg(t, t0, t0 + .3)); z = 58
    ls = s.split('\n') if '\n' in s else wrap(s, 'serif', z, 990)
    if len(ls) > 1 and '\n' not in s:
        mw = 990
        while len(wrap(s, 'serif', z, mw - 10)) == len(ls): mw -= 10
        ls = wrap(s, 'serif', z, mw)
    y = 940 + (0 if len(ls) > 1 else 30)
    if link: y = 940; text(c, link, W / 2, 1006 + (1 - k) * 18, 'b', 50, GOLD, a=k)
    for i, l in enumerate(ls): text(c, l, W / 2, y + i * 62 + (1 - k) * 18, 'serif', z, WHITE, a=k)
    text(c, 'Drawn re-enactment of a real run  ·  Demo calendar, fictional events', W / 2, 1064, 'sb', 31, 0xFFDEDEE2)

def room(c, seal=True):
    c.drawRect(skia.Rect.MakeWH(W, H), P(WALL))
    for i in range(0, 12, 2): c.drawRect(skia.Rect.MakeXYWH(i * 98 - 40, 0, 98, 720), P(WALL2))
    c.drawRect(skia.Rect.MakeXYWH(0, 700, W, 180), P(WOOD3)); c.drawRect(skia.Rect.MakeXYWH(0, 700, W, 12), P(WOOD2))
def garland(c, t):
    p = skia.Path(); p.moveTo(-10, 60)
    for i in range(4): p.quadTo(i * 275 + 130, 128, i * 275 + 265, 60)
    c.drawPath(p, P(GREEN, 13))
    for i in range(16):
        u = (i + .5) / 16 * 4; n = int(u); f = u - n
        x = (1 - f) ** 2 * (n * 275 - 10) + 2 * f * (1 - f) * (n * 275 + 130) + f * f * (n * 275 + 265); y = (1 - f) ** 2 * 60 + 2 * f * (1 - f) * 128 + f * f * 60
        on = .55 + .45 * math.sin(t * 4 + i * 1.9)
        c.drawCircle(x, y + 9, 9, P([RED, GOLD, 0xFFFFFFFF][i % 3])); c.drawCircle(x, y + 9, 16, P([RED, GOLD, 0xFFFFFFFF][i % 3], a=.28 * on))

def podium(c, x, name, col):
    p = skia.Path(); p.moveTo(x - 128, 716); p.lineTo(x + 128, 716); p.lineTo(x + 112, 868); p.lineTo(x - 112, 868); p.close()
    c.drawPath(p, P(WOOD)); c.drawPath(p, P(INK, 5)); rr(c, x - 146, 694, 292, 32, 8, P(WOOD2)); rr(c, x - 146, 694, 292, 32, 8, P(INK, 5))
    w = max(180, tw(name, 'serif', 40) + 36); rr(c, x - w / 2, 752, w, 66, 8, P(CREAM)); rr(c, x - w / 2, 752, w, 66, 8, P(col, 5)); text(c, name, x, 798, 'serif', 40)

def scoreboard(c, x, val, col, hot=0., lead=False):
    w, h = 210, 142; x0 = x - w / 2; y = 128
    with pop(c, x, y + h / 2, 1 + .13 * hot):
        box(c, x0, y, w, h, fill=INK, line=GOLD if lead else 0xFF6A6A70, lw=8, r=18); text(c, str(val), x, y + 110, 'blk', 112, WHITE)

LX, RX = 190, 890
def court(c, t, a, b, ga=None, gb=None, ha=0, hb=0, talk=None):
    room(c); garland(c, t)
    ga = ga or {}; gb = gb or {}
    sw = math.sin(t * 3) * 3
    you(c, LX, 742, 1.18, RED, 1, bob=sw, **ga); you(c, RX, 742, 1.18, GREEN, -1, bob=-sw, **gb)
    podium(c, LX, 'Gym', RED); podium(c, RX, 'Blog draft', GREEN)
    scoreboard(c, LX, a, RED, ha, a > b); scoreboard(c, RX, b, GREEN, hb, b > a)

def bubble(c, s, side, k, y=330, w=520, z=52):
    if k <= 0: return
    x = 292 if side < 0 else 788 - w; ls = wrap(s, 'serif', z, w - 50); h = len(ls) * z * 1.12 + 46
    with pop(c, x if side < 0 else x + w, y + h / 2, back(k)):
        p = skia.Path(); ty = y + h * .55 + 40
        if side < 0: p.moveTo(x + 5, y + h * .4); p.lineTo(x - 36, ty); p.lineTo(x + 30, y + h * .75)
        else: p.moveTo(x + w - 5, y + h * .4); p.lineTo(x + w + 36, ty); p.lineTo(x + w - 30, y + h * .75)
        p.close(); q = skia.Path(); q.addRoundRect(skia.Rect.MakeXYWH(x, y, w, h), 26, 26); q = skia.Op(q, p, skia.PathOp.kUnion_PathOp)
        c.save(); c.translate(7, 9); c.drawPath(q, P(0x33000000)); c.restore(); c.drawPath(q, P(WHITE)); c.drawPath(q, P(INK, 5))
        for i, l in enumerate(ls): text(c, l, x + w / 2, y + 30 + z * .8 + i * z * 1.12, 'serif', z)

def stamp(c, s, x, y, k, col, z=64, rot=-7):
    if k <= 0: return
    w = tw(s, 'blk', z) + 56
    with pop(c, x, y, lerp(2.3, 1, ease(k)), rot):
        rr(c, x - w / 2, y - z * .72, w, z * 1.44, 12, P(PAPER, a=clamp(k * 2))); rr(c, x - w / 2, y - z * .72, w, z * 1.44, 12, P(col, 9, a=clamp(k * 2)))
        text(c, s, x, y + z * .36, 'blk', z, col, a=clamp(k * 2))
def plus(c, s, x, t, t0, col):
    k = seg(t, t0, t0 + 1.5)
    if 0 < k < 1: text(c, s, x, 344 - 8 * ease(k), 'blk', 68, col, a=clamp((1 - k) * 3))

# ---------- scenes (seconds) ----------
T = dict(hook=0, fork=5.2, days=11.0, court=16.0, no=19.8, last=24.4, wait=29.6, imag=33.4, verdict=36.8, end=43.0)

def s_hook(c, t):
    room(c); garland(c, t)
    text(c, "Can't choose?", W / 2, 222, 'serif', 96); text(c, 'Take yourself to court.', W / 2, 316, 'serif', 80, RED)
    k = 1 + .07 * math.sin(math.pi * seg(t, .5, .9)); k2 = 1 + .07 * math.sin(math.pi * seg(t, 1.0, 1.4))
    look = 8 * math.sin(t * 2.2)
    you(c, W / 2, 740, 1.12, 0xFF4B5F86, 1 if look > 0 else -1, look=look * .3, brow=6, mouth='flat', rh=(78, -210 + 3 * math.sin(t * 5)), lh=(-88, -36), legs=True)
    for (x, kk, name, l1, l2, col) in ((205, k, 'Gym', '100 min', 'put off twice', RED), (875, k2, 'Blog draft', '120 min', 'due Sat, Jan 2', GREEN)):
        if kk > 0:
            with pop(c, x, 560, kk, math.sin(t * 2 + x) * 1.2):
                box(c, x - 170, 390, 340, 390, line=col, lw=8, r=24)
                (dumbbell(c, x, 472, 1.25, 8 * math.sin(t * 3)) if name == 'Gym' else page(c, x, 474, 1.15, 4 * math.sin(t * 3)))
                text(c, name, x, 602, 'serif', 58); text(c, l1, x, 668, 'sb', 42); text(c, l2, x, 726, 'sb', 40, MUTED)
    caption(c, 'Two tasks. One free evening.' if t > 2.2 else 'An agent that puts your choices on trial.', 2.2 if t > 2.2 else -1, t)

def screen(c, x, y, w, h, col, k=1.):
    """a computer: monitor plus stand"""
    c.drawRect(skia.Rect.MakeXYWH(x + w / 2 - 34, y + h, 68, 44), P(0xFF77777F)); rr(c, x + w / 2 - 120, y + h + 36, 240, 22, 10, P(INK))
    rr(c, x - 14, y - 14, w + 28, h + 28, 26, P(INK)); rr(c, x, y, w, h, 14, P(PAPER)); rr(c, x, y, w, h, 14, P(col, 7))

def s_fork(c, t):
    u = t - T['fork']; room(c)
    text(c, 'Your agent, forked in two', W / 2, 130, 'serif', 74)
    k = io(seg(u, 1.2, 2.3)); dx = 262 * k; blue = 0xFF4B5F86
    mix = lambda a, b, q: 0xFF000000 | sum(int(lerp(a >> n & 255, b >> n & 255, q)) << n for n in (16, 8, 0))
    for d, col in ((-1, RED), (1, GREEN)) if k > 0 else ((0, blue),):
        x = W / 2 + d * dx; col = mix(blue, col, k)
        with pop(c, x, 480, back(seg(u, 0, .4))):
            screen(c, x - 220, 250, 440, 440, col)
            c.save(); c.clipRect(skia.Rect.MakeXYWH(x - 214, 256, 428, 428))
            you(c, x, 690, 1.15, col, -1 if d > 0 else 1, mouth='smile' if k > .5 else 'flat', bob=3 * math.sin(t * 4 + d), brow=4 * abs(d)); c.restore()
    if u > 2.5:
        for x, s, col, d in ((W / 2 - 262, 'Goes to the gym', RED, 0), (W / 2 + 262, 'Writes the blog', GREEN, .25)):
            q = back(seg(u, 2.5 + d, 2.9 + d))
            if q > 0:
                with pop(c, x, 800, q): rr(c, x - 205, 766, 410, 74, 14, P(col)); text(c, s, x, 818, 'b', 44, WHITE)
    caption(c, 'Two forks,\non two Fly.io Sprites.' if u > 1.5 else 'One clean Sprite checkpoint.', T['fork'] + 1.5 if u > 1.5 else T['fork'], t)

def s_days(c, t):
    u = t - T['days']; room(c)
    text(c, 'Tuesday night, twice', W / 2, 122, 'serif', 74)
    lift = abs(math.sin(u * 2.6))
    for i, (x, col, tm, q) in enumerate(((278, RED, '21:00', '“the deadline feels tight, though legs feel good.”'), (802, GREEN, '20:30', '“writes most of the blog draft in one stretch”'))):
        k = ease(seg(u, -.1 + i * .12, .3 + i * .12))
        if k <= 0: continue
        with pop(c, x, 480, k):
            c.save(); r = skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(x - 240, 160, 480, 390), 24, 24); c.drawRRect(r, P(0xFF26304A)); c.clipRRect(r, doAntiAlias=True)
            for n in range(9): c.drawCircle(x - 215 + (n * 137) % 440, 185 + (n * 71) % 150, 3 + n % 3, P(0xFFF7E9B0, a=.5 + .5 * math.sin(u * 3 + n)))
            c.drawRect(skia.Rect.MakeXYWH(x - 240, 500, 480, 60), P(0xFF3C4768))
            if i == 0:
                hy = -120 - 150 * lift
                you(c, x, 545, 1.02, RED, 1, rh=(104, hy), lh=(-104, hy), mouth='smile' if lift > .5 else 'flat')
                for d in (-1, 1): dumbbell(c, x + d * 106, 545 + hy * 1.02, .62)
            else:
                you(c, x, 520, 1.0, GREEN, -1, rh=(44, -34 + 5 * math.sin(u * 22)), lh=(-44, -34 - 5 * math.sin(u * 22)), mouth='smile')
                c.drawRect(skia.Rect.MakeXYWH(x - 240, 500, 480, 60), P(WOOD)); rr(c, x - 92, 440, 184, 66, 8, P(0xFFC9CCD4)); rr(c, x - 92, 440, 184, 66, 8, P(INK, 5))
                page(c, x + 172, 440, .95, 5, 5, clamp(u / 4))
            c.restore(); c.drawRRect(r, P(INK, 6))
            rr(c, x - 222, 178, 128, 52, 10, P(PAPER)); text(c, tm, x - 158, 216, 'x', 40)
            box(c, x - 240, 576, 480, 262, line=INK, lw=5, r=18, dash=[14, 10])
            tag(c, 'IMAGINED', x - 216, 594, INK, solid=False, z=26)
            para(c, q, x, 692, 'serifi', 43, 440)
    caption(c, 'Each one imagines a different evening.', T['days'], t)

def s_court(c, t):
    u = t - T['court']
    p = math.sin(u * 7) * 8
    court(c, t, 24, 20, dict(rh=(130, -170 + p), mouth='open' if math.sin(u * 14) > 0 else 'flat', brow=10), dict(lh=(-130, -170 - p), mouth='open' if math.sin(u * 14 + 2) > 0 else 'flat', brow=10), ha=1 - ease(seg(u, .3, .9)) if u > .3 else 0)
    k = back(seg(u, .2, .6))
    if k > 0:
        with pop(c, W / 2, 440, k):
            text(c, 'YOU', W / 2, 372, 'serif', 130, RED); text(c, 'v.', W / 2, 470, 'serifi', 88); text(c, 'YOU', W / 2, 590, 'serif', 130, GREEN)
    text(c, 'before', W / 2, 180, 'b', 40, MUTED); text(c, 'the trial', W / 2, 226, 'b', 40, MUTED)
    caption(c, 'Then they go to court.\nThe gym is ahead, 24 to 20.', T['court'], t)

def calcard(c, x, y, w, h, k, day, title, when, col=RED, lab='REAL'):
    if k <= 0: return
    with pop(c, x + w / 2, y + h / 2, back(k)):
        box(c, x, y, w, h, r=20); c.save(); c.clipRRect(skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(x, y, w, h), 20, 20), doAntiAlias=True)
        c.drawRect(skia.Rect.MakeXYWH(x, y, w, 70), P(col)); c.restore(); rr(c, x, y, w, h, 20, P(INK, 5))
        text(c, day, x + 22, y + 51, 'b', 42, WHITE, 'l'); tag(c, lab, x + w - 116, y + 15, INK, z=27)
        text(c, title, x + 24, y + 138, 'serif', 60, INK, 'l'); text(c, when, x + 24, y + 194, 'sb', 40, MUTED, 'l')

def s_no(c, t):
    u = t - T['no']; hit = u > 2.6
    court(c, t, 24, 20, dict(rh=(118, -190 + 6 * math.sin(u * 8)) if not hit else (84, -60), mouth=('open' if math.sin(u * 14) > 0 else 'flat') if not hit else 'sad', brow=10 if not hit else -8),
          dict(mouth='flat' if not hit else 'smile', lh=(-84, -60)))
    bubble(c, 'I haven’t been lately!', -1, seg(u, .15, .5), y=296, w=470)
    calcard(c, 306, 484, 468, 214, seg(u, 1.4, 1.8), 'Sun, Dec 27', 'Gym', '10:00–11:00')
    stamp(c, 'REJECTED', W / 2, 770, seg(u, 2.6, 2.85), RED, 70)
    if u > 2.6:
        with pop(c, LX, 306, back(seg(u, 2.8, 3.1))): text(c, '+0', LX, 330, 'blk', 60, RED)
    caption(c, 'The calendar connector shows\na gym session on Sunday.' if u > 1.4 else 'The gym makes its case.', T['no'] + 1.4 if u > 1.4 else T['no'], t)

def count(a, b, k): return int(round(lerp(a, b, ease(k))))
def s_last(c, t):
    u = t - T['last']; hit = u > 2.9
    court(c, t, 24, count(20, 35, seg(u, 2.9, 3.4)), dict(mouth='flat' if not hit else 'sad'), dict(lh=(-118, -190 + 6 * math.sin(u * 8)), mouth='open' if math.sin(u * 14) > 0 and not hit else 'smile', brow=8), hb=math.sin(math.pi * seg(u, 2.9, 3.5)))
    bubble(c, 'This is my last chance!', 1, seg(u, .15, .5), y=296, w=470)
    k = seg(u, 1.0, 1.4)
    if k > 0:
        with pop(c, W / 2, 590, back(k)):
            box(c, 306, 476, 468, 236, r=20); tag(c, 'REAL', 642, 488, z=25); text(c, 'After Tuesday', 326, 520, 'b', 34, INK, 'l')
            for i, d in enumerate(('Wed 30', 'Thu 31', 'Fri 1', 'Sat 2')):
                x = 322 + i * 110; text(c, d, x + 52, 566, 'b', 27, MUTED); rr(c, x, 580, 104, 112, 8, P(0xFFF1F1F3))
            q = ease(seg(u, 1.5, 1.9)); rr(c, 322, 584, 104 * q, 104, 8, P(GOLD, a=q))
            q2 = ease(seg(u, 1.9, 2.5)); rr(c, 432, 584, 324 * q2, 104, 8, P(0xFF7FA3D1, a=1 if q2 else 0))
            if q > .9: text(c, 'party', 374, 646, 'b', 34)
            if q2 > .9: text(c, 'family trip', 594, 646, 'b', 36)
    stamp(c, 'UPHELD', W / 2, 776, seg(u, 2.8, 3.05), GREEN, 70)
    plus(c, '+15', RX, t, T['last'] + 2.9, GREEN)
    caption(c, 'After Tuesday, there’s no room\nleft before the deadline.' if u > 1.2 else 'Now the blog draft.', T['last'] + 1.2 if u > 1.2 else T['last'], t)

def s_wait(c, t):
    u = t - T['wait']; hit = u > 1.9
    court(c, t, 24, count(35, 45, seg(u, 1.9, 2.4)), dict(mouth='flat'), dict(lh=(-128, -150 + 6 * math.sin(u * 8)), mouth='open' if math.sin(u * 14) > 0 and not hit else 'smile', brow=6), hb=math.sin(math.pi * seg(u, 1.9, 2.5)))
    bubble(c, 'And the gym can wait.', 1, seg(u, .05, .35), y=296, w=470)
    calcard(c, 306, 484, 468, 214, seg(u, .8, 1.15), 'Sun, Jan 3', 'Gym fits here', '07:00–08:40', GREEN, 'FREE')
    stamp(c, 'UPHELD', W / 2, 770, seg(u, 1.8, 2.05), GREEN, 70)
    plus(c, '+10', RX, t, T['wait'] + 1.9, GREEN)
    caption(c, 'The gym still fits on Sunday, January 3.', T['wait'], t)

def s_imag(c, t):
    u = t - T['imag']; k = seg(u, 1.1, 1.7)
    court(c, t, count(24, 34, k), count(45, 50, k), dict(mouth='smile' if u > 1.1 else 'flat'), dict(mouth='smile'), ha=math.sin(math.pi * k), hb=math.sin(math.pi * k))
    q = back(seg(u, .1, .5))
    if q > 0:
        with pop(c, W / 2, 510, q):
            box(c, 312, 330, 456, 356, r=22, dash=[16, 11]); tag(c, 'IMAGINED', W / 2, 352, z=32, solid=False, al='c')
            text(c, 'Claims from the', W / 2, 452, 'serifi', 46); text(c, 'imagined evenings', W / 2, 504, 'serifi', 46)
            text(c, 'Gym', 424, 578, 'b', 40, RED); text(c, '+10', 424, 654, 'blk', 74, RED); text(c, 'Blog', 656, 578, 'b', 40, GREEN); text(c, '+5', 656, 654, 'blk', 74, GREEN)
    caption(c, 'Imagination counts for\n10 points at most, per side.', T['imag'], t)

def gavel(c, x, y, rot):
    c.save(); c.translate(x, y); c.rotate(rot)
    c.drawLine(0, 0, 250, 0, P(INK, 40)); c.drawLine(0, 0, 250, 0, P(WOOD3, 29))
    rr(c, -56, -98, 112, 196, 18, P(WOOD)); rr(c, -56, -98, 112, 196, 18, P(INK, 7))
    for yy in (-76, 56): c.drawRect(skia.Rect.MakeXYWH(-56, yy, 112, 20), P(GOLD))
    c.restore()

def s_verdict(c, t):
    u = t - T['verdict']; room(c)
    if u < 1.0:
        garland(c, t); q = seg(u, .1, .42) ** 2; hit = u > .42
        sh = 9 * math.sin(u * 90) * (1 - seg(u, .42, .75)) if hit else 0
        c.save(); c.translate(0, sh)
        rr(c, 270, 706, 400, 66, 14, P(WOOD2)); rr(c, 270, 706, 400, 66, 14, P(INK, 7))
        gavel(c, 470, lerp(420, 606, q), lerp(-52, 0, q))
        if hit:
            for a in range(-160, -10, 25):
                r = 170 + 120 * ease(seg(u, .42, .8)); A = math.radians(a)
                c.drawLine(470 + math.cos(A) * r * 1.4, 700 + math.sin(A) * r * .7, 470 + math.cos(A) * (r + 70) * 1.4, 700 + math.sin(A) * (r + 70) * .7, P(RED, 14, a=1 - seg(u, .7, 1.)))
        c.restore(); text(c, 'The court rules', W / 2, 250, 'serif', 100)
    else:
        k = .7 + .3 * ease(seg(u, .95, 1.3))
        with pop(c, W / 2, 460, k):
            x, y, w, h = 70, 74, 940, 762
            rr(c, x + 9, y + 12, w, h, 6, P(0x33000000)); c.drawRect(skia.Rect.MakeXYWH(x, y, w, h), P(WHITE)); c.drawRect(skia.Rect.MakeXYWH(x, y, w, h), P(INK, 6, cap=False)); c.drawRect(skia.Rect.MakeXYWH(x + 13, y + 13, w - 26, h - 26), P(INK, 4, cap=False))
            text(c, 'DO THIS', 118, 152, 'b', 38, MUTED, 'l'); text(c, 'Blog draft', 116, 262, 'serif', 124, INK, 'l'); text(c, '20:15 – 22:15', 116, 366, 'serif', 98, INK, 'l'); text(c, 'Tue, Dec 29', 118, 426, 'sb', 44, MUTED, 'l')
            page(c, 880, 226, 1.45, 5 + 3 * math.sin(t * 2.4), 4, seg(u, 1.4, 2.4))
            for bx, name, a, b, win in ((116, 'Gym', 24, 34, 0), (550, 'Blog draft', 20, 50, 1)):
                rr(c, bx, 462, 414, 232, 4, P(WHITE)); rr(c, bx, 462, 414, 232, 4, P(GREEN if win else INK, 11 if win else 5))
                cx = bx + 207; text(c, name, cx, 522, 'serif', 48)
                v = str(count(a, b, seg(u, 1.05, 1.7))); wa = tw(str(a), 'sb', 56); wv = tw(str(b), 'blk', 120); tot = wa + 88 + wv; x0 = cx - tot / 2
                text(c, str(a), x0, 624, 'sb', 56, MUTED, 'l'); xx = x0 + wa + 18; c.drawLine(xx, 605, xx + 46, 605, P(MUTED, 6)); c.drawLine(xx + 46, 605, xx + 32, 592, P(MUTED, 6)); c.drawLine(xx + 46, 605, xx + 32, 618, P(MUTED, 6))
                text(c, v, x0 + wa + 88, 638, 'blk', 120, INK, 'l')
                if win and u > 1.7: text(c, 'CHOSEN', cx, 680, 'b', 30, GREEN)
            text(c, 'Gym next: Sun, Jan 3, 07:00–08:40', W / 2, 776, 'sb', 43)
    if u > 2.5: caption(c, 'You v. You, on Fly.io Sprites.', T['verdict'] + 2.5, t, 'github.com/KYBee/you-v-you-hackmas')
    else: caption(c, 'One thing to do, with a start and end time.' if u > 1 else 'Verdict!', T['verdict'] + (1 if u > 1 else 0), t)

SC = [('hook', s_hook), ('fork', s_fork), ('days', s_days), ('court', s_court), ('no', s_no), ('last', s_last), ('wait', s_wait), ('imag', s_imag), ('verdict', s_verdict)]
def frame(t):
    s = skia.Surface(W, H); c = s.getCanvas(); fn = [f for n, f in SC if t >= T[n]][-1]
    fn(c, t); knit(c)
    return s.makeImageSnapshot()
def raw(i): return frame(i / FPS).toarray(colorType=skia.kRGBA_8888_ColorType).tobytes()
if __name__ == '__main__':
    if sys.argv[1] == '--sheet':
        ts = [float(x) for x in sys.argv[3].split(',')]; n = 3; z = 640
        S = skia.Surface(n * z, math.ceil(len(ts) / n) * z); c = S.getCanvas()
        for i, t in enumerate(ts): c.drawImageRect(frame(t), skia.Rect.MakeXYWH(i % n * z, i // n * z, z - 6, z - 6), skia.SamplingOptions(skia.CubicResampler.Mitchell()))
        S.makeImageSnapshot().save(sys.argv[2], skia.kPNG)
    else:
        n = int(T['end'] * FPS)
        ff = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-movflags', '+faststart', sys.argv[1]], stdin=subprocess.PIPE)
        with Pool(4) as p:
            for b in p.imap(raw, range(n), 8): ff.stdin.write(b)
        ff.stdin.close(); print('frames', n, 'ffmpeg', ff.wait())
