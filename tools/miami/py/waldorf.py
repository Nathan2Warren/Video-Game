"""#1288: the completed design, not the construction observation in appearance.json."""
from math import cos, radians, sin

from shapely.geometry import Polygon

BUILDING = "dt-w1459955388"

# From the placed landmark site, in metres east and south. Clockwise yaw from east.
# The complete floor schedule and the displacements are estimates. See approximations.md.
# The marketed 69 and 89 gaps are not additional occupied floors in the 98-storey model.
# Fit the upper corners to the Bayfront Park photograph, keeping the smaller
# steps in depth visible from the bay. Distances are in the packet frame.
#    floors  east  south side yaw
CUBES = (
    (13, 15.7, -1.0, 38, -2),
    (12, 11.8,  0.4, 36,  1),
    (12, 13.8, -2.4, 35, -3),
    (10, 15.6,  0.4, 36,  2),
    (10, 12.5, -2.4, 36, -1),
    (9,  10.3, -1.8, 37, -3),
    (10, 13.1,  0.5, 37,  1),
    (9,  16.0, -2.0, 36, -2),
    (11, 13.0, -0.1, 37, -1),
)


def prisms(out, landmark):
    """Keep the entire unscaled OSM base. Each raised square has a roof and a soffit."""
    if (len(out) != 1 or landmark["buildingId"] != BUILDING or
            landmark["appearance"] != "future-complete" or out[0][1] != landmark["plannedHeightM"]):
        raise ValueError("Reconcile the Waldorf stack with the new plans or OSM parts")
    _, roof, rings = out[0]
    parcel = Polygon(rings[0])
    x, z = landmark["site"]
    podium = 10.0  # lobby and mezzanine
    storeys = landmark["facade"]["floors"] - 2
    result = [(0, podium, rings)]
    count = 0
    for floors, dx, dz, side, yaw in CUBES:
        c, s = cos(radians(yaw)) * side / 2, sin(radians(yaw)) * side / 2
        ring = [(x + dx + c * i - s * j, z + dz + s * i + c * j)
                for i, j in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
        if not parcel.contains(Polygon(ring)):
            raise ValueError(f"Waldorf cube {len(result)} extends outside its site")
        count += floors
        result.append((result[-1][1], podium + (roof - podium) * count / storeys, [ring]))
    if count != storeys:
        raise ValueError("Waldorf cube floors must match the registered storey count")
    return result
