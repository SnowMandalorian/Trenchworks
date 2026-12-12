"""
Graven Bastions — Wave 01.1 Tile Generators (analytic chassis / interior SDF)
6 distinct Gothic siege terrain tiles + 1 enhanced 0.2 mm nozzle ultra-detail edition.
All tiles strictly obey the Trenchworks physical contract (120x120mm, Z-up mm).
"""
import numpy as np
from graven_bastions_engine import (
    F32, HALF_TILE_MM, FLOOR_MM, HALF_TRENCH_MM, BERM_TOP_MM, EDGE_KEEP_OUT_MM,
    sd_box, sd_box_bounds, sd_rot_box, sd_rot_cyl, sd_cyl_z, sd_oct_prism_z,
    sd_gothic_arch_y, sd_gothic_arch_x,
    sd_sloped_buttress_y, sd_sloped_buttress_x,
    sd_corbel_ledge_y, sd_pointed_merlon, sd_top_open_breach, sd_corbel_box,
    smin, smoothstep, fbm_2d, fbm_3d, ashlar_mortar_grooves,
    edge_keepout_mask, evaluate_tile_in_slabs,
    build_trench_chassis, add_duckboards, add_sandbag_row,
)


def apply_mud_and_craters(sdf, X, Y, Z, d_trench_cut, seed=101,
                          berm_amp=2.0, floor_amp=1.0, craters=()):
    """
    Applies realistic churned mud & crater displacement to exposed horizontal
    surfaces while preserving:
    - 0.0 mm displacement inside the 5 mm outer perimeter strip
    - >= 1.6 mm minimum solid trench floor thickness
    """
    zmin, zmax = float(Z.min()), float(Z.max())
    if (zmin > 46.0) or (zmax < 1.5):
        return sdf
    emask = edge_keepout_mask(X, Y, keep_out=EDGE_KEEP_OUT_MM, blend=8.0)
    noise = fbm_2d(X, Y, seed=seed)

    crater_dz = np.zeros(np.broadcast_shapes(X.shape, Y.shape), dtype=np.float32)
    for (cx, cy, rad, depth) in craters:
        r = np.sqrt((X - F32(cx))**2 + (Y - F32(cy))**2)
        norm = r / F32(rad)
        bowl = np.where(
            norm < F32(0.72),
            F32(-depth) * (F32(1.0) - (norm / F32(0.72))**2),
            np.where(
                norm < F32(1.0),
                F32(0.38 * depth) * np.sin(((norm - F32(0.72)) / F32(0.28)) * F32(np.pi)),
                F32(0.0),
            ),
        )
        crater_dz += bowl

    out = sdf
    if zmax >= 35.5 and zmin <= 45.5:
        berm_zone = (Z > F32(36.0)) & (Z < F32(45.0)) & (d_trench_cut > F32(1.5))
        dz_berm = np.clip(noise * F32(berm_amp) + crater_dz, F32(-2.2), F32(2.2)) * emask
        out = np.where(berm_zone, out - dz_berm, out)
    if zmax >= 1.5 and zmin <= 8.0:
        floor_zone = (Z > F32(1.8)) & (Z < F32(7.5)) & (d_trench_cut < F32(-1.0))
        dz_floor = np.clip(noise * F32(floor_amp) + crater_dz * F32(0.45), F32(-1.55), F32(1.15)) * emask
        out = np.where(floor_zone, out - dz_floor, out)
    return out


