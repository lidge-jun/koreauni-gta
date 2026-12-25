//! PCG32. One stream per subsystem keeps a change in one from disturbing the others.
#[derive(Clone, Copy, Debug, Default)]
pub struct Rng {
    pub state: u64,
    inc: u64,
}

impl Rng {
    pub fn new(seed: u32, stream: u32) -> Rng {
        let mut r = Rng { state: 0, inc: ((stream as u64) << 1) | 1 };
        r.next_u32();
        r.state = r.state.wrapping_add((seed as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15));
        r.next_u32();
        r
    }
    pub fn next_u32(&mut self) -> u32 {
        let old = self.state;
        self.state = old.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(self.inc);
        let x = (((old >> 18) ^ old) >> 27) as u32;
        x.rotate_right((old >> 59) as u32)
    }
    /// 0 <= v < 1
    pub fn unit(&mut self) -> f32 {
        (self.next_u32() >> 8) as f32 * (1.0 / 16_777_216.0)
    }
    pub fn range(&mut self, a: f32, b: f32) -> f32 {
        a + (b - a) * self.unit()
    }
    /// 0 <= v < n. n must be positive.
    pub fn below(&mut self, n: u32) -> u32 {
        ((self.next_u32() as u64 * n as u64) >> 32) as u32
    }
    pub fn chance(&mut self, p: f32) -> bool {
        self.unit() < p
    }
}
