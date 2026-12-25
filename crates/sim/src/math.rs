//! Deterministic maths. std trigonometry differs between platforms, so the simulation never calls it.
pub const PI: f32 = core::f32::consts::PI;
pub const TAU: f32 = core::f32::consts::TAU;
pub const HALF_PI: f32 = core::f32::consts::FRAC_PI_2;

pub fn sin_cos(a: f32) -> (f32, f32) {
    let k = (a * (2.0 / PI) + 0.5).floor();
    let r = (a - k * 1.570_312_5) - k * 4.838_268e-4;
    let r2 = r * r;
    let s = r * (1.0 + r2 * (-1.0 / 6.0 + r2 * (1.0 / 120.0 - r2 / 5040.0)));
    let c = 1.0 + r2 * (-0.5 + r2 * (1.0 / 24.0 + r2 * (-1.0 / 720.0 + r2 / 40320.0)));
    match (k as i64) & 3 {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}

fn atan01(t: f32) -> f32 {
    let (base, x) = if t > 0.414_213_56 { (PI / 4.0, (t - 1.0) / (t + 1.0)) } else { (0.0, t) };
    let x2 = x * x;
    base + x * (1.0 + x2 * (-1.0 / 3.0 + x2 * (0.2 + x2 * (-1.0 / 7.0 + x2 * (1.0 / 9.0 - x2 / 11.0)))))
}

pub fn atan2(y: f32, x: f32) -> f32 {
    let (ax, ay) = (x.abs(), y.abs());
    if ax + ay < 1e-12 {
        return 0.0;
    }
    let a = if ay <= ax { atan01(ay / ax) } else { HALF_PI - atan01(ax / ay) };
    let a = if x < 0.0 { PI - a } else { a };
    if y < 0.0 { -a } else { a }
}

/// Unit vector for a yaw.
#[inline]
pub fn forward(yaw: f32) -> (f32, f32) {
    let (s, c) = sin_cos(yaw);
    (-s, -c)
}
#[inline]
pub fn yaw_of(x: f32, z: f32) -> f32 {
    atan2(-x, -z)
}
/// Angle in -PI..PI.
#[inline]
pub fn wrap(a: f32) -> f32 {
    let r = a - TAU * ((a + PI) / TAU).floor();
    if r > PI { r - TAU } else { r }
}
#[inline]
pub fn len(x: f32, z: f32) -> f32 {
    (x * x + z * z).sqrt()
}
#[inline]
pub fn dist2(ax: f32, az: f32, bx: f32, bz: f32) -> f32 {
    (ax - bx) * (ax - bx) + (az - bz) * (az - bz)
}
#[inline]
pub fn dist(ax: f32, az: f32, bx: f32, bz: f32) -> f32 {
    dist2(ax, az, bx, bz).sqrt()
}
/// Unit vector and length. A zero vector stays zero.
#[inline]
pub fn unit(x: f32, z: f32) -> (f32, f32, f32) {
    let l = len(x, z);
    if l > 1e-6 { (x / l, z / l, l) } else { (0.0, 0.0, 0.0) }
}
#[inline]
pub fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
#[inline]
pub fn approach(v: f32, to: f32, step: f32) -> f32 {
    if v < to { (v + step).min(to) } else { (v - step).max(to) }
}
/// Closest point on a segment: position along it (0..1) and squared distance.
#[inline]
pub fn seg_point(px: f32, pz: f32, ax: f32, az: f32, bx: f32, bz: f32) -> (f32, f32) {
    let (dx, dz) = (bx - ax, bz - az);
    let l2 = dx * dx + dz * dz;
    let t = if l2 > 1e-12 { (((px - ax) * dx + (pz - az) * dz) / l2).clamp(0.0, 1.0) } else { 0.0 };
    (t, dist2(px, pz, ax + dx * t, az + dz * t))
}
/// Crossing of segments p-q and a-b: position along each, 0..1.
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn seg_cross(px: f32, pz: f32, qx: f32, qz: f32, ax: f32, az: f32, bx: f32, bz: f32) -> Option<(f32, f32)> {
    let (rx, rz, sx, sz) = (qx - px, qz - pz, bx - ax, bz - az);
    let d = rx * sz - rz * sx;
    if d.abs() < 1e-9 {
        return None;
    }
    let t = ((ax - px) * sz - (az - pz) * sx) / d;
    let u = ((ax - px) * rz - (az - pz) * rx) / d;
    if (0.0..=1.0).contains(&t) && (0.0..=1.0).contains(&u) { Some((t, u)) } else { None }
}
/// Squared distance between two segments.
#[allow(clippy::too_many_arguments)]
pub fn seg_seg_dist2(ax: f32, az: f32, bx: f32, bz: f32, cx: f32, cz: f32, dx: f32, dz: f32) -> f32 {
    if seg_cross(ax, az, bx, bz, cx, cz, dx, dz).is_some() {
        return 0.0;
    }
    seg_point(ax, az, cx, cz, dx, dz)
        .1
        .min(seg_point(bx, bz, cx, cz, dx, dz).1)
        .min(seg_point(cx, cz, ax, az, bx, bz).1)
        .min(seg_point(dx, dz, ax, az, bx, bz).1)
}