# =============================================================================
# TILE 1: neon-gb-01 — Cathedral Bastion (Straight, 0.4mm)
# =============================================================================
def build_cathedral_bastion(voxel_mm=0.50):
    def eval_slab(X, Y, Z):
        sdf, d_cut = build_trench_chassis(X, Y, Z, shape='Straight')
        sdf = apply_mud_and_craters(
            sdf, X, Y, Z, d_cut, seed=101, berm_amp=1.9, floor_amp=0.95,
            craters=[
                (26.0, -44.0, 12.0, 2.2),
                (32.0, 6.0, 9.5, 1.35),
            ]
        )

        # North Trench Wall: Carved Ashlar + 3 Pointed Gothic Lancet Niches + Tracery
        zmin, zmax = float(Z.min()), float(Z.max())
        if zmax >= 4.0 and zmin <= 40.5:
            wall_n = (np.abs(Y - F32(29.0)) < F32(3.5)) & (Z > F32(5.0)) & (Z < F32(39.5)) & (np.abs(X) < F32(53.0))
            grooves_n = ashlar_mortar_grooves(X, Z, course_h=5.4, block_w=10.5, groove_w=0.82, groove_d=0.75)
            sdf = np.where(wall_n, sdf + grooves_n, sdf)

            wall_s = (np.abs(Y + F32(29.0)) < F32(3.0)) & (Z > F32(5.0)) & (Z < F32(39.5)) & (np.abs(X) < F32(53.0))
            sdf = np.where(wall_s, sdf + grooves_n * F32(0.85), sdf)

            for cx in (-32.0, 0.0, 32.0):
                niche = sd_gothic_arch_y(X, Y, Z, cx, 28.0, 34.2, half_w=7.2, z_base=8.5, z_spring=23.0, z_apex=34.5)
                niche_in = sd_gothic_arch_y(X, Y, Z, cx, 32.2, 36.2, half_w=4.8, z_base=11.0, z_spring=23.0, z_apex=32.0)
                sdf = np.maximum(sdf, -np.minimum(niche, niche_in))
                # Raised hood moulding
                f_out = sd_gothic_arch_y(X, Y, Z, cx, 27.5, 30.2, half_w=8.9, z_base=4.0, z_spring=23.0, z_apex=36.6)
                # Jambs extend to the floor; lower moulding is a corbel rather than an air shelf.
                f_out = np.maximum(f_out, np.maximum(F32(29.)-Y,F32(0.)) - np.maximum(Z-F32(4.),F32(0.))*F32(.82))
                f_in = sd_gothic_arch_y(X, Y, Z, cx, 26.8, 30.8, half_w=7.1, z_base=8.5, z_spring=23.0, z_apex=34.4)
                sdf = np.minimum(sdf, np.maximum(f_out, -f_in))
                # Central Gothic mullion rib inside each lancet
                mullion = sd_box_bounds(X, Y, Z, cx - 0.95, cx + 0.95, 31.2, 35.5, 7.9, 31.5)
                sdf = np.minimum(sdf, mullion)

            # South wall concrete buttress piers
            for px in (-38.0, 0.0, 38.0):
                pier = sd_box_bounds(X, Y, Z, px - 3.2, px + 3.2, -32.0, -27.2, 4.0, 39.5)
                plinth_s = sd_box_bounds(X, Y, Z, px - 3.8, px + 3.8, -32.0, -26.5, 4.0, 10.0)
                sdf = np.minimum(sdf, np.minimum(pier, plinth_s))

        # Towering Fortified Cathedral Parapet Wall on North Berm (Z = 38 -> 74 mm)
        if zmax >= 37.0:
            parapet = sd_box_bounds(X, Y, Z, -51.0, 51.0, 34.0, 44.5, 38.0, 61.5)
            # Corbeled Gothic cornice stringcourse along South & North parapet faces
            cornice_s = sd_corbel_ledge_y(X, Y, Z, -51.0, 51.0, 34.0, 32.0, 55.5, 58.2)
            cornice_n = sd_corbel_ledge_y(X, Y, Z, -51.0, 51.0, 44.5, 46.5, 55.5, 58.2)
            parapet = np.minimum(parapet, np.minimum(cornice_s, cornice_n))

            # Pointed Gothic merlon caps along the intact battlements
            for mx in (-46.5, -37.0, 12.0, 46.5):
                merlon = sd_pointed_merlon(X, Y, Z, mx, 34.0, 44.5, half_w=4.0, z_base=59.0, z_shoulder=62.5, z_peak=65.8)
                parapet = np.minimum(parapet, merlon)

            # Asymmetric West-Center Stepped Gothic Gable & Spire Finial
            gable_dx = np.abs(X + F32(16.0))
            gable_z = F32(72.5) - gable_dx * F32(0.66)
            gable = np.maximum(sd_box_bounds(X, Y, Z, -34.0, 2.0, 34.0, 44.5, 57.5, 74.0), Z - gable_z)
            parapet = np.minimum(parapet, gable)
            r_pin = np.clip(F32(3.6) - (Z - F32(66.0)) * F32(0.32), F32(0.9), F32(3.6))
            pinnacle = sd_oct_prism_z(X, Y, Z, -16.0, 39.2, r_pin, 65.0, 74.5)
            parapet = np.minimum(parapet, pinnacle)

            # Shell-blast breach on East wing with jagged 3D chipped edges
            blast = sd_top_open_breach(X,Y,Z,31.,39.,66.,13.5,303)
            parapet = np.maximum(parapet,-blast)

            # Two pointed Gothic lancet firing embrasures
            for ex in (-16.0, 4.0):
                emb = sd_gothic_arch_y(X, Y, Z, ex, 31.5, 47.0, half_w=4.4, z_base=44.0, z_spring=52.5, z_apex=59.5)
                parapet = np.maximum(parapet, -emb)

            # Ashlar stonework + subtle stone weathering on upper parapet
            p_grooves = ashlar_mortar_grooves(X, Z, course_h=4.8, block_w=9.5, groove_w=0.78, groove_d=0.68)
            p_face = (np.abs(Y - F32(34.0)) < F32(2.4)) | (np.abs(Y - F32(44.5)) < F32(2.4))
            parapet = np.where(p_face & (Z > F32(40.5)), parapet + p_grooves, parapet)
            sdf = np.minimum(sdf, parapet)

        # Four Stepped Gothic Buttresses (full height from trench floor to parapet!)
        for bx, bh_n, bh_s in [(-46.0, 61.0, 56.0), (-22.0, 64.0, 58.0), (14.0, 61.0, 55.0), (46.0, 56.0, 50.0)]:
            b_rear = sd_sloped_buttress_y(X, Y, Z, bx, 44.0, 53.5, half_w=3.2, z0=38.0, z_top_wall=bh_n, z_top_tip=45.5)
            b_front = sd_sloped_buttress_y(X, Y, Z, bx, 34.5, 29.6, half_w=2.8, z0=5.0, z_top_wall=bh_s, z_top_tip=42.5)
            plinth = sd_box_bounds(X, Y, Z, bx - 3.6, bx + 3.6, 28.4, 35.0, 4.0, 12.0)
            sdf = np.minimum(sdf, np.minimum(np.minimum(b_rear, b_front), plinth))

        # South Berm: Sandbag Defensive Parapet + Rotated Chipped Masonry Rubble
        sdf = add_sandbag_row(sdf, X, Y, Z, cx=-24.0, cy=-38.0, z_base=39.6, count=4, length_axis='x', tiers=2, seed=12)
        if zmax >= 38.5 and zmin <= 48.0:
            chip_r = fbm_3d(X, Y, Z, seed=119) * F32(0.55)
            for (rx, ry, rz, hx, hy, hz, yaw, pitch) in [
                (33.0, 31.5, 41.2, 3.2, 2.5, 2.1, 24.0, 8.0),
                (25.0, 48.5, 41.0, 3.0, 2.6, 1.9, -31.0, 5.0),
                (38.0, 47.0, 40.8, 2.6, 2.3, 1.8, 42.0, -7.0),
                (19.0, -40.0, 40.8, 2.9, 2.2, 1.6, -18.0, 6.0),
                (35.0, -37.0, 40.5, 2.4, 1.9, 1.5, 55.0, 10.0),
            ]:
                blk = sd_rot_box(X, Y, Z, rx, ry, rz, hx, hy, hz, yaw, pitch, r_bevel=0.4) + chip_r
                sdf = np.minimum(sdf, blk)

        sdf = add_duckboards(sdf, X, Y, Z, -53.5, 20.0, -14.0, 14.0, orient='x', seed=101)
        return sdf

    sdf, x, y, z = evaluate_tile_in_slabs(eval_slab, z_max_mm=78.0, voxel_mm=voxel_mm, shape='Straight')
    return sdf, x, y, z


