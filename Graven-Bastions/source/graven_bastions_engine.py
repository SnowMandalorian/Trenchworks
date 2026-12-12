"""
Graven Bastions — Chunked Slab SDF Geometry Engine for Trenchworks
Generates candidate Gothic siege terrain tiles with strict release gates
compatible with Trenchworks physical specifications (120x120mm, Z-up mm).
Uses interior-only Z-slab evaluation, analytic Manifold chassis and local facet relaxation.
"""
import struct
import json
from pathlib import Path
from chassis import assemble
from relax import relax_interior
import numpy as np
from skimage.measure import marching_cubes

# =============================================================================
# Trenchworks Physical Contract Constants (AGENTS.md / profile.ts)
# =============================================================================
TILE_SIZE_MM = 120.0
HALF_TILE_MM = 60.0
FLOOR_MM = 4.0
MIN_SOLID_FLOOR_MM = 1.6
TRENCH_WIDTH_MM = 58.0
HALF_TRENCH_MM = 29.0
WALL_HEIGHT_MM = 36.0
BERM_TOP_MM = FLOOR_MM + WALL_HEIGHT_MM  # 40.0 mm
EDGE_KEEP_OUT_MM = 5.0
BOTTOM_CHAMFER_MM = 0.4

MAGNET_SOCKET_DIAMETER_MM = 6.3
MAGNET_SOCKET_RADIUS_MM = MAGNET_SOCKET_DIAMETER_MM / 2.0  # 3.15 mm
MAGNET_SOCKET_DEPTH_MM = 2.3
MAGNET_EDGE_OFFSET_MM = 45.0
MAGNET_CENTER_HEIGHT_MM = 12.0

F32 = np.float32


# =============================================================================
# Vectorized SDF Primitives (Negative = Solid, Positive = Air)
# =============================================================================
def sd_box(X, Y, Z, cx, cy, cz, hx, hy, hz):
    qx = np.abs(X - F32(cx)) - F32(hx)
    qy = np.abs(Y - F32(cy)) - F32(hy)
    qz = np.abs(Z - F32(cz)) - F32(hz)
    outside = np.sqrt(
        np.maximum(qx, F32(0.0))**2
        + np.maximum(qy, F32(0.0))**2
        + np.maximum(qz, F32(0.0))**2
    )
    inside = np.minimum(np.maximum(qx, np.maximum(qy, qz)), F32(0.0))
    return outside + inside


