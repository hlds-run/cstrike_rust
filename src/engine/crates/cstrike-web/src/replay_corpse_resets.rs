//! Additional, recording-backed POV corpse boundaries when EV_RemoveAllDecals
//! was not carried by the DEM. Do not treat round outcomes as round starts:
//! deaths during the end-of-round interval still produce valid corpses.
use super::cstr;
use gs_hltv::world::World;
use serde_json::{Value,json};

#[derive(Clone,Copy)]
pub(crate) enum Signal { NativeReset, HudReset(bool), Clock(i16), Score(usize,i16), Outcome }

pub(crate) fn signal(name:&str,p:&[u8],own:bool)->Option<Signal>{
    match name {
        "ResetHUD" if p.len()<=1=>Some(Signal::HudReset(own)),
        "RoundTime" if p.len()==2=>Some(Signal::Clock(i16::from_le_bytes([p[0],p[1]]))),
        "TeamScore"=>{
            let end=p.iter().position(|b|*b==0)?;
            let team=match &p[..end]{b"CT"=>0,b"TERRORIST"=>1,_=>return None};
            let s=p.get(end+1..end+3)?;
            Some(Signal::Score(team,i16::from_le_bytes([s[0],s[1]])))
        }
        "TextMsg" if p.len()>=2=>matches!(cstr(&p[1..]).as_str(),"#Terrorists_Win"|"#Target_Bombed"|"#VIP_Assassinated"|"#Terrorists_Escaped"|"#Hostages_Not_Rescued"|"#CTs_Win"|"#Bomb_Defused"|"#Target_Saved"|"#All_Hostages_Rescued"|"#VIP_Escaped"|"#CTs_PreventEscape"|"#Terrorists_Not_Escaped"|"#Round_Draw"|"#Game_Commencing"|"#Game_will_restart_in").then_some(Signal::Outcome),
        _=>None,
    }
}

/// Group a packet's receipts by recorded time. The server may transmit
/// ResetHUD before or after RoundTime in the very same packet. Native resets
/// take precedence; importantly, a standalone win/restart announcement or a
/// timer update from freeze time to live time does NOT remove corpses.
fn fallback_resets(mut evidence:Vec<(f64,Signal)>)->Vec<Value>{
    evidence.retain(|(t,_)|t.is_finite());
    evidence.sort_by(|a,b|a.0.total_cmp(&b.0));
    let has_clock=evidence.iter().any(|(_,s)|matches!(s,Signal::Clock(n) if *n>0));
    let mut scores=[None;2];let mut pending=None::<f64>;
    let mut result=Vec::new();let mut i=0;
    while i<evidence.len(){
        let time=evidence[i].0;let mut native=false;let mut hud=false;let mut own_hud=false;let mut clock=false;let mut zero=false;let mut outcome=false;let mut score_change=false;
        while i<evidence.len()&&evidence[i].0==time{
            match evidence[i].1 {
                Signal::NativeReset=>native=true,
                Signal::HudReset(own)=>{hud=true;own_hud|=own;},
                Signal::Clock(n)=>{clock|=n>0;zero|=n==0;},
                Signal::Score(team,n)=>{if let Some(old)=scores[team]{score_change|=n>old||n==0&&old>0;}scores[team]=Some(n);},
                Signal::Outcome=>outcome=true,
            }
            i+=1;
        }
        // A score/outcome in a previous packet marks the end, not the next
        // start. A subsequent positive RoundTime or local ResetHUD establishes
        // the next round even if the script was absent or the local POV dead.
        let after_end=pending.is_some_and(|t|t<time);
        let source=if native{None}
        else if hud&&zero&&(clock||after_end){Some("ResetHUD+RoundTime")}
        else if after_end&&clock&&!outcome{Some("RoundTimeAfterOutcome")}
        else if after_end&&own_hud&&!outcome{Some("ResetHUDAfterOutcome")}
        else if hud&&clock&&score_change{Some("ResetHUD+TeamScore+RoundTime")}
        else if own_hud&&!has_clock&&!outcome&&!score_change{Some("ResetHUDFallback")}
        else{None};
        if let Some(source)=source{result.push(json!({"time":time,"kind":"corpseReset","source":source,"window":0}));}
        if native||source.is_some(){pending=None;}
        else if outcome||score_change{pending=Some(time);}
    }
    result
}