# =============================================================================
# TILE 2: neon-gb-02 — The Iron Gate (Straight, 0.4mm)
# =============================================================================
def build_iron_gate(voxel_mm=0.50):
    def eval_slab(X, Y, Z):
        sdf, d_cut = build_trench_chassis(X, Y, Z, shape='Straight')
        sdf = apply_mud_and_craters(
            sdf, X, Y, Z, d_cut, seed=202, berm_amp=1.8, floor_amp=0.85,
            craters=[
                (30.0, -44.0, 11.5, 2.1),
                (-36.0, -45.0, 9.0, 1.6),
            ]
        )
        zmin, zmax = float(Z.min()), float(Z.max())

        # Massive Armored Gothic Dugout Portal in North Wall (X in [-22, 22])
        if zmax >= 3.5 and zmin <= 42.0:
            portal_out = sd_gothic_arch_y(X, Y, Z, 0.0, 27.2, 36.8, half_w=17.8, z_base=4.5, z_spring=22.0, z_apex=38.8)
            portal_rec = sd_gothic_arch_y(X, Y, Z, 0.0, 28.2, 42.2, half_w=13.5, z_base=5.0, z_spring=19.0, z_apex=34.5)
            sdf = np.minimum(sdf, portal_out)
            sdf = np.maximum(sdf, -portal_rec)

            # Heavy Twin Armored Bulkhead Doors recessed at Y = 39.2..43.2
            door = sd_box_bounds(X, Y, Z, -14.0, 14.0, 39.2, 43.2, 4.5, 35.0)
            seam = sd_box_bounds(X, Y, Z, -0.7, 0.7, 38.4, 40.4, 5.0, 34.5)
            door = np.maximum(door, -seam)
            # Horizontal armored stiffening ribs
            for rz in (10.5, 18.0, 25.5):
                rib = sd_corbel_ledge_y(X,Y,Z,-13.5,13.5,39.5,37.6,rz-3.0,rz+1.4)
                door = np.minimum(door, rib)
            # Diagonal armored cross-bracing plates on lower half of each leaf
            for sx in (-1.0, 1.0):
                brace = sd_rot_box(X, Y, Z, sx * 6.8, 38.5, 14.2, 4.8, 0.9, 1.1, yaw_deg=0.0, pitch_deg=sx * 32.0, r_bevel=0.2)
                door = np.minimum(door, brace)
            # Central Octagonal Reinforced Lock Medallion + recessed inner ring
            lock_out = sd_corbel_ledge_y(X,Y,Z,-3.5,3.5,39.4,36.2,11.1,21.2)
            door = np.minimum(door, lock_out)
            # Raised iron rivets (1.7mm readable at 0.4mm nozzle)
            for rx in (-10.5, -6.0, -2.5, 2.5, 6.0, 10.5):
                for rz in (10.5, 18.0, 25.5):
                    riv = sd_corbel_ledge_y(X,Y,Z,rx-.85,rx+.85,38.2,36.9,rz-1.8,rz+.85)
                    door = np.minimum(door, riv)
            sdf = np.minimum(sdf, door)

            # Armored Threshold Ramp stepping out of portal onto trench floor
            thresh = sd_box_bounds(X, Y, Z, -15.5, 15.5, 21.8, 39.5, 3.5, 5.4)
            sdf = np.minimum(sdf, thresh)

            # Concrete formwork panel seams on flanking North & South trench walls
            panel_g = ashlar_mortar_grooves(X, Z, course_h=11.0, block_w=14.0, groove_w=0.85, groove_d=0.72)
            flank_n = (np.abs(Y - F32(29.0)) < F32(2.8)) & (np.abs(X) > F32(25.0)) & (np.abs(X) < F32(53.0)) & (Z > F32(6.0)) & (Z < F32(39.0))
            wall_s = (np.abs(Y + F32(29.0)) < F32(2.8)) & (np.abs(X) < F32(53.0)) & (Z > F32(6.0)) & (Z < F32(39.0))
            sdf = np.where(flank_n | wall_s, sdf + panel_g, sdf)

            # Partial Firing Step on SW trench wall (21.5mm depth measured from nominal SW wall, 27.2mm opposing cheek)
            fstep = sd_box_bounds(X, Y, Z, -52.0, -10.0, -29.5, -7.5, 2.2, 16.0)
            sdf = np.minimum(sdf, fstep)

        # Flanking Reinforced Concrete Cheek Buttresses
        for sx in (-1.0, 1.0):
            cheek = sd_sloped_buttress_y(X, Y, Z, sx * 21.5, 36.0, 27.2, half_w=4.8, z0=4.0, z_top_wall=49.0, z_top_tip=36.0)
            sdf = np.minimum(sdf, cheek)

        # Upper Fortified Barbican Bunker Parapet above Gate (Z = 38 -> 65 mm)
        if zmax >= 37.5:
            barb = sd_box_bounds(X, Y, Z, -36.0, 36.0, 33.0, 52.5, 38.0, 58.0)
            # Corbeled armored brow over the barbican slits
            brow = sd_corbel_ledge_y(X, Y, Z, -36.5, 36.5, 33.0, 30.8, 55.2, 58.2)
            barb = np.minimum(barb, brow)
            # Sloped armored glacis command crown rising to Z=65 over center
            crown = sd_box_bounds(X, Y, Z, -22.0, 22.0, 33.8, 50.0, 56.0, 65.0)
            crown_slope = (Z - F32(65.0)) + (np.abs(X) - F32(16.0)) * F32(0.7)
            crown = np.maximum(crown, np.where(np.abs(X) > F32(16.0), crown_slope, F32(-10.0)))
            barb = np.minimum(barb, crown)
            # Recessed Gothic armored watch-slits
            for vx in (-12.0, 0.0, 12.0):
                slit = sd_gothic_arch_y(X, Y, Z, vx, 30.5, 42.5, half_w=2.4, z_base=46.0, z_spring=51.8, z_apex=55.5)
                barb = np.maximum(barb, -slit)
            # Subtle armored plate seams on barbican front
            b_grooves = ashlar_mortar_grooves(X, Z, course_h=7.5, block_w=12.0, groove_w=0.8, groove_d=0.65)
            b_face = (np.abs(Y - F32(33.0)) < F32(2.2)) & (Z > F32(40.5))
            barb = np.where(b_face, barb + b_grooves, barb)
            sdf = np.minimum(sdf, barb)

        # South Berm Sandbag Counter-Parapet + Ammunition Crates
        sdf = add_sandbag_row(sdf, X, Y, Z, cx=-8.0, cy=-38.0, z_base=39.6, count=5, length_axis='x', tiers=2, seed=22)
        if zmax >= 38.5 and zmin <= 47.0:
            crate1 = sd_rot_box(X, Y, Z, 39.0, -35.0, 42.2, 4.5, 3.2, 2.8, yaw_deg=14.0, r_bevel=0.35)
            crate2 = sd_rot_box(X, Y, Z, 42.0, 44.0, 42.0, 4.0, 3.0, 2.6, yaw_deg=-22.0, r_bevel=0.35)
            sdf = np.minimum(sdf, np.minimum(crate1, crate2))

        # Duckboards (leaving 33mm clear beside SW firing step!)
        sdf = add_duckboards(sdf, X, Y, Z, -53.0, -17.0, 1.0, 20.0, orient='x', seed=202)
        sdf = add_duckboards(sdf, X, Y, Z, 17.0, 53.0, -10.0, 14.0, orient='x', seed=203)
        return sdf

    sdf, x, y, z = evaluate_tile_in_slabs(eval_slab, z_max_mm=70.0, voxel_mm=voxel_mm, shape='Straight')
    return sdf, x, y, z


