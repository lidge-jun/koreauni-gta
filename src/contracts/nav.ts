/**
 * public/data/nav.bin, little-endian, written by tools/build_world.py and read by Rust and src/world.
 * Sections follow the header in this order without padding; every field is 4 bytes.
 *
 * header  24 words: magic, version, nodeCount, edgeCount, wallCount, cellIndexCount,
 *                   terrainNx, terrainNz, cellsX, cellsZ, signalCount, reserved,
 *                   f32 terrainX0, terrainZ0, terrainStep, cellSize, then 8 reserved words
 * nodes    8 words: f32 x, y, z | u32 flags, signal (0xffffffff = none), firstEdge, edgeCount, component
 * edges    8 words: u32 from, to | f32 length m, halfWidth m, speedLimit m/s | u32 flags, laneCount, roadIndex
 *                   directed and sorted by from; a one-way street has a single direction for driving
 * walls    6 words: f32 ax, az, bx, bz, bottomY, topY
 * cellStart  u32[cellsX * cellsZ + 1], then cellWalls u32[cellIndexCount]; cell (ix, iz) starts at the terrain origin
 * terrain  f32[terrainNx * terrainNz], row-major h[iz * nx + ix]
 * signals  4 words: f32 x, z | u32 cycleS, offsetS. An edge shows green while its phase bit matches the running phase.
 */
export const NAV_MAGIC = 0x56414e41; // 'ANAV'
export const NAV_VERSION = 1;
export const NAV_HEADER_WORDS = 24;
export const NAV_NODE_WORDS = 8;
export const NAV_EDGE_WORDS = 8;
export const NAV_WALL_WORDS = 6;
export const NAV_SIGNAL_WORDS = 4;
export const NAV_NONE = 0xffffffff;
export const NavNodeFlag = { Drive: 1, Walk: 2, Signal: 4, MainDrive: 8, MainWalk: 16 } as const;
export const NavEdgeFlag = { Drive: 1, Walk: 2, Crossing: 4, Stairs: 8, Sidewalk: 16, PhaseA: 32, PhaseB: 64 } as const;
