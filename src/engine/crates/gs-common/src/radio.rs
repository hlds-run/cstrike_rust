//! Stock CS 1.6 radio sentence identifiers only. No arbitrary sentence, voice,
//! or URL is admitted. SendAudio consists of sender byte, NUL-terminated
//! sentence/sample, and a little-endian pitch short.
pub const STOCK_RADIO_PATHS: &[&str] = &[
    "sound/radio/blow.wav",
    "sound/radio/bombdef.wav",
    "sound/radio/bombpl.wav",
    "sound/radio/circleback.wav",
    "sound/radio/clear.wav",
    "sound/radio/com_followcom.wav",
    "sound/radio/com_getinpos.wav",
    "sound/radio/com_go.wav",
    "sound/radio/com_reportin.wav",
    "sound/radio/ct_affirm.wav",
    "sound/radio/ct_backup.wav",
    "sound/radio/ct_coverme.wav",
    "sound/radio/ct_enemys.wav",
    "sound/radio/ct_fireinhole.wav",
    "sound/radio/ct_imhit.wav",
    "sound/radio/ct_inpos.wav",
    "sound/radio/ct_point.wav",
    "sound/radio/ct_reportingin.wav",
    "sound/radio/ctwin.wav",
    "sound/radio/elim.wav",
    "sound/radio/enemydown.wav",
    "sound/radio/fallback.wav",
    "sound/radio/fireassis.wav",
    "sound/radio/flankthem.wav",
    "sound/radio/followme.wav",
    "sound/radio/getout.wav",
    "sound/radio/go.wav",
    "sound/radio/hitassist.wav",
    "sound/radio/hosdown.wav",
    "sound/radio/letsgo.wav",
    "sound/radio/locknload.wav",
    "sound/radio/matedown.wav",
    "sound/radio/meetme.wav",
    "sound/radio/moveout.wav",
    "sound/radio/negative.wav",
    "sound/radio/position.wav",
    "sound/radio/regroup.wav",
    "sound/radio/rescued.wav",
    "sound/radio/roger.wav",
    "sound/radio/rounddraw.wav",
    "sound/radio/sticktog.wav",
    "sound/radio/stormfront.wav",
    "sound/radio/takepoint.wav",
    "sound/radio/terwin.wav",
    "sound/radio/vip.wav",
];

pub fn stock_radio_path(name: &str) -> Option<&'static str> {
    let path = name.to_ascii_lowercase();
    STOCK_RADIO_PATHS.iter().copied().find(|p| *p==path || p.strip_prefix("sound/")==Some(path.as_str()))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RadioCue {
    pub sender: u8,
    pub path: &'static str,
    pub pitch: u16,
}