# =============================================================================
# TILE 3 & 3-HD: neon-gb-03 / neon-gb-03-hd — The Reliquary (Straight)
# =============================================================================
def build_reliquary(voxel_mm=0.50, fine_detail=False):
    groove_w = 0.46 if fine_detail else 0.78
    groove_d = 0.55 if fine_detail else 0.72

    def eval_slab(X, Y, Z):
        sdf, d_cut = build_trench_chassis(X, Y, Z, shape='Straight')
        sdf = apply_mud_and_craters(
            sdf, X, Y, Z, d_cut, seed=303, berm_amp=1.9, floor_amp=0.8,
            craters=[
                (-30.0, -45.0, 11.0, 2.0),
                (36.0, -42.0, 8.5, 1.5),
            ]
        )
        zmin, zmax = float(Z.min()), float(Z.max())

        # Fortified Gothic Memorial Shrine embedded into North Wall & Berm
        shrine = sd_box_bounds(X, Y, Z, -24.0, 24.0, 29.0, 52.0, 4.0, 55.5)
        # Corbeled cornice stringcourse wrapping shrine front at Z=52..55
        if zmax >= 50.0 and zmin <= 58.0:
            cornice = sd_corbel_ledge_y(X, Y, Z, -24.8, 24.8, 29.0, 27.0, 51.5, 54.5)
            shrine = np.minimum(shrine, cornice)

        # Steep Gothic Pointed Gable Pediment + Recessed Pointed Oculus Medallion
        if zmax >= 53.0:
            gable_z = F32(71.0) - np.abs(X) * F32(0.72)
            gable = np.maximum(sd_box_bounds(X, Y, Z, -22.5, 22.5, 30.2, 49.0, 54.0, 72.5), Z - gable_z)
            # Recessed Gothic pointed oculus in center of gable (support-free pointed diamond/arch)
            oculus = sd_gothic_arch_y(X, Y, Z, 0.0, 29.0, 34.0, half_w=3.6, z_base=57.0, z_spring=60.0, z_apex=65.2)
            gable = np.maximum(gable, -oculus)
            shrine = np.minimum(shrine, gable)

        # Twin Corner Octagonal Spire Pinnacles (West intact to 74mm, East shell-sheared!)
        if zmax >= 39.0:
            r_pw = np.clip(F32(3.7) - (Z - F32(58.0)) * F32(0.22), F32(0.95), F32(3.7))
            pin_w = sd_oct_prism_z(X, Y, Z, -21.5, 34.2, r_pw, 40.0, 74.0)
            pin_e_raw = sd_oct_prism_z(X, Y, Z, 21.5, 34.2, F32(3.6), 40.0, 66.0)
            pin_e = np.maximum(pin_e_raw, (Z - F32(61.5)) - (X - F32(21.5)) * F32(0.55) + fbm_3d(X, Y, Z, seed=317) * F32(0.7))
            shrine = np.minimum(shrine, np.minimum(pin_w, pin_e))

        # Tripartite Pointed-Arch Reliquary Alcove carved into North face
        if zmax >= 9.0 and zmin <= 48.0:
            main_alc = sd_gothic_arch_y(X, Y, Z, 0.0, 27.0, 42.5, half_w=8.8, z_base=11.0, z_spring=28.0, z_apex=43.8)
            left_n = sd_gothic_arch_y(X, Y, Z, -15.0, 27.0, 36.2, half_w=4.0, z_base=12.0, z_spring=24.0, z_apex=33.0)
            right_n = sd_gothic_arch_y(X, Y, Z, 15.0, 27.0, 36.2, half_w=4.0, z_base=12.0, z_spring=24.0, z_apex=33.0)
            sdf = np.minimum(sdf, shrine)
            sdf = np.maximum(sdf, -np.minimum(main_alc, np.minimum(left_n, right_n)))
            # Do not union the uncut shrine back into the carved chassis.
            shrine = np.full(np.broadcast_shapes(X.shape,Y.shape,Z.shape),F32(1e5),dtype=np.float32)

            # Raised pointed hood-moulding framing the central shrine arch
            h_out = sd_gothic_arch_y(X, Y, Z, 0.0, 27.2, 30.8, half_w=10.6, z_base=10.0, z_spring=28.0, z_apex=46.2)
            h_in = sd_gothic_arch_y(X, Y, Z, 0.0, 26.5, 31.4, half_w=8.7, z_base=11.0, z_spring=28.0, z_apex=43.6)
            shrine = np.minimum(shrine, np.maximum(h_out, -h_in))

            # Carved Stepped Altar & Reliquary Casket inside the central alcove
            altar_b = sd_box_bounds(X, Y, Z, -7.5, 7.5, 31.0, 42.5, 10.5, 17.5)
            altar_cap = sd_corbel_box(X,Y,Z,-8.3,8.3,30.,42.5,16.8,19.3,.8,1.0)
            casket = sd_box_bounds(X, Y, Z, -4.6, 4.6, 33.4, 39.6, 19.0, 24.5)
            casket_roof = np.maximum(
                sd_corbel_box(X,Y,Z,-4.9,4.9,33.,40.,23.8,27.8,.3,.4),
                (Z - F32(24.2)) - (F32(3.5) - np.abs(Y - F32(36.5))) * F32(1.1),
            )
            shrine = np.minimum(shrine, np.minimum(np.minimum(altar_b, altar_cap), np.minimum(casket, casket_roof)))

            # Fine HD detail extras for 0.2mm nozzle edition: lancet tracery ribs + altar front relief panels
            if fine_detail:
                for sx in (-15.0, 15.0):
                    mull = sd_box_bounds(X, Y, Z, sx - 0.65, sx + 0.65, 33.2, 36.2, 12.0, 31.5)
                    shrine = np.minimum(shrine, mull)
                for ax in (-4.2, 0.0, 4.2):
                    panel = sd_gothic_arch_y(X, Y, Z, ax, 30.2, 32.0, half_w=1.4, z_base=11.8, z_spring=14.8, z_apex=16.5)
                    shrine = np.maximum(shrine, -panel)

            # Flanking solid stone votive braziers inside left/right niches
            for vx in (-15.0, 15.0):
                braz = sd_oct_prism_z(X, Y, Z, vx, 32.8, F32(2.0), 12.0, 20.5)
                shrine = np.minimum(shrine, braz)

        # Stepped Memorial Plinth extending slightly into trench floor (leaves 48mm clear!)
        if zmax >= 3.0 and zmin <= 12.0:
            step1 = sd_box_bounds(X, Y, Z, -17.0, 17.0, 22.0, 31.0, 3.5, 7.2)
            step2 = sd_box_bounds(X, Y, Z, -13.0, 13.0, 25.5, 31.5, 6.8, 10.6)
            shrine = np.minimum(shrine, np.minimum(step1, step2))

        sdf = np.minimum(sdf, shrine)

        # Ashlar stone coursing across shrine and trench walls
        if zmax >= 4.5 and zmin <= 55.0:
            ashlar = ashlar_mortar_grooves(
                X, Z,
                course_h=4.4 if fine_detail else 5.4,
                block_w=8.2 if fine_detail else 10.5,
                groove_w=groove_w, groove_d=groove_d,
            )
            face_mask = ((np.abs(Y - F32(29.0)) < F32(3.0)) | (np.abs(Y + F32(29.0)) < F32(3.0))) & (np.abs(X) < F32(53.0)) & (Z > F32(5.0)) & (Z < F32(54.0))
            if fine_detail:
                # Subtle micro-stone grain for 0.2mm nozzle edition
                grain = fbm_3d(X * F32(2.1), Y * F32(2.1), Z * F32(2.1), seed=399) * F32(0.18)
                sdf = np.where(face_mask, sdf + ashlar + grain, sdf)
            else:
                sdf = np.where(face_mask, sdf + ashlar, sdf)

        # Flanking stepped buttresses along North berm wings
        for bx in (-42.0, -25.0, 25.0, 42.0):
            but = sd_sloped_buttress_y(X, Y, Z, bx, 35.0, 28.0, half_w=2.8, z0=4.0, z_top_wall=44.0, z_top_tip=38.0)
            sdf = np.minimum(sdf, but)

        # Cracked Flagstones in front of shrine + Duckboards at East/West approaches
        if zmax >= 3.5 and zmin <= 6.5:
            for fx in (-12.0, -3.5, 5.0, 13.5):
                for fy in (-6.0, 6.0, 15.0):
                    flag = sd_box(X, Y, Z, fx, fy, 4.45, 3.7, 4.6, 0.72)
                    sdf = np.minimum(sdf, flag)
        sdf = add_duckboards(sdf, X, Y, Z, -53.0, -20.0, -14.0, 14.0, orient='x', seed=304)
        sdf = add_duckboards(sdf, X, Y, Z, 20.0, 53.0, -14.0, 14.0, orient='x', seed=305)

        # South Berm: Sandbag Breastwork + Fallen Rotated Pinnacle Shaft & Rubble
        sdf = add_sandbag_row(sdf, X, Y, Z, cx=8.0, cy=-38.0, z_base=39.6, count=4, length_axis='x', tiers=2, seed=31)
        if zmax >= 38.5 and zmin <= 47.0:
            fallen_shaft = sd_rot_cyl(X, Y, Z, -31.0, -38.5, 41.2, r=2.6, half_len=6.5, yaw_deg=18.0, pitch_deg=5.0)
            rub1 = sd_rot_box(X, Y, Z, -22.0, -45.0, 40.8, 2.8, 2.2, 1.8, yaw_deg=-35.0, r_bevel=0.35)
            sdf = np.minimum(sdf, np.minimum(fallen_shaft, rub1))
        return sdf

    sdf, x, y, z = evaluate_tile_in_slabs(eval_slab, z_max_mm=76.0, voxel_mm=voxel_mm, shape='Straight')
    return sdf, x, y, z


