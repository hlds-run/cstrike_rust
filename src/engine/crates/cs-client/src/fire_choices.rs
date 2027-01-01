//! Shared view animation and discrete game sound selection for recorded CS client events.
//! Extracted from the upstream native event-dispatch table; no renderer or audio device dependency.
use gs_protocol::structs::EventArgs;

/// View animation choice of a fire event.
#[derive(Debug, Clone, Copy)]
pub enum Anim {
    /// `base + RandomLong(0, spread)`.
    Random(i32, i32),
    /// `bparam1 ? last : base + RandomLong(0, spread)`.
    LastShot {
        last: i32,
        base: i32,
        spread: i32,
    },
    Glock18,
    P228,
    Usp,
    M4a1,
}

impl Anim {
    pub fn sequence_with(
        self,
        args: &EventArgs,
        shield: bool,
        mut rl: impl FnMut(i32, i32) -> i32,
    ) -> i32 {
        let empty = args.bparam1() != 0;
        match self {
            Anim::Random(base, spread) => base + rl(0, spread),
            Anim::LastShot { last, base, spread } => {
                if empty {
                    last
                } else {
                    base + rl(0, spread)
                }
            }
            Anim::Glock18 => match (shield, empty) {
                (true, true) => 3,
                (true, false) => 1,
                (false, true) => 6,
                (false, false) => 5,
            },
            Anim::P228 => match (shield, empty) {
                (true, true) => 3,
                (true, false) => 1 + rl(0, 1),
                (false, true) => 4,
                (false, false) => 1 + rl(0, 2),
            },
            Anim::Usp => {
                if shield {
                    if empty { 3 } else { 1 + rl(0, 1) }
                } else if args.bparam2() != 0 {
                    if empty { 4 } else { 1 + rl(0, 2) }
                } else if empty {
                    12
                } else {
                    9 + rl(0, 2)
                }
            }
            Anim::M4a1 => {
                if args.bparam1() != 0 {
                    1 + rl(0, 2)
                } else {
                    8 + rl(0, 2)
                }
            }
        }
    }
}

/// Fire sound choice.
#[derive(Debug, Clone, Copy)]
pub enum Sound {
    /// One sample with attenuation; pitch `94 + RandomLong(0, 15)`.
    Fixed(&'static str, f32),
    /// `RandomLong(0,1) ? a : b` drawn before the pitch.
    Pick(&'static str, &'static str, f32),
    Usp,
    M4a1,
}

impl Sound {
    pub fn choose_with(
        self,
        args: &EventArgs,
        mut random: impl FnMut(i32, i32) -> i32,
    ) -> (String, f32, i32) {
        match self {
            Sound::Fixed(s, attn) => (s.to_owned(), attn, 94 + random(0, 15)),
            Sound::Pick(a, b, attn) => {
                let s = if random(0, 1) != 0 { a } else { b };
                (s.to_owned(), attn, 94 + random(0, 15))
            }
            Sound::Usp => {
                if args.bparam2() != 0 {
                    ("weapons/usp1.wav".to_owned(), 2.0, 94 + random(0, 15))
                } else {
                    (
                        "weapons/usp_unsil-1.wav".to_owned(),
                        0.8,
                        87 + random(0, 18),
                    )
                }
            }
            Sound::M4a1 => {
                if args.bparam1() != 0 {
                    ("weapons/m4a1-1.wav".to_owned(), 1.4, 94 + random(0, 15))
                } else {
                    let s = if random(0, 1) != 0 {
                        "weapons/m4a1_unsil-1.wav"
                    } else {
                        "weapons/m4a1_unsil-2.wav"
                    };
                    (s.to_owned(), 0.52, 94 + random(0, 15))
                }
            }
        }
    }
}

pub fn fire_choices(name: &str) -> Option<(Anim, Sound)> {
    Some(match name {
        "ak47" => (Anim::Random(3, 2), Sound::Fixed("weapons/ak47-1.wav", 0.4)),
        "aug" => (Anim::Random(3, 2), Sound::Fixed("weapons/aug-1.wav", 0.48)),
        "awp" => (Anim::Random(1, 2), Sound::Fixed("weapons/awp1.wav", 0.28)),
        "deagle" => (
            Anim::LastShot {
                last: 3,
                base: 1,
                spread: 1,
            },
            Sound::Fixed("weapons/deagle-1.wav", 0.6),
        ),
        "famas" => (
            Anim::Random(3, 2),
            Sound::Pick("weapons/famas-1.wav", "weapons/famas-2.wav", 0.48),
        ),
        "fiveseven" => (
            Anim::LastShot {
                last: 3,
                base: 1,
                spread: 1,
            },
            Sound::Fixed("weapons/fiveseven-1.wav", 0.8),
        ),
        "g3sg1" => (Anim::Random(1, 1), Sound::Fixed("weapons/g3sg1-1.wav", 0.4)),
        "galil" => (
            Anim::Random(3, 2),
            Sound::Pick("weapons/galil-1.wav", "weapons/galil-2.wav", 0.4),
        ),
        "glock18" => (Anim::Glock18, Sound::Fixed("weapons/glock18-2.wav", 0.8)),
        "m249" => (Anim::Random(1, 1), Sound::Fixed("weapons/m249-1.wav", 0.52)),
        "m3" => (Anim::Random(1, 1), Sound::Fixed("weapons/m3-1.wav", 0.48)),
        "m4a1" => (Anim::M4a1, Sound::M4a1),
        "mac10" => (
            Anim::Random(3, 2),
            Sound::Fixed("weapons/mac10-1.wav", 0.72),
        ),
        "mp5n" => (Anim::Random(3, 2), Sound::Fixed("weapons/mp5-1.wav", 0.64)),
        "p228" => (Anim::P228, Sound::Fixed("weapons/p228-1.wav", 0.8)),
        "p90" => (Anim::Random(3, 2), Sound::Fixed("weapons/p90-1.wav", 0.64)),
        "scout" => (
            Anim::Random(1, 1),
            Sound::Fixed("weapons/scout_fire-1.wav", 1.6),
        ),
        "sg550" => (Anim::Random(1, 1), Sound::Fixed("weapons/sg550-1.wav", 0.4)),
        "sg552" => (Anim::Random(3, 2), Sound::Fixed("weapons/sg552-1.wav", 0.4)),
        "tmp" => (Anim::Random(3, 2), Sound::Fixed("weapons/tmp-1.wav", 1.6)),
        "ump45" => (
            Anim::Random(3, 2),
            Sound::Fixed("weapons/ump45-1.wav", 0.64),
        ),
        "usp" => (Anim::Usp, Sound::Usp),
        "xm1014" => (
            Anim::Random(1, 1),
            Sound::Fixed("weapons/xm1014-1.wav", 0.52),
        ),
        _ => return None,
    })
}