pub fn parse_radio(payload: &[u8]) -> Option<RadioCue> {
    let (&sender, rest) = payload.split_first()?;
    if sender > 32 {return None;}
    let end = rest.iter().position(|&b| b==0)?;
    if end==0 || end>64 || rest.len()!=end+3 {return None;}
    let name = std::str::from_utf8(&rest[..end]).ok()?.to_ascii_uppercase();
    let pitch=u16::from_le_bytes([rest[end+1],rest[end+2]]);
    if !(1..=255).contains(&pitch) {return None;}
    // The MRAD names are the original stock sentences (single WAV each).
    let path = if let Some(token)=name.strip_prefix("%!MRAD_") {
        match token {
            "GETINPOS" => "sound/radio/com_getinpos.wav",
            "GO" => "sound/radio/com_go.wav",
            "REPORTIN" => "sound/radio/com_reportin.wav",
            "FOLLOWCOM" => "sound/radio/com_followcom.wav",
            "AFFIRM" => "sound/radio/ct_affirm.wav",
            "BACKUP" => "sound/radio/ct_backup.wav",
            "COVERME" => "sound/radio/ct_coverme.wav",
            "ENEMYSPOT" => "sound/radio/ct_enemys.wav",
            "FIREINHOLE" => "sound/radio/ct_fireinhole.wav",
            "IMHIT" => "sound/radio/ct_imhit.wav",
            "INPOS" => "sound/radio/ct_inpos.wav",
            "POINT" => "sound/radio/ct_point.wav",
            "REPRTINGIN" => "sound/radio/ct_reportingin.wav",
            "CTWIN" => "sound/radio/ctwin.wav",
            "HOSDOWN" => "sound/radio/hosdown.wav",
            "LETSGO" => "sound/radio/letsgo.wav",
            "LOCKNLOAD" => "sound/radio/locknload.wav",
            "MATEDOWN" => "sound/radio/matedown.wav",
            "MOVEOUT" => "sound/radio/moveout.wav",
            "RESCUED" => "sound/radio/rescued.wav",
            "ROGER" => "sound/radio/roger.wav",
            "TERWIN" => "sound/radio/terwin.wav",
            "ENEMYDOWN" => "sound/radio/enemydown.wav",
            "ROUNDDRAW" => "sound/radio/rounddraw.wav",
            "ELIM" => "sound/radio/elim.wav",
            "GETOUT" => "sound/radio/getout.wav",
            "VIP" => "sound/radio/vip.wav",
            "BLOW" => "sound/radio/blow.wav",
            "BOMBDEF" => "sound/radio/bombdef.wav",
            "BOMBPL" => "sound/radio/bombpl.wav",
            "CLEAR" => "sound/radio/clear.wav",
            "FALLBACK" => "sound/radio/fallback.wav",
            "GOGOGO" => "sound/radio/com_go.wav",
            "HITASSIST" => "sound/radio/fireassis.wav",
            "REGROUP" => "sound/radio/regroup.wav",
            "STICKTOG" => "sound/radio/sticktog.wav",
            "TAKEPOINT" => "sound/radio/takepoint.wav",
            "POSITION" => "sound/radio/position.wav",
            "CIRCLEBACK" => "sound/radio/circleback.wav",
            "FOLLOWME" => "sound/radio/followme.wav",
            "MEETME" => "sound/radio/meetme.wav",
            "STORMFRONT" => "sound/radio/stormfront.wav",
            "NEGATIVE" => "sound/radio/negative.wav",
            _=>return None,
        }
    } else {stock_radio_path(&name)?};
    Some(RadioCue{sender,path,pitch})
}

#[cfg(test)]
mod tests {
    use super::*;
    fn packet(name:&str,sender:u8,pitch:u16)->Vec<u8>{
        let mut p=vec![sender];p.extend(name.as_bytes());p.push(0);p.extend(pitch.to_le_bytes());p
    }
    #[test] fn stock_radio_and_direct_paths(){
        for (name,path,sender,pitch) in [
            ("%!MRAD_FIREINHOLE","sound/radio/ct_fireinhole.wav",7,102),
            ("%!MRAD_ctwin","sound/radio/ctwin.wav",0,100),
            ("%!MRAD_terwin","sound/radio/terwin.wav",0,100),
            ("%!MRAD_BOMBPL","sound/radio/bombpl.wav",0,100),
            ("%!MRAD_HITASSIST","sound/radio/fireassis.wav",2,98),
            ("radio/ctwin.wav","sound/radio/ctwin.wav",0,100),
        ] {assert_eq!(parse_radio(&packet(name,sender,pitch)),Some(RadioCue{sender,path,pitch}));}
        for path in STOCK_RADIO_PATHS {assert_eq!(stock_radio_path(path),Some(*path));}
        for name in ["%!MRAD_UNKNOWN","radio/unknown.wav","sound/music/theme.wav","radio/../ctwin.wav","https://example.com/ctwin.wav","text%!MRAD_CTWIN"] {assert!(parse_radio(&packet(name,0,100)).is_none());}
        assert!(parse_radio(&packet("%!MRAD_CTWIN",33,100)).is_none());
        assert!(parse_radio(&packet("%!MRAD_CTWIN",0,0)).is_none());
        let mut p=packet("%!MRAD_CTWIN",0,100);p.pop();assert!(parse_radio(&p).is_none());
    }
}