# =============================================================================
# TILE 4: neon-gb-04 — Sepulchral Passage (90° Corner, 0.4mm)
# =============================================================================
def build_sepulchral_passage(voxel_mm=0.50):
    def eval_slab(X, Y, Z):
        sdf, d_cut = build_trench_chassis(X, Y, Z, shape='90° Corner')
        sdf = apply_mud_and_craters(
            sdf, X, Y, Z, d_cut, seed=404, berm_amp=2.0, floor_amp=0.85,
            craters=[
                (-42.0, -45.0, 10.5, 2.0),
                (44.0, 36.0, 10.0, 1.9),
            ]
        )
        zmin, zmax = float(Z.min()), float(Z.max())

        # Carved ashlar masonry & recessed pointed blind arches on East & South trench walls
        if zmax >= 4.5 and zmin <= 40.0:
            grooves_e = ashlar_mortar_grooves(Y, Z, course_h=5.2, block_w=10.0, groove_w=0.8, groove_d=0.72)
            grooves_s = ashlar_mortar_grooves(X, Z, course_h=5.2, block_w=10.0, groove_w=0.8, groove_d=0.72)
            mask_e = (np.abs(X - F32(29.0)) < F32(3.0)) & (Y > F32(-28.0)) & (Y < F32(53.0)) & (Z > F32(5.0)) & (Z < F32(39.5))
            mask_s = (np.abs(Y + F32(29.0)) < F32(3.0)) & (X > F32(-53.0)) & (X < F32(28.0)) & (Z > F32(5.0)) & (Z < F32(39.5))
            sdf = np.where(mask_e, sdf + grooves_e, sdf)
            sdf = np.where(mask_s, sdf + grooves_s, sdf)

            for cy in (-6.0, 26.0):
                niche_e = sd_gothic_arch_x(X, Y, Z, 28.0, 34.5, cy, half_w=7.5, z_base=8.5, z_spring=23.0, z_apex=34.5)
                sdf = np.maximum(sdf, -niche_e)
            for cx in (-30.0, 4.0):
                niche_s = sd_gothic_arch_y(X, Y, Z, cx, -34.5, -28.0, half_w=7.5, z_base=8.5, z_spring=23.0, z_apex=34.5)
                sdf = np.maximum(sdf, -niche_s)

        # Shattered Gothic Cloister Ruin Crest on SE Corner Bastion (Z = 38 -> 70 mm)
        if zmax >= 37.5:
            ruin_s = sd_box_bounds(X, Y, Z, -38.0, 48.0, -49.0, -34.0, 38.0, 64.5)
            ruin_e = sd_box_bounds(X, Y, Z, 34.0, 49.0, -49.0, 38.0, 38.0, 66.5)
            ruin = np.minimum(ruin_s, ruin_e)

            # Stepped/jagged masonry fracture profile descending away from SE hero pier
            dist_se = np.sqrt((X - F32(38.0))**2 + (Y + F32(38.0))**2)
            jagged = fbm_2d(X, Y, seed=411) * F32(5.8)
            fracture_z = F32(69.5) - dist_se * F32(0.36) + jagged
            # Quantize slightly to stone courses for realistic broken-masonry silhouette!
            fracture_z = np.floor(fracture_z / F32(3.5)) * F32(3.5) + F32(1.8) + fbm_3d(X, Y, Z, seed=419) * F32(1.2)
            ruin = np.maximum(ruin, Z - fracture_z)

            # Pierced ruined Gothic pointed lancet windows
            win_e = sd_gothic_arch_x(X, Y, Z, 32.0, 51.0, -10.0, half_w=5.2, z_base=43.0, z_spring=52.0, z_apex=60.0)
            win_s = sd_gothic_arch_y(X, Y, Z, 10.0, -51.0, -32.0, half_w=5.2, z_base=43.0, z_spring=52.0, z_apex=60.0)
            ruin = np.maximum(ruin, -np.minimum(win_e, win_s))

            # Three Fractured Clustered Gothic Piers with stepped plinths & colonnette ribs
            for (px, py, ph) in [(39.0, -39.0, 70.5), (39.0, 14.0, 61.5), (-14.0, -39.0, 58.5)]:
                plinth = sd_oct_prism_z(X, Y, Z, px, py, F32(7.6), 38.0, 44.5)
                core = sd_oct_prism_z(X, Y, Z, px, py, F32(6.2), 38.0, ph)
                cap = (Z - F32(ph - 4.0)) - ((X - F32(px)) * F32(0.35) + (Y - F32(py)) * F32(0.25))
                pier = np.minimum(plinth, np.maximum(core, cap))
                for dxp, dyp in [(-5.0, 0), (5.0, 0), (0, -5.0), (0, 5.0)]:
                    col = sd_cyl_z(X, Y, Z, px + dxp, py + dyp, 2.2, 38.0, ph - 4.5)
                    pier = np.minimum(pier, col)
                ruin = np.minimum(ruin, pier)

            sdf = np.minimum(sdf, ruin)

            # NW Inner Shoulder: Shattered Pier Stump + Fallen Column Drum + Rotated Rubble
            nw_stump = sd_oct_prism_z(X, Y, Z, -41.0, 41.0, F32(6.6), 38.0, 53.5)
            nw_stump = np.maximum(nw_stump, (Z - F32(49.5)) + (X + F32(41.0)) * F32(0.45))
            sdf = np.minimum(sdf, nw_stump)

            drum1 = sd_rot_cyl(X, Y, Z, -42.0, 32.0, 41.4, r=2.7, half_len=5.5, yaw_deg=-25.0, pitch_deg=6.0)
            drum2 = sd_rot_cyl(X, Y, Z, 42.0, 26.0, 41.2, r=2.5, half_len=5.2, yaw_deg=62.0, pitch_deg=-4.0)
            sdf = np.minimum(sdf, np.minimum(drum1, drum2))

            chip_r = fbm_3d(X, Y, Z, seed=423) * F32(0.5)
            for (rx, ry, rz, hx, hy, hz, yaw) in [
                (-35.0, 35.0, 41.2, 3.1, 2.5, 2.0, 28.0),
                (-47.0, 36.0, 41.0, 2.6, 2.2, 1.8, -40.0),
                (32.5, -32.0, 41.4, 3.0, 2.8, 2.1, 15.0),
            ]:
                sdf = np.minimum(sdf, sd_rot_box(X, Y, Z, rx, ry, rz, hx, hy, hz, yaw, 6.0, 0.4) + chip_r)

        # Small corner rubble inside trench (strictly clear of 32mm path!)
        if zmax >= 3.5 and zmin <= 9.0:
            rub_in = sd_rot_box(X, Y, Z, 24.5, -24.5, 5.4, 2.8, 2.4, 1.8, yaw_deg=36.0, r_bevel=0.35)
            sdf = np.minimum(sdf, rub_in)

        sdf = add_duckboards(sdf, X, Y, Z, -53.0, 12.0, -13.0, 13.0, orient='x', seed=405)
        sdf = add_duckboards(sdf, X, Y, Z, -13.0, 13.0, 15.0, 53.0, orient='y', seed=406)
        return sdf

    sdf, x, y, z = evaluate_tile_in_slabs(eval_slab, z_max_mm=74.0, voxel_mm=voxel_mm, shape='90° Corner')
    return sdf, x, y, z


