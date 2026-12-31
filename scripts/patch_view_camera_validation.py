#!/usr/bin/env python3
"""One-shot patcher: add boot-camera validation to base-map-view.ts (WBS-008058 review fix)."""
import sys

P = "/home/z/my-project/game-v2/apps/desktop/src/map/base-map-view.ts"

OLD = (
    '  const initialCamera = options?.initialCamera;\n'
    '  if (\n'
)
NEW = (
    '  const initialCamera = options?.initialCamera;\n'
    '  // the boot camera is validated HERE, not just by setCamera: a malformed\n'
    '  // camera would refuse the engine move but still poison the tracked seed\n'
    '  const bootCameraValid =\n'
    '    typeof initialCamera === "object" && initialCamera !== null\n'
    '    && typeof initialCamera.center?.lon === "number" && Number.isFinite(initialCamera.center.lon)\n'
    '    && initialCamera.center.lon >= -180 && initialCamera.center.lon <= 180\n'
    '    && typeof initialCamera.center?.lat === "number" && Number.isFinite(initialCamera.center.lat)\n'
    '    && initialCamera.center.lat >= -90 && initialCamera.center.lat <= 90\n'
    '    && Number.isInteger(initialCamera.zoom) && initialCamera.zoom >= 1 && initialCamera.zoom <= 4\n'
    '    && typeof initialCamera.animateMs === "number" && Number.isFinite(initialCamera.animateMs) && initialCamera.animateMs >= 0;\n'
    '  if (\n'
)

OLD_TAIL = (
    '    || !Array.isArray(layers)\n'
    '    || typeof initialCamera !== "object" || initialCamera === null\n'
    '  ) {'
)
NEW_TAIL = (
    '    || !Array.isArray(layers)\n'
    '    || !bootCameraValid\n'
    '  ) {'
)

OLD_MSG = '        message: "view options must carry the bound engine, the three map-config families, the layers array and the initial camera",'
NEW_MSG = (
    '        message:\n'
    '          "view options must carry the bound engine, the three map-config families, the layers array and a valid initial camera '
    '(centre within WGS84 bounds, integer GEO zoom class 1..4, finite non-negative animation)",'
)

s = open(P).read()
for old, new, what in [(OLD, NEW, "head"), (OLD_TAIL, NEW_TAIL, "tail"), (OLD_MSG, NEW_MSG, "message")]:
    if old not in s:
        sys.exit(f"patch target not found: {what}")
    s = s.replace(old, new, 1)
open(P, "w").write(s)
print("base-map-view.ts patched: boot camera validated up front")
