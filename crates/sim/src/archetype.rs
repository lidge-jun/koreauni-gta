//! Copy of ARCHETYPES in src/contracts/archetypes.ts. table_hash() lets the bridge detect a difference at start-up.
use crate::abi::kind;

#[derive(Clone, Copy, Debug)]
pub struct Archetype {
    pub index: u32,
    pub kind: u32,
    pub length: f32,
    pub width: f32,
    pub height: f32,
    pub max_speed: f32,
}
const fn a(index: u32, kind: u32, length: f32, width: f32, height: f32, max_speed: f32) -> Archetype {
    Archetype { index, kind, length, width, height, max_speed }
}
pub const STUDENT_A: u32 = 10;
pub const STUDENT_D: u32 = 13;
pub const SHOPKEEPER: u32 = 14;
pub const RESIDENT: u32 = 15;
pub const ASSISTANT: u32 = 20;
pub const DRONE: u32 = 21;
pub const SEDAN: u32 = 30;
pub const HATCHBACK: u32 = 31;
pub const TAXI: u32 = 32;
pub const SUV: u32 = 33;
pub const VAN: u32 = 34;
pub const BUS: u32 = 35;
pub const SHUTTLE: u32 = 36;
pub const PATROL_CART: u32 = 38;
pub const SCOOTER: u32 = 40;
pub const KICKBOARD: u32 = 41;
pub const EAGLE: u32 = 60;

/// Only the archetypes that this crate creates.
pub const TABLE: [Archetype; 19] = [
    a(10, kind::PED, 0.4, 0.5, 1.74, 5.0),
    a(11, kind::PED, 0.4, 0.5, 1.62, 5.0),
    a(12, kind::PED, 0.4, 0.5, 1.78, 5.0),
    a(13, kind::PED, 0.4, 0.5, 1.6, 5.0),
    a(14, kind::PED, 0.4, 0.5, 1.68, 4.0),
    a(15, kind::PED, 0.4, 0.5, 1.65, 3.0),
    a(20, kind::PURSUER, 0.4, 0.5, 1.75, 5.4),
    a(21, kind::PURSUER, 0.8, 0.8, 0.3, 14.0),
    a(30, kind::VEHICLE, 4.9, 1.86, 1.47, 28.0),
    a(31, kind::VEHICLE, 4.1, 1.76, 1.49, 26.0),
    a(32, kind::VEHICLE, 4.9, 1.86, 1.62, 28.0),
    a(33, kind::VEHICLE, 4.8, 1.92, 1.72, 27.0),
    a(34, kind::VEHICLE, 5.2, 2.0, 2.0, 26.0),
    a(35, kind::VEHICLE, 11.0, 2.5, 3.3, 18.0),
    a(36, kind::VEHICLE, 8.0, 2.3, 2.9, 19.0),
    a(38, kind::VEHICLE, 2.6, 1.3, 1.9, 14.0),
    a(40, kind::VEHICLE, 1.95, 0.75, 1.1, 17.0),
    a(41, kind::VEHICLE, 1.2, 0.5, 1.2, 8.5),
    a(60, kind::BOSS, 7.0, 14.0, 4.0, 24.0),
];

pub fn get(index: u32) -> &'static Archetype {
    TABLE.iter().find(|a| a.index == index).unwrap_or(&TABLE[0])
}
pub fn known(index: u32) -> bool {
    TABLE.iter().any(|a| a.index == index)
}
/// FNV-1a over index, kind and the sizes and speed in hundredths.
pub fn table_hash() -> u32 {
    let mut h = 0x811c_9dc5u32;
    for t in TABLE.iter() {
        let c = |v: f32| (v * 100.0 + 0.5) as u32;
        for w in [t.index, t.kind, c(t.length), c(t.width), c(t.height), c(t.max_speed)] {
            h = (h ^ w).wrapping_mul(0x0100_0193);
        }
    }
    h
}
/// Road class: 0 two-wheeler, 1 car, 2 long vehicle.
pub fn road_class(index: u32) -> usize {
    match index {
        SCOOTER | KICKBOARD => 0,
        BUS | SHUTTLE => 2,
        _ => 1,
    }
}