# =============================================================================
# TILE 5: neon-gb-05 — The Watcher's Redoubt (90° Corner, 0.4mm)
# =============================================================================
def build_watchers_redoubt(voxel_mm=0.50):
    def eval_slab(X, Y, Z):
        sdf, d_cut = build_trench_chassis(X, Y, Z, shape='90° Corner')
        sdf = apply_mud_and_craters(
            sdf, X, Y, Z, d_cut, seed=505, berm_amp=1.8, floor_amp=0.8,
            craters=[
                (-43.0, 44.0, 9.5, 1.8),
                (44.0, 38.0, 10.0, 1.9),
            ]
        )
        zmin, zmax = float(Z.min()), float(Z.max())

        # Command Octagonal Gothic Observation Redoubt on SE Corner (34.5, -34.5)
        if zmax >= 2.2:
            rcx, rcy = 34.5, -34.5
            drum_base = sd_oct_prism_z(X, Y, Z, rcx, rcy, F32(20.5), 2.2, 49.0)
            drum_mid = sd_oct_prism_z(X, Y, Z, rcx, rcy, F32(20.5), 48.0, 64.5)
            # Corbeled Gothic upper parapet rim (auto-corbeled <= 40.5 deg!)
            drum_rim = sd_oct_prism_z(X, Y, Z, rcx, rcy, F32(20.5), 63.8, 71.2)
            # Hollow fighting deck at Z = 58.0 (diameter 33.0 mm inside parapet)
            deck_cut = sd_oct_prism_z(X, Y, Z, rcx, rcy, F32(16.5), 58.0, 76.0)
            redoubt = np.minimum(np.minimum(drum_base, drum_mid), drum_rim)
            redoubt = np.maximum(redoubt, -deck_cut)

            # Observation loopholes & battlement crenelations around the redoubt
            for ang_deg in (45.0, 90.0, 135.0, 180.0, 225.0):
                rad = np.deg2rad(ang_deg)
                ux, uy = F32(np.cos(rad)), F32(np.sin(rad))
                lx = (X - F32(rcx)) * ux + (Y - F32(rcy)) * uy
                ly = -(X - F32(rcx)) * uy + (Y - F32(rcy)) * ux
                slit = sd_gothic_arch_x(lx, ly, Z, 16.0, 22.0, 0.0, half_w=1.9, z_base=49.5, z_spring=53.5, z_apex=56.2)
                cren = sd_box_bounds(lx, ly, Z, 16.0, 22.0, -3.5, 3.5, 66.2, 74.0)
                redoubt = np.maximum(redoubt, -np.minimum(slit, cren))

            # 4 Sloped Gothic Buttress Ribs bracing the redoubt drum
            for b_ang in (0.0, 90.0, 180.0, 270.0):
                rad = np.deg2rad(b_ang)
                ux, uy = F32(np.cos(rad)), F32(np.sin(rad))
                lx = (X - F32(rcx)) * ux + (Y - F32(rcy)) * uy
                ly = -(X - F32(rcx)) * uy + (Y - F32(rcy)) * ux
                rib = sd_sloped_buttress_x(lx, ly, Z, 18.5, 20.5, 0.0, half_w=2.4, z0=3.0, z_top_wall=63.0, z_top_tip=44.0)
                redoubt = np.minimum(redoubt, rib)

            # External stone access steps climbing up the West flank
            for i in range(4):
                sx0 = 10.0 + i * 3.8
                st = sd_box_bounds(X, Y, Z, sx0, sx0 + 4.4, -44.0, -32.0, 38.0, 42.5 + i * 3.6)
                redoubt = np.minimum(redoubt, st)

            # Ashlar stonework on redoubt exterior
            theta_r = np.arctan2(Y - F32(rcy), X - F32(rcx)) * F32(20.5)
            red_grooves = ashlar_mortar_grooves(theta_r, Z, course_h=4.6, block_w=7.5, groove_w=0.75, groove_d=0.62)
            red_shell = (np.abs(redoubt) < F32(1.5)) & (np.maximum(np.maximum(np.abs(X-F32(rcx)),np.abs(Y-F32(rcy))),(np.abs(X-F32(rcx))+np.abs(Y-F32(rcy)))*F32(.70710678)) > F32(18.7)) & (Z > F32(40.5)) & (Z < F32(68.5))
            redoubt = np.where(red_shell, redoubt + red_grooves, redoubt)
            sdf = np.minimum(sdf, redoubt)

        # Inner Trench Walls: Reinforced Gothic Concrete Ribbed Panels + Ashlar
        if zmax >= 4.0 and zmin <= 40.0:
            g_e = ashlar_mortar_grooves(Y, Z, course_h=9.0, block_w=12.0, groove_w=0.8, groove_d=0.65)
            g_s = ashlar_mortar_grooves(X, Z, course_h=9.0, block_w=12.0, groove_w=0.8, groove_d=0.65)
            m_e = (np.abs(X - F32(29.0)) < F32(2.8)) & (Y > F32(-28.0)) & (Y < F32(53.0)) & (Z > F32(5.0)) & (Z < F32(39.0))
            m_s = (np.abs(Y + F32(29.0)) < F32(2.8)) & (X > F32(-53.0)) & (X < F32(28.0)) & (Z > F32(5.0)) & (Z < F32(39.0))
            sdf = np.where(m_e, sdf + g_e, sdf)
            sdf = np.where(m_s, sdf + g_s, sdf)

            for cy in (-14.0, 10.0, 34.0):
                rib_e = sd_box_bounds(X, Y, Z, 27.2, 31.0, cy - 2.2, cy + 2.2, 4.0, 39.5)
                sdf = np.minimum(sdf, rib_e)
            for cx in (-36.0, -14.0, 8.0):
                rib_s = sd_box_bounds(X, Y, Z, cx - 2.2, cx + 2.2, -31.0, -27.2, 4.0, 39.5)
                sdf = np.minimum(sdf, rib_s)

        # Sandbag Breastworks on NW Inner Corner & South Berm Wing
        sdf = add_sandbag_row(sdf, X, Y, Z, cx=-41.0, cy=36.0, z_base=39.6, count=2, length_axis='x', tiers=2, seed=51)
        sdf = add_sandbag_row(sdf, X, Y, Z, cx=-22.0, cy=-38.0, z_base=39.6, count=3, length_axis='x', tiers=2, seed=52)

        sdf = add_duckboards(sdf, X, Y, Z, -53.0, 14.0, -13.0, 13.0, orient='x', seed=505)
        sdf = add_duckboards(sdf, X, Y, Z, -13.0, 13.0, 16.0, 53.0, orient='y', seed=506)
        return sdf

    sdf, x, y, z = evaluate_tile_in_slabs(eval_slab, z_max_mm=76.0, voxel_mm=voxel_mm, shape='90° Corner')
    return sdf, x, y, z


