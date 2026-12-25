//! Deterministic traffic, crowd and pursuit simulation for the Anam map.
//! Coordinates follow src/contracts/math.ts: x east, y up, z south, yaw 0 faces north and grows to the left.
pub mod abi;
pub mod archetype;
pub mod crowd;
pub mod flyer;

pub mod grid;
pub mod junction;

pub mod math;
pub mod motion;

pub mod nav;
pub mod officer;
pub mod path;
pub mod population;
pub mod pursuit;


pub mod rng;
pub mod roads;
pub mod route;
pub mod senses;

#[cfg(feature = "town")]
pub mod town;
pub mod traffic;
pub mod units;

pub mod world;

pub mod facade;