def sd_box_bounds(X, Y, Z, x0, x1, y0, y1, z0, z1):
    return sd_box(
        X, Y, Z,
        (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5,
        (x1 - x0) * 0.5, (y1 - y0) * 0.5, (z1 - z0) * 0.5,
    )


def sd_rot_box(X, Y, Z, cx, cy, cz, hx, hy, hz, yaw_deg=0.0, pitch_deg=0.0, r_bevel=0.35):
    """Rotated beveled box for realistic fallen masonry blocks & rubble."""
    dx = X - F32(cx)
    dy = Y - F32(cy)
    dz = Z - F32(cz)
    cyw, syw = F32(np.cos(np.deg2rad(yaw_deg))), F32(np.sin(np.deg2rad(yaw_deg)))
    rx = dx * cyw + dy * syw
    ry = -dx * syw + dy * cyw
    if abs(pitch_deg) > 1e-3:
        cp, sp = F32(np.cos(np.deg2rad(pitch_deg))), F32(np.sin(np.deg2rad(pitch_deg)))
        rx2 = rx * cp + dz * sp
        rz = -rx * sp + dz * cp
        rx = rx2
    else:
        rz = dz
    qx = np.abs(rx) - F32(max(hx - r_bevel, 0.2))
    qy = np.abs(ry) - F32(max(hy - r_bevel, 0.2))
    qz = np.abs(rz) - F32(max(hz - r_bevel, 0.2))
    outside = np.sqrt(
        np.maximum(qx, F32(0.0))**2
        + np.maximum(qy, F32(0.0))**2
        + np.maximum(qz, F32(0.0))**2
    )
    inside = np.minimum(np.maximum(qx, np.maximum(qy, qz)), F32(0.0))
    body=outside+inside-F32(r_bevel)
    if 39.0<=cz<=45.0 or 4.5<=cz<=8.0:
        ground=37.5 if cz>39 else 2.2
        # Projected footprint of yaw/pitch-rotated stone; settle lower half in earth.
        ux=dx*cyw+dy*syw;uy=-dx*syw+dy*cyw
        span=hx*abs(float(np.cos(np.deg2rad(pitch_deg))))+hz*abs(float(np.sin(np.deg2rad(pitch_deg))))
        skirt=np.maximum(np.maximum(np.abs(ux)-F32(span),np.abs(uy)-F32(hy)),np.maximum(F32(ground)-Z,Z-F32(cz)))
        body=np.minimum(body,skirt)
    return body


def sd_rot_cyl(X, Y, Z, cx, cy, cz, r, half_len, yaw_deg=0.0, pitch_deg=0.0):
    """Fallen/tilted cylindrical column drum (local axis along X before rotation)."""
    dx = X - F32(cx)
    dy = Y - F32(cy)
    dz = Z - F32(cz)
    cyw, syw = F32(np.cos(np.deg2rad(yaw_deg))), F32(np.sin(np.deg2rad(yaw_deg)))
    rx = dx * cyw + dy * syw
    ry = -dx * syw + dy * cyw
    if abs(pitch_deg) > 1e-3:
        cp, sp = F32(np.cos(np.deg2rad(pitch_deg))), F32(np.sin(np.deg2rad(pitch_deg)))
        rx2 = rx * cp + dz * sp
        rz = -rx * sp + dz * cp
        rx = rx2
    else:
        rz = dz
    d_rad = np.sqrt(ry * ry + rz * rz) - F32(r)
    d_ax = np.abs(rx) - F32(half_len)
    body=np.maximum(d_rad,d_ax)
    if 39.0<=cz<=45.0:
        # A toppled column drum is sunk into mud rather than floating.
        ux=dx*cyw+dy*syw;uy=-dx*syw+dy*cyw
        span=half_len*abs(float(np.cos(np.deg2rad(pitch_deg))))+r*abs(float(np.sin(np.deg2rad(pitch_deg))))
        skirt=np.maximum(np.maximum(np.abs(ux)-F32(span),np.abs(uy)-F32(r)),np.maximum(F32(37.5)-Z,Z-F32(cz)))
        body=np.minimum(body,skirt)
    return body


def sd_cyl_z(X, Y, Z, cx, cy, r, z0, z1):
    d_xy = np.sqrt((X - F32(cx))**2 + (Y - F32(cy))**2) - F32(r)
    d_z = np.abs(Z - F32((z0 + z1) * 0.5)) - F32((z1 - z0) * 0.5)
    return np.maximum(d_xy, d_z)


def sd_oct_prism_z(X, Y, Z, cx, cy, r, z0, z1):
    """Regular octagonal prism along Z (flat faces at 0, 45, 90 deg)."""
    ax = np.abs(X - F32(cx))
    ay = np.abs(Y - F32(cy))
    d_xy = np.maximum(np.maximum(ax, ay), (ax + ay) * F32(0.70710678)) - r
    d_z = np.abs(Z - F32((z0 + z1) * 0.5)) - F32((z1 - z0) * 0.5)
    return np.maximum(d_xy, d_z)


# The ideal continuous feature geometry is limited to 42 degrees from vertical.
TAN42 = F32(np.tan(np.deg2rad(42.0)))
COT42 = F32(1.0 / TAN42)

def _pointed_roof(d, half_w, z_base, z_spring, z_apex):
    # A circular lancet can have a shallow underside at its crown. Use a
    # pointed two-branch roof with monotonically increasing absolute slope.
    # Lower the spring if necessary; preserve apex and requested jamb width
    # whenever the available headroom permits it.
    rise = min(max(z_apex-z_spring, half_w*float(COT42)), z_apex-z_base-.35)
    w = min(half_w, rise/float(COT42))
    extra = max(0., rise-w*float(COT42))
    return F32(z_apex) - d*COT42 - F32(extra)*(d/F32(max(w,.001)))**2, F32(w)

def sd_gothic_arch_y(X,Y,Z,cx,y0,y1,half_w,z_base,z_spring,z_apex):
    dx=np.abs(X-F32(cx));roof,w=_pointed_roof(dx,half_w,z_base,z_spring,z_apex)
    return np.maximum(np.maximum(dx-w,Z-roof),np.maximum(F32(z_base)-Z,np.maximum(F32(y0)-Y,Y-F32(y1))))

def sd_gothic_arch_x(X,Y,Z,x0,x1,cy,half_w,z_base,z_spring,z_apex):
    dy=np.abs(Y-F32(cy));roof,w=_pointed_roof(dy,half_w,z_base,z_spring,z_apex)
    return np.maximum(np.maximum(dy-w,Z-roof),np.maximum(F32(z_base)-Z,np.maximum(F32(x0)-X,X-F32(x1))))

def sd_top_open_breach(X,Y,Z,cx,cy,cz,r,seed):
    # A shell-blown crest is open to the sky; a spherical void could leave
    # an unsupported ceiling. Preserve jagged silhouette via a 2D floor.
    rad=np.hypot(X-F32(cx),Y-F32(cy));q=np.clip(rad/F32(r),0.,1.)
    floor=F32(cz-r)+F32(r)*(q**2)+F32(1.4)*fbm_2d(X,Y,seed)
    return np.maximum(rad-F32(r),floor-Z)

def sd_corbel_box(X,Y,Z,x0,x1,y0,y1,z0,z1,inset_x=0.,inset_y=0.):
    # A cap starts inside the support and grows out by at most tan(42°)*dz.
    grow=np.maximum(Z-F32(z0),0)*TAN42
    return np.maximum(sd_box_bounds(X,Y,Z,x0,x1,y0,y1,z0,z1),
        np.maximum(np.abs(X-F32((x0+x1)/2))-F32((x1-x0)/2-inset_x)-grow,
                   np.abs(Y-F32((y0+y1)/2))-F32((y1-y0)/2-inset_y)-grow))

def sd_sloped_buttress_y(X, Y, Z, cx, y_wall, y_tip, half_w, z0, z_top_wall, z_top_tip):
    """Stepped/sloped Gothic buttress projecting in Y from y_wall to y_tip."""
    y_min, y_max = min(y_wall, y_tip), max(y_wall, y_tip)
    t = np.clip((Y - F32(y_wall)) / F32(y_tip - y_wall + 1e-6), F32(0.0), F32(1.0))
    z_cap = F32(z_top_wall) + F32(z_top_tip - z_top_wall) * t
    d_x = np.abs(X - F32(cx)) - F32(half_w)
    d_y = np.maximum(F32(y_min) - Y, Y - F32(y_max))
    d_z = np.maximum(F32(z0) - Z, Z - z_cap)
    return np.maximum(np.maximum(d_x, d_y), d_z)


def sd_sloped_buttress_x(X, Y, Z, x_wall, x_tip, cy, half_w, z0, z_top_wall, z_top_tip):
    """Stepped/sloped Gothic buttress projecting in X from x_wall to x_tip."""
    x_min, x_max = min(x_wall, x_tip), max(x_wall, x_tip)
    t = np.clip((X - F32(x_wall)) / F32(x_tip - x_wall + 1e-6), F32(0.0), F32(1.0))
    z_cap = F32(z_top_wall) + F32(z_top_tip - z_top_wall) * t
    d_y = np.abs(Y - F32(cy)) - F32(half_w)
    d_x = np.maximum(F32(x_min) - X, X - F32(x_max))
    d_z = np.maximum(F32(z0) - Z, Z - z_cap)
    return np.maximum(np.maximum(d_x, d_y), d_z)


def sd_corbel_ledge_y(X, Y, Z, x0, x1, y_wall, y_out, z_bot, z_top):
    """
    Support-free Gothic cornice / stringcourse ledge projecting along Y from
    y_wall to y_out, with an automatic 40-deg underside corbel bevel.
    """
    d_box = sd_box_bounds(X, Y, Z, x0, x1, min(y_wall, y_out), max(y_wall, y_out), z_bot, z_top)
    proj = np.abs(Y - F32(y_wall))
    # At z_bot, projection = 0; grows at tan(40 deg) = 0.84 per mm of Z
    d_corbel = proj - (Z - F32(z_bot)) * TAN42
    return np.maximum(d_box, d_corbel)


def sd_pointed_merlon(X, Y, Z, cx, y0, y1, half_w, z_base, z_shoulder, z_peak):
    """Gabled Gothic merlon cap with pitched coping stone roof."""
    d_box = sd_box_bounds(X, Y, Z, cx - half_w, cx + half_w, y0, y1, z_base, z_peak)
    slope = (z_peak - z_shoulder) / max(half_w, 0.5)
    z_roof = F32(z_peak) - np.abs(X - F32(cx)) * F32(slope)
    return np.maximum(d_box, Z - z_roof)


def smin(a, b, k=1.0):
    kf = F32(k)
    h = np.clip(F32(0.5) + F32(0.5) * (b - a) / kf, F32(0.0), F32(1.0))
    return b * (F32(1.0) - h) + a * h - kf * h * (F32(1.0) - h)


def smoothstep(e0, e1, x):
    t = np.clip((x - F32(e0)) / F32(e1 - e0), F32(0.0), F32(1.0))
    return t * t * (F32(3.0) - F32(2.0) * t)


# =============================================================================
# Deterministic Procedural Noise & Architectural Textures
# =============================================================================
def fbm_2d(X, Y, seed=1):
    """Fast deterministic multi-octave 2D noise in [-1, 1] (float32)."""
    rng = np.random.RandomState(seed)
    val = np.zeros(np.broadcast_shapes(X.shape, Y.shape), dtype=np.float32)
    amp = F32(1.0)
    norm = F32(0.0)
    for f in (0.09, 0.21, 0.43, 0.87):
        ang = rng.uniform(0, np.pi)
        ph1 = F32(rng.uniform(0, 2 * np.pi))
        ph2 = F32(rng.uniform(0, 2 * np.pi))
        ca, sa = F32(np.cos(ang)), F32(np.sin(ang))
        ff = F32(f)
        u = X * ca + Y * sa
        v = -X * sa + Y * ca
        val += amp * (np.sin(u * ff + ph1) * np.cos(v * ff + ph2))
        norm += amp
        amp *= F32(0.52)
    return val / norm


def fbm_3d(X, Y, Z, seed=11):
    """Fast deterministic 3D chipping/weathering noise in [-1, 1] (float32)."""
    rng = np.random.RandomState(seed)
    val = np.zeros(np.broadcast_shapes(X.shape, Y.shape, Z.shape), dtype=np.float32)
    amp = F32(1.0)
    norm = F32(0.0)
    for f in (0.16, 0.37, 0.79):
        ph = rng.uniform(0, 2 * np.pi, size=3).astype(np.float32)
        ff = F32(f)
        val += amp * (np.sin(X * ff + ph[0]) * np.cos(Y * ff + ph[1]) * np.sin(Z * ff + ph[2]))
        norm += amp
        amp *= F32(0.5)
    return val / norm


def ashlar_mortar_grooves(U,Z,course_h=5.4,block_w=10.5,groove_w=.80,groove_d=.72):
    """Staggered mortar with shallow V-joints and deterministic hand-dressed variation.
    Horizontal recession is bounded by a safe depth/run; vertical seam stagger
    fades at bed joints instead of changing wall depth abruptly between rows.
    """
    ch,bw=F32(course_h),F32(block_w)
    warp=F32(.16)*np.sin(U*F32(.25))+F32(.09)*np.sin(U*F32(.61)+Z*F32(.21))
    v=Z+warp;row=np.floor(v/ch);zz=np.mod(v,ch);dz=np.minimum(zz,ch-zz)
    run=F32(max(groove_w*.75,.26));depth=F32(min(groove_d,float(run*TAN42)*.70))
    bed=np.clip(1-dz/run,0,1)*depth
    u=U+np.mod(row,F32(2.))*bw*F32(.5)+F32(.22)*np.sin(v*F32(.35))
    du=np.minimum(np.mod(u,bw),bw-np.mod(u,bw))
    fade=smoothstep(0.,max(float(run)*2,1.0),dz)
    head=np.clip(1-du/run,0,1)*depth*fade
    grain=F32(.09)*np.sin(U*F32(.73)+v*F32(.27))*np.cos(v*F32(.66))
    return np.maximum(bed,head)+grain*fade

def edge_keepout_mask(X, Y, keep_out=EDGE_KEEP_OUT_MM, blend=8.0):
    """0.0 inside 5 mm perimeter strip, smoothly ramps to 1.0 inward."""
    dist = np.minimum(F32(HALF_TILE_MM) - np.abs(X), F32(HALF_TILE_MM) - np.abs(Y))
    return smoothstep(keep_out, keep_out + blend, dist)


# =============================================================================
# Chunked Interior Z-Slab Evaluator + Exact Analytic Mating Features
# =============================================================================
def evaluate_tile_in_slabs(eval_slab_fn,z_max_mm=78.,voxel_mm=.5,slab_size=16,shape='Straight'):
    """Evaluate only the sculpted interior; analytic mating shell is added later.
    Grid spacing is near the requested pitch; padding for MC is synthetic air,
    never passed to the SDF callback. The upper edge is above all intended art.
    """
    nx=int(np.ceil(110./voxel_mm))+2; nz=int(np.ceil((z_max_mm-2.2)/voxel_mm))+2
    x=np.linspace(-55.,55.,nx,dtype=np.float32);y=x.copy()
    z=np.linspace(2.2,z_max_mm,nz,dtype=np.float32)
    X=x[:,None,None];Y=y[None,:,None]
    sdf=np.empty((nx,nx,nz),dtype=np.float32)
    # Blend only the low chassis interface toward the analytic nominal field
    # inside the replacement overlap. Upper structures can reach |XY|=55.
    collar=smoothstep(52.8,54.0,np.maximum(np.abs(X),np.abs(Y)))
    for k0 in range(0,nz,slab_size):
        k1=min(k0+slab_size,nz);Z=z[None,None,k0:k1]
        raw=eval_slab_fn(X,Y,Z)
        nominal,_=build_trench_chassis(X,Y,Z,shape)
        weight=collar*(1-smoothstep(40.,41.,Z))
        raw=raw*(1-weight)+nominal*weight
        # Maintain a continuous floor at the analytical replacement overlap.
        raw=np.where(Z<=F32(2.5),nominal,raw)
        sdf[:,:,k0:k1]=raw
    return sdf,x,y,z

def build_trench_chassis(X, Y, Z, shape='Straight'):
    d_block = sd_box_bounds(X, Y, Z, -HALF_TILE_MM, HALF_TILE_MM,
                            -HALF_TILE_MM, HALF_TILE_MM, 0.0, BERM_TOP_MM)
    if shape == 'Straight':
        d_cut = sd_box_bounds(X, Y, Z, -65.0, 65.0,
                              -HALF_TRENCH_MM, HALF_TRENCH_MM, FLOOR_MM, 120.0)
    elif shape == '90° Corner':
        d_cut_w = sd_box_bounds(X, Y, Z, -65.0, HALF_TRENCH_MM,
                                -HALF_TRENCH_MM, HALF_TRENCH_MM, FLOOR_MM, 120.0)
        d_cut_n = sd_box_bounds(X, Y, Z, -HALF_TRENCH_MM, HALF_TRENCH_MM,
                                -HALF_TRENCH_MM, 65.0, FLOOR_MM, 120.0)
        d_cut = np.minimum(d_cut_w, d_cut_n)
    elif shape == 'T-Junction':
        d_cut_ew = sd_box_bounds(X, Y, Z, -65.0, 65.0,
                                 -HALF_TRENCH_MM, HALF_TRENCH_MM, FLOOR_MM, 120.0)
        d_cut_n = sd_box_bounds(X, Y, Z, -HALF_TRENCH_MM, HALF_TRENCH_MM,
                                -HALF_TRENCH_MM, 65.0, FLOOR_MM, 120.0)
        d_cut = np.minimum(d_cut_ew, d_cut_n)
    else:
        raise ValueError(f"Unsupported shape: {shape}")

    return np.maximum(d_block, -d_cut), d_cut


def add_duckboards(sdf, X, Y, Z, x0, x1, y0, y1, orient='x', seed=7):
    """Adds detailed slatted timber duckboards with cross-bearers onto trench floor."""
    if float(Z.min()) > FLOOR_MM + 3.0 or float(Z.max()) < FLOOR_MM - 1.5:
        return sdf
    rng = np.random.RandomState(seed)
    if orient == 'x':
        s1 = sd_box_bounds(X, Y, Z, x0, x1, y0 + 2.5, y0 + 5.0, FLOOR_MM - 0.6, FLOOR_MM + 1.1)
        s2 = sd_box_bounds(X, Y, Z, x0, x1, y1 - 5.0, y1 - 2.5, FLOOR_MM - 0.6, FLOOR_MM + 1.1)
        d = np.minimum(s1, s2)
        pos = x0 + 1.5
        while pos < x1 - 3.5:
            pw = 3.5 + rng.uniform(-0.2, 0.2)
            ph = 1.95 + rng.uniform(-0.18, 0.18)
            p = sd_box_bounds(X, Y, Z, pos, pos + pw, y0, y1, 2.2, FLOOR_MM + ph)
            # Shallow longitudinal grain in the exposed top, never an undercut.
            grain=F32(.13)*np.sin((Y if orient=='x' else X)*F32(.9)+F32(pos))
            p=np.maximum(p,Z-F32(FLOOR_MM+ph)-grain)
            d = np.minimum(d, p)
            pos += 4.6
    else:
        s1 = sd_box_bounds(X, Y, Z, x0 + 2.5, x0 + 5.0, y0, y1, FLOOR_MM - 0.6, FLOOR_MM + 1.1)
        s2 = sd_box_bounds(X, Y, Z, x1 - 5.0, x1 - 2.5, y0, y1, FLOOR_MM - 0.6, FLOOR_MM + 1.1)
        d = np.minimum(s1, s2)
        pos = y0 + 1.5
        while pos < y1 - 3.5:
            pw = 3.5 + rng.uniform(-0.2, 0.2)
            ph = 1.95 + rng.uniform(-0.18, 0.18)
            p = sd_box_bounds(X, Y, Z, x0, x1, pos, pos + pw, 2.2, FLOOR_MM + ph)
            # Shallow longitudinal grain in the exposed top, never an undercut.
            grain=F32(.13)*np.sin((Y if orient=='x' else X)*F32(.9)+F32(pos))
            p=np.maximum(p,Z-F32(FLOOR_MM+ph)-grain)
            d = np.minimum(d, p)
            pos += 4.6
    return np.minimum(sdf, d)


def add_sandbag_row(sdf,X,Y,Z,cx,cy,z_base,count,length_axis='x',tiers=2,seed=21):
    if float(Z.min())>z_base+tiers*4.5 or float(Z.max())<z_base-3.: return sdf
    rng=np.random.RandomState(seed);bl,bw,bh=11.,6.2,3.4
    for tier in range(tiers):
        nt=count-(tier%2)
        for i in range(nt):
            off=(i-(nt-1)*.5)*(bl-.8)+rng.uniform(-.4,.4);lat=rng.uniform(-.45,.45)
            bx,by=(cx+off,cy+lat) if length_axis=='x' else (cx+lat,cy+off)
            u,v=(X-F32(bx),Y-F32(by)) if length_axis=='x' else (Y-F32(by),X-F32(bx))
            bottom=z_base-2.3 if tier==0 else z_base+tier*(bh*.82)-1.2
            top=z_base+tier*(bh*.82)+bh; mid=top-1.15
            # Lower shoulder grows at a conservative 0.62 mm/mm; top tapers.
            # A deterministic superellipse and pinched end folds give cloth shape.
            r=np.maximum(F32(.60),F32(1.)-F32(.13)*np.maximum(F32(mid)-Z,0)-F32(.28)*np.maximum(Z-F32(mid),0))
            r=np.minimum(r,F32(1.));hx=F32(bl*.49)*r;hy=F32(bw*.48)*r
            uu=np.abs(u)/hx;vv=np.abs(v)/hy
            pillow=(uu**4+vv**3)**F32(.25)-F32(1.)
            wrinkle=F32(.12)*np.sin(u*F32(1.9)+v*F32(1.3))*np.clip(uu,0,1)
            top_field=F32(top)-F32(.5)*np.clip(uu,0,1)**4+wrinkle
            b=np.maximum(pillow*F32(2.4),np.maximum(F32(bottom)-Z,Z-top_field))
            sdf=np.minimum(sdf,b)
    return sdf

# =============================================================================
# Mesh Extraction & Binary STL Writer
# =============================================================================
def write_binary_stl(verts,faces,stl_path):
    verts=np.ascontiguousarray(verts,dtype=np.float32);faces=np.asarray(faces,dtype=np.uint32)
    t=verts[faces].astype(np.float64);cross=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]);lens=np.linalg.norm(cross,axis=1)
    if not len(faces) or not np.isfinite(t).all() or np.any(lens==0):
        raise RuntimeError(f'nonfinite/degenerate output facets: {np.sum(lens==0)} / {len(faces)}')
    vol=float(np.einsum('ij,ij->i',t[:,0],cross).sum()/6.)
    if vol<=0:raise RuntimeError('nonpositive final signed volume')
    data=np.empty(len(faces),dtype=[('normal','<f4',(3,)),('v','<f4',(3,3)),('attr','<u2')])
    data['normal']=cross/lens[:,None];data['v']=t;data['attr']=0
    path=Path(stl_path);path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('wb') as f:
        f.write(b'Trenchworks Graven Bastions 01.1 | millimeters | Z up'.ljust(80,b'\x00'))
        f.write(struct.pack('<I',len(faces)));data.tofile(f)
    return len(faces),vol