# =============================================================================
# TILE 6: neon-gb-06 — The Ossuary Junction (T-Junction, 0.4mm)
# =============================================================================
def build_ossuary_junction(voxel_mm=0.50):
    def eval_slab(X, Y, Z):
        sdf, d_cut = build_trench_chassis(X, Y, Z, shape='T-Junction')
        sdf = apply_mud_and_craters(
            sdf, X, Y, Z, d_cut, seed=606, berm_amp=1.9, floor_amp=0.85,
            craters=[
                (43.0, 44.0, 9.5, 1.8),
                (-36.0, -47.0, 10.0, 1.8),
            ]
        )
        zmin, zmax = float(Z.min()), float(Z.max())

        # Monumental South Spine Wall (Y = -29): 3 Recessed Gothic Ossuary Memorial Bays
        if zmax >= 4.0 and zmin <= 43.0:
            grooves_s = ashlar_mortar_grooves(X, Z, course_h=5.2, block_w=10.0, groove_w=0.8, groove_d=0.72)
            mask_s = (np.abs(Y + F32(29.0)) < F32(3.0)) & (np.abs(X) < F32(53.0)) & (Z > F32(5.0)) & (Z < F32(39.5))
            sdf = np.where(mask_s, sdf + grooves_s, sdf)

            for cx in (-30.0, 0.0, 30.0):
                niche = sd_gothic_arch_y(X, Y, Z, cx, -35.8, -27.5, half_w=7.8, z_base=8.5, z_spring=23.5, z_apex=35.5)
                sdf = np.maximum(sdf, -niche)
                h_out = sd_gothic_arch_y(X, Y, Z, cx, -30.5, -27.0, half_w=9.5, z_base=7.5, z_spring=23.5, z_apex=37.5)
                h_in = sd_gothic_arch_y(X, Y, Z, cx, -31.0, -26.6, half_w=7.7, z_base=8.5, z_spring=23.5, z_apex=35.4)
                sdf = np.minimum(sdf, np.maximum(h_out, -h_in))
                # Stepped memorial ossuary shelf + inner reliquary chest
                shelf = sd_box_bounds(X,Y,Z,cx-6.6,cx+6.6,-35.8,-30.0,8.3,17.5)
                urn = sd_oct_prism_z(X, Y, Z, cx, -32.6, F32(2.4), 17.2, 23.0)
                sdf = np.minimum(sdf, np.minimum(shelf, urn))

            for px in (-45.0, -15.0, 15.0, 45.0):
                pier = sd_box_bounds(X, Y, Z, px - 3.2, px + 3.2, -33.5, -27.2, 4.0, 42.0)
                plinth = sd_box_bounds(X, Y, Z, px - 3.8, px + 3.8, -33.5, -26.5, 4.0, 10.0)
                sdf = np.minimum(sdf, np.minimum(pier, plinth))

        # Damaged Gothic Parapet Crest along South Berm (Z = 38 -> 68 mm)
        if zmax >= 37.5:
            parapet = sd_box_bounds(X, Y, Z, -49.0, 49.0, -45.0, -34.5, 38.0, 60.0)
            # Corbeled stringcourse facing North trench approach
            cornice = sd_corbel_ledge_y(X, Y, Z, -49.5, 49.5, -34.5, -32.5, 55.5, 58.2)
            parapet = np.minimum(parapet, cornice)
            # Central raised Gothic memorial gable facing North approach
            gable_z = F32(68.0) - np.abs(X) * F32(0.66)
            gable = np.maximum(sd_box_bounds(X, Y, Z, -16.5, 16.5, -45.0, -34.5, 56.0, 69.5), Z - gable_z)
            parapet = np.minimum(parapet, gable)
            # Pointed merlon caps on East flank
            for mx in (24.0, 38.0):
                merlon = sd_pointed_merlon(X, Y, Z, mx, -45.2, -34.3, half_w=4.2, z_base=58.5, z_shoulder=61.5, z_peak=64.5)
                parapet = np.minimum(parapet, merlon)
            # Asymmetric battle breach on West-South parapet
            breach = sd_top_open_breach(X,Y,Z,-30.,-39.5,62.,11.5,612)
            parapet = np.maximum(parapet,-breach)
            # Lancet embrasures in South parapet
            for ex in (0.0, 30.0):
                emb = sd_gothic_arch_y(X, Y, Z, ex, -47.0, -32.0, half_w=3.8, z_base=44.5, z_spring=52.0, z_apex=58.0)
                parapet = np.maximum(parapet, -emb)
            sdf = np.minimum(sdf, parapet)

            # Twin Fortified Gothic Gate-Piers on NW and NE Corner Shoulders
            nw_plinth = sd_oct_prism_z(X, Y, Z, -42.0, 42.0, F32(9.0), 38.0, 44.5)
            nw_pier = sd_oct_prism_z(X, Y, Z, -42.0, 42.0, F32(7.6), 38.0, 58.0)
            r_nw = np.clip(F32(6.8) - (Z - F32(57.5)) * F32(0.82), F32(1.0), F32(6.8))
            nw_cap = sd_oct_prism_z(X, Y, Z, -42.0, 42.0, r_nw, 57.0, 65.5)
            sdf = np.minimum(sdf, np.minimum(nw_plinth, np.minimum(nw_pier, nw_cap)))

            ne_plinth = sd_oct_prism_z(X, Y, Z, 42.0, 42.0, F32(9.0), 38.0, 44.5)
            ne_pier = sd_oct_prism_z(X, Y, Z, 42.0, 42.0, F32(7.6), 38.0, 55.5)
            ne_pier = np.maximum(ne_pier, (Z - F32(50.5)) - (X - F32(42.0)) * F32(0.45) + (Y - F32(42.0)) * F32(0.3))
            sdf = np.minimum(sdf, np.minimum(ne_plinth, ne_pier))

            # Fallen drum & rubble near shattered NE pier
            drum_ne = sd_rot_cyl(X, Y, Z, 34.0, 48.0, 41.2, r=2.5, half_len=5.0, yaw_deg=32.0, pitch_deg=5.0)
            rub_ne = sd_rot_box(X, Y, Z, 48.0, 34.0, 40.9, 2.8, 2.4, 1.8, yaw_deg=-22.0, r_bevel=0.35)
            sdf = np.minimum(sdf, np.minimum(drum_ne, rub_ne))

        sdf = add_sandbag_row(sdf, X, Y, Z, cx=-42.0, cy=32.5, z_base=39.6, count=2, length_axis='x', tiers=2, seed=62)
        sdf = add_duckboards(sdf, X, Y, Z, -53.0, 53.0, -13.0, 13.0, orient='x', seed=607)
        sdf = add_duckboards(sdf, X, Y, Z, -13.0, 13.0, 15.0, 53.0, orient='y', seed=608)
        return sdf

    sdf, x, y, z = evaluate_tile_in_slabs(eval_slab, z_max_mm=72.0, voxel_mm=voxel_mm, shape='T-Junction')
    return sdf, x, y, z
