# anam-sim

Traffic, pedestrians and academic-warning pursuers for the koreauni-gta browser game. The crate runs natively for tests and as WebAssembly in the game. `src/sim` holds the TypeScript bridge that implements `SimPort`.

One tick is 1/60 s. The same map, seed, obstacles and commands always give the same result, natively and in WebAssembly. `step` allocates no memory.

## Data

| Item | Format |
|---|---|
| Agent | 64 bytes, defined in `src/abi.rs` and mirrored in `src/sim/abi.ts` |
| Buffers | previous and current agents, obstacles, commands, events. All are allocated once, at start |
| Map | `nav.bin`. The parser in `src/nav.rs` refuses damaged or inconsistent files and says why |
| Test map | `src/town.rs` generates a town. Only built with the feature `town` |

The bridge compares the ABI and the archetype table with the contracts at start and refuses to run if they differ.

## Pursuit

| Level | Team | Sight (m) | Escape after (s) | Top speed (m/s) |
|---|---|---|---|---|
| 1 | 2 assistants | 25 | 8 | 5.4 |
| 2 | 4 kickboards | 35 | 14 | 8.5 |
| 3 | 3 patrol carts, 1 drone | 50 | 22 | 14 |
| 4 | 4 SUVs, 1 shuttle, 2 drones | 65 | 32 | 22 |
| 5 | 6 vans, 1 eagle | 90 | 45 | 26 |

These numbers are constants at the top of `src/pursuit.rs`. Speeds are limits: in narrow streets vehicles average 4 to 5 m/s. The team shares one belief about where the player is, and it only learns from units that really see the player. A unit that is jammed or far off is replaced, but only where the player cannot see it and never in the open within 60 m.

Large vehicles stay out of streets narrower than 6.6 m that people share while the player is within walking range. They stop at the entrance and send their crew. Crews on foot count as part of the team, so a new van comes only when there is room for its people.

## Where to tune

| Subject | File |
|---|---|
| Density, spawn distances | `src/population.rs` |
| Driving, overtaking, narrow streets | `src/traffic.rs` |
| Junctions and signals | `src/junction.rs` |
| Walking, fear, groups | `src/crowd.rs` |
| Roles, search, capture | `src/pursuit.rs` |
| Pursuit vehicles and crews | `src/units.rs` |
| Drones and the eagle | `src/flyer.rs` |

## Build and check

```
tools/build_sim.ps1        (or tools/build_sim.sh)
cargo test -p anam-sim --release --features town
npm run typecheck
node --experimental-strip-types --test "tests/sim/*.test.ts"
node --experimental-strip-types tests/sim/bench.ts nav.bin
```

After a change in behaviour, write the reference hashes again. The tests compare WebAssembly with them.

```
cargo run --release -p anam-sim --features town --example make_town tests/sim/data/town.bin > tests/sim/data/hashes.txt
```

| Example | Use |
|---|---|
| `navcheck nav.bin [minutes] [keep]` | report on a map, ordinary traffic, cost of a tick |
| `jams nav.bin [minutes] [n] [play]` | how jams begin, or with n = 0 the share of stuck vehicles over eight seeds |
| `contacts` | overlaps between vehicles |
| `mapchase nav.bin [places] [levels]` | many chases per level at different places |
| `spot nav.bin level x z targetx targetz [seeds]` | the same chase with many random seeds. Use it before trusting a single recording |
| `trace nav.bin out level seed x z targetx targetz` | pictures and a log of one chase |

Vehicles that stand for more than 20 s are removed when the player cannot see them. This hides jams from any measurement of ordinary play. Use `keep` in `navcheck`, or `jams` without `play`, to see them.

## Known weaknesses

- With recycling switched off, about one vehicle in ten is stuck after a few minutes on the real map, mostly where people and cars share streets of 4 to 6 m.
- Pursuit vehicles average about 5 m/s, because city traffic holds them up. At level 5 the eagle and the crews are the real threat, and few vans come within 30 m.
- A pursuit vehicle can overlap a wall for a moment, by 0.1 m as a rule and 0.5 m at most, in about one chase of seventy.
- At a few places the search of level 3 stays far from the player. At the spot used for the A recordings, no cart or crew comes within 30 m in about one chase of twelve.
