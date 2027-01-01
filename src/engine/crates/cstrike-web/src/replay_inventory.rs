//! Metadata-only inspection of actual framed GoldSrc protocol messages.
//! The inventory only returns counts, indexed timing and occurrence ordinals; typed fields are separately decoded.
use gs_hltv::world::{ReplayMessageCount, World};
use gs_protocol::state::SVC_NAMES;
use serde_json::{json, Value};

fn identifier(bytes: &[u8]) -> Option<String> {
    let n=bytes.split(|&b| b==0).next()?;
    if n.is_empty() || n.len()>96 || !n.iter().all(|b| b.is_ascii_alphanumeric() || matches!(b,b'_'|b'.'|b'/'|b'-')) { return None; }
    String::from_utf8(n.to_vec()).ok()
}
fn row(group:&str,id:&str,name:&str,coverage:&str,c:&ReplayMessageCount)->Value {
    json!({"group":group,"id":id,"name":name,"coverage":coverage,"count":c.count,
       "first":c.first,"last":c.last,"indexed":c.times.len()})
}
pub(crate) fn user_key(id:u8,name:&[u8;16])->String {
    format!("{id}:{}",name.iter().map(|b|format!("{b:02x}")).collect::<String>())
}
fn user_coverage(name:&str)->&'static str {
    match name {
        "TeamInfo"|"TeamScore"|"DeathMsg"|"ScoreInfo"|"SpecHealth2"|"HLTV"|
        "ScoreAttrib"|"Account"|"Money"|"Battery"|"CurWeapon"|"AmmoX"|"WeaponList"|
        "BarTime"|"BarTime2"|"BombDrop"|"BombPickup"|"RoundTime"|"TextMsg"|"ScreenFade"|"ClCorpse"|"Brass"|"Location"|"Spectator"|"ShowTimer"|"ResetHUD"|"Health"|"SetFOV"|"Damage"|"StatusIcon"|"ReloadSound"|
        "ItemStatus"|"HideWeapon"|"HealthInfo"|"Fog"|"HostagePos"|"HostageK"|"Radar"|"Scenario"|"Crosshair"|
        "NVGToggle"|"FlashBat"|"Flashlight"|"Train"|
        "InitHUD"|"ViewMode"|"ADStop"|"GameMode"|"AllowSpec"|"Geiger"|"ForceCam"|"ShadowIdx"|"StatusValue"|"MOTD"|"StatusText"|"ShowMenu"|"SendAudio" => "Partial",
        "SayText"|"HudText"|"HudTextPro"|"HudTextArgs"|"ServerName" => "Excluded",
        _ => "Counted",
    }
}
fn service_coverage(id:u8)->&'static str {
    match id {
        1|3|4|5|6|7|10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|27|28|29|30|35|36|37|38|39|40|41|42|43|44|45|46|47|48|50|51|54|55 => "Partial",
        8|9|26|31|32|34|52|53|56|57|58 => "Excluded",
        _ => "Counted",
    }
}
fn temp_coverage(id:u8)->&'static str {
    match id {
        0..=15|17..=25|27|28|30|31|99..=127 => "Partial",
        29 => "Excluded",
        _ => "Counted",
    }
}
pub(crate) fn temp_name(id:u8)->&'static str {
    match id {
      0=>"TE_BEAMPOINTS",1=>"TE_BEAMENTPOINT",2=>"TE_GUNSHOT",3=>"TE_EXPLOSION",
      4=>"TE_TAREXPLOSION",5=>"TE_SMOKE",6=>"TE_TRACER",7=>"TE_LIGHTNING",
      8=>"TE_BEAMENTS",9=>"TE_SPARKS",10=>"TE_LAVASPLASH",11=>"TE_TELEPORT",
      12=>"TE_EXPLOSION2",13=>"TE_BSPDECAL",14=>"TE_IMPLOSION",15=>"TE_SPRITETRAIL",
      17=>"TE_SPRITE",18=>"TE_BEAMSPRITE",19=>"TE_BEAMTORUS",20=>"TE_BEAMDISK",
      21=>"TE_BEAMCYLINDER",22=>"TE_BEAMFOLLOW",23=>"TE_GLOWSPRITE",24=>"TE_BEAMRING",
      25=>"TE_STREAK_SPLASH",27=>"TE_DLIGHT",28=>"TE_ELIGHT",29=>"TE_TEXTMESSAGE",
      30=>"TE_LINE",31=>"TE_BOX",99=>"TE_KILLBEAM",100=>"TE_LARGEFUNNEL",
      101=>"TE_BLOODSTREAM",102=>"TE_SHOWLINE",103=>"TE_BLOOD",104=>"TE_DECAL",
      105=>"TE_FIZZ",106=>"TE_MODEL",107=>"TE_EXPLODEMODEL",108=>"TE_BREAKMODEL",
      109=>"TE_GUNSHOTDECAL",110=>"TE_SPRITE_SPRAY",111=>"TE_ARMOR_RICOCHET",
      112=>"TE_PLAYERDECAL",113=>"TE_BUBBLES",114=>"TE_BUBBLETRAIL",115=>"TE_BLOODSPRITE",
      116=>"TE_WORLDDECAL",117=>"TE_WORLDDECALHIGH",118=>"TE_DECALHIGH",119=>"TE_PROJECTILE",
      120=>"TE_SPRAY",121=>"TE_PLAYERSPRITES",122=>"TE_PARTICLEBURST",123=>"TE_FIREFIELD",
      124=>"TE_PLAYERATTACHMENT",125=>"TE_KILLPLAYERATTACHMENTS",126=>"TE_MULTIGUNSHOT",
      127=>"TE_USERTRACER",_=>"Unknown temp entity",
    }
}
fn script_coverage(name:&str)->&'static str {
    let short=name.strip_prefix("events/").and_then(|n|n.strip_suffix(".sc")).unwrap_or("");
    if matches!(short,"knife"|"elite_left"|"elite_right"|"decal_reset"|"createsmoke"|"createexplo")
        || super::fire_choices::fire_choices(short).is_some() {"Partial"} else {"Counted"}
}
fn director_counts(world:&World)->std::collections::BTreeMap<i32,ReplayMessageCount>{
    let mut counts=std::collections::BTreeMap::new();let mut budget=200_000;
    for c in &world.replay_director_commands{
        counts.entry(c.kind).or_insert_with(ReplayMessageCount::default).record(c.time,&mut budget);
    }
    for (time,_) in &world.replay_timescales{
        counts.entry(55).or_insert_with(ReplayMessageCount::default).record(*time,&mut budget);
    }
    counts
}
pub fn inventory(world:&World)->Value {
    let mut rows=Vec::new();
    for (&id,c) in &world.replay_service_counts {
        rows.push(row("Service",&id.to_string(),SVC_NAMES.get(usize::from(id)).unwrap_or(&"Unknown service"),service_coverage(id),c));
    }
    for ((id,name),c) in &world.replay_user_counts {
        let name_display=identifier(name).unwrap_or_else(||format!("User message {id}"));
        rows.push(row("User",&user_key(*id,name),&name_display,user_coverage(&name_display),c));
    }
    for (&id,c) in &world.replay_event_counts {
        let name_display=world.replay_event_name(i32::from(id)).and_then(identifier).unwrap_or_else(||format!("Event script {id}"));
        rows.push(row("Client event",&id.to_string(),&name_display,script_coverage(&name_display.to_ascii_lowercase()),c));
    }
    for (&id,c) in &world.replay_temp_counts {
        rows.push(row("Temp entity",&id.to_string(),temp_name(id),temp_coverage(id),c));
    }
    for (id,c) in director_counts(world){
        let name=if id==55{"svc_timescale"}else{usize::try_from(id).ok().and_then(|i|gs_hltv::director::NAMES.get(i).copied()).unwrap_or("Unknown director")};
        let coverage=if matches!(id,6|7|9|10){"Excluded"}else if matches!(id,1|2|3|4|8|11|12|14|15|55){"Partial"}else{"Counted"};
        rows.push(row("Director",&id.to_string(),name,coverage,&c));
    }
    json!(rows)
}
pub fn occurrences(world:&World,group:&str,id:&str,offset:usize)->Value {
    let director=if group=="Director"{director_counts(world)}else{Default::default()};
    let count=match group {
        "Director"=>id.parse::<i32>().ok().and_then(|n|director.get(&n)),
        "Service"=>id.parse::<u8>().ok().and_then(|n|world.replay_service_counts.get(&n)),
        "User"=>world.replay_user_counts.iter().find(|((n,name),_)|user_key(*n,name)==id).map(|(_,c)|c),
        "Client event"=>id.parse::<u16>().ok().and_then(|n|world.replay_event_counts.get(&n)),
        "Temp entity"=>id.parse::<u8>().ok().and_then(|n|world.replay_temp_counts.get(&n)),
        _=>None,
    };
    let Some(c)=count else {return json!({"count":0,"indexed":0,"times":[]});};
    let start=offset.min(c.times.len());let end=c.times.len().min(start+100);
    // Duplicate timestamps are legitimate, especially in sign-on packets.
    // Per-time ordinals must be computed across the entire index, not just
    // this page, or paging would associate a different payload with an event.
    let mut total=std::collections::HashMap::<u32,usize>::new();
    for t in &c.times{*total.entry(t.to_bits()).or_default()+=1;}
    let mut seen=std::collections::HashMap::<u32,usize>::new();
    let mut ordinals=Vec::new();let mut same_time_counts=Vec::new();
    for (i,t) in c.times[..end].iter().enumerate(){
        let key=t.to_bits();let ordinal=seen.entry(key).or_default();
        if i>=start{ordinals.push(*ordinal);same_time_counts.push(total.get(&key).copied().unwrap_or_default());}
        *ordinal+=1;
    }
    json!({"count":c.count,"indexed":c.times.len(),"offset":start,"times":&c.times[start..end],"ordinals":ordinals,"sameTimeCounts":same_time_counts})
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identifiers_do_not_export_arbitrary_payload() {
        assert_eq!(identifier(b"RoundTime\0PRIVATE").as_deref(),Some("RoundTime"));
        assert!(identifier(b"private message").is_none());
        assert_eq!(user_coverage("Damage"),"Partial"); // victim-local amounts, no attacker attribution
        assert_eq!(temp_name(115),"TE_BLOODSPRITE");
    }
}
