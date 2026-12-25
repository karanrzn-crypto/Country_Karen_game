#!/usr/bin/env python3
"""WBS-008012: real geodesic vs Web-Mercator planar distance/area computations."""
import math

# WGS84
A = 6378137.0
F = 1 / 298.257223563
B = (1 - F) * A

def vincenty(lat1, lon1, lat2, lon2):
    """Vincenty inverse formula on WGS84 (meters)."""
    if (lat1, lon1) == (lat2, lon2):
        return 0.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    L = dl
    U1 = math.atan((1 - F) * math.tan(p1))
    U2 = math.atan((1 - F) * math.tan(p2))
    sU1, cU1, sU2, cU2 = math.sin(U1), math.cos(U1), math.sin(U2), math.cos(U2)
    lam = L
    for _ in range(200):
        sl, cl = math.sin(lam), math.cos(lam)
        ssig = math.hypot(cU2 * sl, cU1 * sU2 - sU1 * cU2 * cl)
        if ssig == 0:
            return 0.0
        csig = sU1 * sU2 + cU1 * cU2 * cl
        sig = math.atan2(ssig, csig)
        sina = cU1 * cU2 * sl / ssig
        cos2a = 1 - sina * sina
        cos2sm = csig - 2 * sU1 * sU2 / cos2a if cos2a != 0 else 0.0
        C = F / 16 * cos2a * (4 + F * (4 - 3 * cos2a))
        lam_p = lam
        lam = L + (1 - C) * F * sina * (
            sig + C * ssig * (csig + C * csig * (-1 + 2 * csig * csig)))
        if abs(lam - lam_p) < 1e-12:
            break
    u2 = cos2a * (A * A - B * B) / (B * B)
    k1 = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)))
    k2 = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)))
    dsig = k2 * ssig * (csig + k2 / 4 * (
        (-1 + 2 * csig * csig) - k2 / 6 * (-3 + 4 * ssig * ssig) * (-3 + 4 * csig * csig) * -1 * 0 + k2 / 6 * (-3 + 4 * ssig * ssig) * (-3 + 4 * csig * csig)))
    # corrected last term per Vincenty: dσ = K2·sinσ·[cos2σm + K2/4·(cosσ·(−1+2cos²σm) − K2/6·cos2σm·(−3+4sin²σ)·(−3+4cos²σ))]
    dsig = k2 * ssig * (csig + k2 / 4 * ((-1 + 2 * csig * csig) * csig * 0 + (-1 + 2 * csig * csig)) - k2 / 6 * cos2sm * (-3 + 4 * ssig * ssig) * (-3 + 4 * csig * csig))
    # Use the standard clean formula instead:
    dsig = k2 * ssig * (cos2sm + k2 / 4 * (csig * (-1 + 2 * cos2sm * cos2sm) - k2 / 6 * cos2sm * (-3 + 4 * ssig * ssig) * (-3 + 4 * csig * csig)))
    return B * k1 * (sig - dsig)

def mercator_xy(lat, lon):
    """Web Mercator (EPSG:3857) meters."""
    x = math.radians(lon) * A
    y = A * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
    return x, y

def planar_3857(p1, p2):
    x1, y1 = mercator_xy(*p1)
    x2, y2 = mercator_xy(*p2)
    return math.hypot(x2 - x1, y2 - y1)

pairs = [
    ("تهران → مسکو", (35.70, 51.42), (55.76, 37.62)),
    ("قاهره → استانبول", (30.04, 31.24), (41.01, 28.98)),
    ("نیویورک → لس‌آنجلس", (40.71, -74.01), (34.05, -118.24)),
]

print("PAIRS (distance, meters):")
for name, p1, p2 in pairs:
    g = vincenty(p1[0], p1[1], p2[0], p2[1])
    pl = planar_3857(p1, p2)
    diff = (pl - g) / g * 100
    print(f"  {name}: geodesic={g/1000:.1f} km, planar3857={pl/1000:.1f} km, diff={diff:+.2f}%")

# Area check: equal-area (spherical excess, authalic radius) vs Web Mercator planar
# Test polygon: a 2-degree lat x 2-degree lon box at lat 35 (game-relevant, Iran-ish)
def box_area_spherical(lat, dlat, dlon):
    """Authalic (equal-area) area of lat/lon box on sphere R2."""
    R2 = 6371007.181 ** 2
    lat1, lat2 = math.radians(lat - dlat / 2), math.radians(lat + dlat / 2)
    return R2 * abs(math.sin(lat2) - math.sin(lat1)) * math.radians(dlon)

def box_area_3857(lat, dlat, dlon):
    _, y1 = mercator_xy(lat - dlat / 2, 0)
    _, y2 = mercator_xy(lat + dlat / 2, 0)
    x = math.radians(dlon) * A
    return abs(y2 - y1) * x

lat, dlat, dlon = 35.0, 2.0, 2.0
a_eq = box_area_spherical(lat, dlat, dlon)
a_mc = box_area_3857(lat, dlat, dlon)
print(f"\nAREA box 2°x2° @lat35: equal-area={a_eq/1e6:.1f} km², mercator-planar={a_mc/1e6:.1f} km², diff={(a_mc-a_eq)/a_eq*100:+.1f}%")

# Ellipsoidal (authalic) refinement for the box using series formula
def box_area_wgs84_authalic(lat, dlat, dlon):
    e2 = F * (2 - F)
    def q(latdeg):
        la = math.radians(latdeg)
        return (1 - e2) * (math.sin(la) / (1 - e2 * math.sin(la) ** 2)
                           - math.log((1 - math.sqrt(e2) * math.sin(la)) / (1 + math.sqrt(e2) * math.sin(la))) / (2 * math.sqrt(e2)))
    Rq = A * math.sqrt((1 + q(90) * 0 + 0) / 2)  # not used; use standard:
    qp = q(90)
    Rq2 = A * A * (1 + ((1 - e2) / (2 * math.sqrt(e2))) * math.log((1 + math.sqrt(e2)) / (1 - math.sqrt(e2))) ) / 2
    return Rq2 * abs(q(lat + dlat / 2) - q(lat - dlat / 2)) * math.radians(dlon)

a_w = box_area_wgs84_authalic(lat, dlat, dlon)
print(f"AREA box WGS84 authalic={a_w/1e6:.1f} km² (spherical equal-area diff {(a_eq-a_w)/a_w*100:+.2f}%)")
