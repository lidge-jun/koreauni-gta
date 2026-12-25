//! The object that JavaScript holds. Buffers belong to Rust and stay where they are for the life of a Sim.
use crate::abi::*;
use crate::nav::Nav;
use crate::world::{World, DT};
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Sim {
    world: Option<World>,
    seed: u32,
    sizes: (u32, u32, u32),
    error: String,
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Sim {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(seed: u32, max_agents: u32, max_obstacles: u32, max_commands: u32) -> Sim {
        Sim { world: None, seed, sizes: (max_agents, max_obstacles, max_commands), error: String::new() }
    }
    pub fn abi_version() -> u32 {
        ABI_VERSION
    }
    pub fn archetype_hash() -> u32 {
        crate::archetype::table_hash()
    }
    /// False when the file is unusable. last_error() then names the reason.
    pub fn load_nav(&mut self, bytes: &[u8]) -> bool {
        let (agents, obstacles, commands) = self.sizes;
        if !(1..=SLOT_LIMIT).contains(&agents) || obstacles == 0 || commands == 0 {
            self.error = format!("capacities {agents}/{obstacles}/{commands} are not usable: agents 1..={SLOT_LIMIT}, the others at least 1");
            return false;
        }
        match Nav::parse(bytes) {
            Ok(n) => {
                self.world = Some(World::new(n, self.seed, agents, obstacles, commands));
                self.error.clear();
                true
            }
            Err(e) => {
                self.world = None;
                self.error = e.to_string();
                false
            }
        }
    }
    pub fn last_error(&self) -> String {
        self.error.clone()
    }
    /// Returns the number of events, or 0xffffffff when the call itself is wrong.
    pub fn step(&mut self, tick: u32, dt: f32, obstacles: u32, commands: u32) -> u32 {
        let (_, max_obstacles, max_commands) = self.sizes;
        let Some(w) = &mut self.world else {
            self.error = "step before load_nav".into();
            return u32::MAX;
        };
        if (dt - DT).abs() > 1e-4 || obstacles > max_obstacles || commands > max_commands {
            self.error = format!("step(dt {dt}, obstacles {obstacles}, commands {commands}): dt must be 1/60, at most {max_obstacles} obstacles and {max_commands} commands");
            return u32::MAX;
        }
        w.step(tick, obstacles as usize, commands as usize) as u32
    }
    pub fn reset(&mut self, seed: u32) {
        self.seed = seed;
        if let Some(w) = &mut self.world {
            w.reset(seed);
        }
    }
    pub fn prev_ptr(&self) -> u32 {
        self.world.as_ref().map_or(0, |w| w.prev.as_ptr() as usize as u32)
    }
    pub fn curr_ptr(&self) -> u32 {
        self.world.as_ref().map_or(0, |w| w.curr.as_ptr() as usize as u32)
    }
    pub fn obstacles_ptr(&self) -> u32 {
        self.world.as_ref().map_or(0, |w| w.obstacles.as_ptr() as usize as u32)
    }
    pub fn commands_ptr(&self) -> u32 {
        self.world.as_ref().map_or(0, |w| w.commands.as_ptr() as usize as u32)
    }
    pub fn events_ptr(&self) -> u32 {
        self.world.as_ref().map_or(0, |w| w.events.as_ptr() as usize as u32)
    }
    pub fn state_hash(&self) -> u32 {
        self.world.as_ref().map_or(0, |w| w.state_hash())
    }
    /// 0 none, 1 suspicious, 2 chasing, 3 searching.
    pub fn pursuit_state(&self) -> u32 {
        self.world.as_ref().map_or(0, |w| w.pursuit.code())
    }
    pub fn pursuers(&self) -> u32 {
        self.world.as_ref().map_or(0, |w| w.pursuit.pursuers)
    }
    pub fn escape(&self) -> f32 {
        self.world.as_ref().map_or(0.0, |w| w.pursuit.escape())
    }
    pub fn warning(&self) -> u32 {
        self.world.as_ref().map_or(0, |w| w.pursuit.level as u32)
    }
}
impl Sim {
    /// For native tools and tests.
    pub fn world(&mut self) -> Option<&mut World> {
        self.world.as_mut()
    }
}