/// Collect only a handful of typed receipt fields; no raw commands or user
/// text are returned. HLTV keeps its original exact decal-reset semantics.
pub(crate) fn collect(world:&World,mut evidence:Vec<(f64,Signal)>,effects:&[Value])->Vec<Value>{
    if world.is_hltv{return Vec::new();}
    for e in effects.iter().filter(|e|e["kind"]=="decalReset"){
        if let Some(t)=e["time"].as_f64(){evidence.push((t,Signal::NativeReset));}
    }
    fallback_resets(evidence)
}

/// Bounds are derived afresh from timestamps, not the last rendered frame.
/// Seeking backward therefore restores precisely the earlier round's corpses.
pub(crate) fn visible(corpses:&[Value],resets:&[f64],time:f64)->Vec<Value>{
    let reset=resets.partition_point(|t|*t<=time).checked_sub(1).map(|i|resets[i]).unwrap_or(f64::NEG_INFINITY);
    let stop=corpses.partition_point(|c|c["time"].as_f64().unwrap_or_default()<=time);
    corpses[..stop].iter().rev().take_while(|c|c["time"].as_f64().unwrap_or_default()>reset.max(time-609.)).take(64).cloned().collect()
}
#[cfg(test)]
mod tests{
    use super::*;
    fn times(r:Vec<Value>)->Vec<f64>{r.iter().map(|e|e["time"].as_f64().unwrap()).collect()}
    #[test]fn omitted_script_uses_later_round_evidence_not_end(){
        assert_eq!(times(fallback_resets(vec![(0.,Signal::Clock(120)),(5.,Signal::Outcome),(10.,Signal::HudReset(true)),(10.,Signal::Clock(0)),(10.,Signal::Clock(12)),(22.,Signal::Clock(120)),(30.,Signal::Outcome),(35.,Signal::Clock(12)),(47.,Signal::Clock(120))])),vec![10.,35.]);
    }
    #[test]fn score_only_and_native_precedence(){
        assert_eq!(times(fallback_resets(vec![(0.,Signal::Clock(120)),(0.,Signal::Score(0,0)),(20.,Signal::Score(0,1)),(25.,Signal::Clock(12)),(40.,Signal::Outcome),(45.,Signal::NativeReset),(45.,Signal::HudReset(true)),(45.,Signal::Clock(12)),(57.,Signal::Clock(120))])),vec![25.]);
    }
    #[test]fn standalone_restart_announcement_is_not_reset(){
        assert_eq!(times(fallback_resets(vec![(0.,Signal::Clock(120)),(20.,Signal::Outcome),(20.,Signal::HudReset(true)),(20.,Signal::Clock(100)),(25.,Signal::HudReset(true)),(25.,Signal::Clock(0)),(25.,Signal::Clock(120))])),vec![25.]);
    }
    #[test]fn staggered_round_clock_and_repeat_restart_announcement(){
        assert_eq!(times(fallback_resets(vec![(0.,Signal::Clock(120)),(20.,Signal::Outcome),(21.,Signal::Outcome),(21.,Signal::Clock(99)),(25.,Signal::HudReset(false)),(25.,Signal::Clock(0)),(25.087,Signal::Clock(120))])),vec![25.]);
    }
    #[test]fn no_clock_requires_local_living_spawn_not_spectator(){
        assert_eq!(times(fallback_resets(vec![(1.,Signal::HudReset(true)),(2.,Signal::HudReset(true))])),vec![1.,2.]);
        assert!(fallback_resets(vec![(0.,Signal::Clock(120)),(1.,Signal::HudReset(true)),(1.,Signal::Clock(119))]).is_empty());
        assert!(fallback_resets(vec![(0.,Signal::Outcome),(1.,Signal::HudReset(false))]).is_empty());
    }
    #[test]fn exact_cutoff_seek_and_same_tick_old_corpse(){
        let c=vec![json!({"time":2.0,"slot":1}),json!({"time":5.0,"slot":2}),json!({"time":6.0,"slot":3})];let r=vec![5.];
        assert_eq!(visible(&c,&r,4.9).len(),1);assert!(visible(&c,&r,5.).is_empty());assert_eq!(visible(&c,&r,6.)[0]["slot"],3);assert_eq!(visible(&c,&r,4.9)[0]["slot"],1);
    }
}