def extract_and_write_stl(sdf,x_axis,y_axis,z_axis,stl_path,shape='Straight'):
    """Extract scene with synthetic air padding, relax only interior facets,
    then use Manifold to replace the interior while retaining analytic seams.
    """
    spacing=tuple(float(a[-1]-a[0])/(len(a)-1) for a in (x_axis,y_axis,z_axis))
    # Padding is an artificial air boundary, not extra SDF evaluation.
    padded=np.pad(sdf,1,constant_values=2.0)
    
    # Avoid sub-float32 edge crossings when a sample nearly equals zero.
    near=np.abs(padded)<F32(.002)
    padded[near]=np.where(padded[near]<0,F32(-.002),F32(.002))
    v,f,_,_=marching_cubes(padded,level=0.,spacing=spacing,gradient_direction='ascent',allow_degenerate=False)
    v=v.astype(np.float64);v+=np.asarray([a[0]-d for a,d in zip((x_axis,y_axis,z_axis),spacing)])
    t=v[f];vol=np.einsum('ij,ij->i',t[:,0],np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0])).sum()/6
    if vol<0:f=f[:,[0,2,1]]
    del padded,t
    v,relax=relax_interior(v,f,max_move=min(.45,spacing[0]),iterations=12)
    vv,ff,meta=assemble(shape,v,f)
    n,volume=write_binary_stl(vv,ff,stl_path)
    metadata={**meta,**relax,'scene_grid_bounds_mm':[[-55,55],[-55,55],[2.2,float(z_axis[-1])]],'triangle_count':n,'signed_volume_mm3':volume}
    Path(str(stl_path)+'.build.json').write_text(json.dumps(metadata,indent=2))
    return n,volume


def write_coupon(stl_path):
    v,f,meta=assemble('Straight',coupon=True)
    return write_binary_stl(v,f,stl_path)
