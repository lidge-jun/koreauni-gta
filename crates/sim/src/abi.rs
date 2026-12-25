//! Records shared with TypeScript. Keep in step with src/contracts/sim.ts and src/sim/abi.ts.
use core::mem::{align_of, offset_of, size_of};

pub const ABI_VERSION: u32 = 1;
/// Slots below this belong to the simulation (SIM_INDEX_LIMIT in entity.ts).
pub const SLOT_LIMIT: u32 = 4096;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Agent {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub yaw_rate: f32,
    pub pitch: f32,
    pub roll: f32,
    pub speed: f32,
    pub anim: f32,
    pub id: u32,
    pub arch: u32,
    pub flags: u32,
    pub state: u32,
}
/// half packs the half width in cm (low 16 bits) and the half length in cm (high 16 bits).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Obstacle {
    pub id: u32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: f32,
    pub vx: f32,
    pub vz: f32,
    pub half: u32,
}
impl Obstacle {
    pub fn pack(half_w: f32, half_l: f32) -> u32 {
        (half_w * 100.0 + 0.5) as u32 | (((half_l * 100.0 + 0.5) as u32) << 16)
    }
    pub fn half_w(&self) -> f32 {
        (self.half & 0xffff) as f32 * 0.01
    }
    pub fn half_l(&self) -> f32 {
        (self.half >> 16) as f32 * 0.01
    }
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Command {
    pub op: u32,
    pub target: u32,
    pub f: [f32; 6],
}
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Event {
    pub kind: u32,
    pub a: u32,
    pub b: u32,
    pub tick: u32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub value: f32,
}

const _: () = {
    assert!(size_of::<Agent>() == 64 && align_of::<Agent>() == 4);
    assert!(size_of::<Obstacle>() == 32 && size_of::<Command>() == 32 && size_of::<Event>() == 32);
    assert!(offset_of!(Agent, id) == 48 && offset_of!(Agent, arch) == 52 && offset_of!(Agent, flags) == 56 && offset_of!(Agent, state) == 60);
};

pub mod flag {
    pub const ACTIVE: u32 = 1;
    pub const FLEEING: u32 = 2;
    pub const PURSUING: u32 = 4;
    pub const BRAKING: u32 = 8;
    pub const BEACON: u32 = 16;
    pub const WANTS_PROXY: u32 = 32;
    pub const PHYSICS: u32 = 64;
    pub const DOWNED: u32 = 128;
    // Private to this lane until the contract lists them.
    pub const UMBRELLA: u32 = 256;
    pub const PHONE: u32 = 512;
    pub const GROUPED: u32 = 1024;
    pub const RETURNING: u32 = 2048;
}
pub mod op {
    pub const SPAWN: u32 = 1;
    pub const DESPAWN: u32 = 2;
    pub const SET_WARNING: u32 = 3;
    pub const STARTLE: u32 = 4;
    pub const TAKEOVER: u32 = 5;
    pub const RELEASE: u32 = 6;
    pub const DENSITY: u32 = 7;
    pub const DISGUISE: u32 = 8;
    /// f: x, y, z, yaw, half horizontal view angle in radians.
    pub const VIEW: u32 = 16;
    /// f: rain amount 0..1.
    pub const RAIN: u32 = 17;
    /// target, f: seconds lying down.
    pub const DOWN: u32 = 18;
    /// target: a vehicle that no longer has a driver.
    pub const ABANDON: u32 = 19;
}
pub mod event {
    pub const SPAWNED: u32 = 1;
    pub const DESPAWNED: u32 = 2;
    pub const CAUGHT: u32 = 3;
    pub const PURSUIT_CHANGED: u32 = 4;
    pub const NEAR_MISS: u32 = 5;
    pub const HONK: u32 = 6;
    pub const DOWNED: u32 = 16;
    pub const BOSS_HIT: u32 = 17;
    pub const ABI_FAULT: u32 = 18;
}
/// Behaviour numbers for the low 8 bits of the state word.
pub mod behaviour {
    pub const NONE: u32 = 0;
    pub const CRUISE: u32 = 1;
    pub const YIELD: u32 = 2;
    pub const SIGNAL: u32 = 3;
    pub const BLOCKED: u32 = 4;
    pub const SWERVE: u32 = 5;
    pub const MANOEUVRE: u32 = 6;
    pub const PARKED: u32 = 7;
    pub const WALK: u32 = 16;
    pub const WAIT_CROSS: u32 = 17;
    pub const CROSS: u32 = 18;
    pub const IDLE: u32 = 19;
    pub const DODGE: u32 = 20;
    pub const FLEE: u32 = 21;
    pub const COWER: u32 = 22;
    pub const DOWN: u32 = 23;
    pub const PATROL: u32 = 32;
    pub const SUSPICIOUS: u32 = 33;
    pub const CHASE: u32 = 34;
    pub const INTERCEPT: u32 = 35;
    pub const SEARCH: u32 = 36;
    pub const RETURN: u32 = 37;
    pub const ROADBLOCK: u32 = 38;
    pub const CREW_OUT: u32 = 39;
    pub const CIRCLE: u32 = 40;
    pub const DIVE_WARNING: u32 = 41;
    pub const DIVE: u32 = 42;
    pub const STUNNED: u32 = 43;
}
pub mod kind {
    pub const PLAYER: u32 = 1;
    pub const PED: u32 = 2;
    pub const VEHICLE: u32 = 3;
    pub const PURSUER: u32 = 4;
    pub const BOSS: u32 = 6;
}
pub fn make_id(kind: u32, generation: u32, slot: u32) -> u32 {
    (kind << 28) | ((generation & 0xff) << 20) | (slot & 0xf_ffff)
}
pub fn slot_of(id: u32) -> u32 {
    id & 0xf_ffff
}
pub fn kind_of(id: u32) -> u32 {
    id >> 28
}
