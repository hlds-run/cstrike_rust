//! Buy-area geometry derived from the loaded BSP and the native stock fallback.
//! No claim about buytime, server plugins, cvars or a player's current access.
use gs_formats::{bsp::Bsp,entities::Entity};
use serde_json::{Value,json};

// ReGameDLL_CS at 856e0d2361cf1f07bc004ad1c7f9aa3871030d33:
// triggers.cpp CBuyZone::Spawn/BuyTouch: team 1=T, 2=CT, 0 (or invalid)=both.
// multiplay_gamerules.cpp CheckMapConditions + player.cpp OLD_CheckBuyZone:
// if ANY func_buyzone exists, the fallback is disabled; otherwise a player
// can signal buy when within strictly 200 units in *3D* of one team spawn.
// Its orthogonal top-down projection is a circle. That is not a floor-level
// collision/navigation check or a recording of server-specific buy permission.
const FALLBACK_RADIUS:f32=200.;
fn team(e:&Entity)->&'static str {
    match e.get("team").and_then(|n|n.parse::<i32>().ok()){Some(1)=>"T",Some(2)=>"CT",_=>"both"}
}
fn finite(p:[f32;3])->bool {p.iter().all(|v|v.is_finite()&&v.abs()<1e6)}
pub fn buy_zones(bsp:&Bsp,entities:&[Entity])->Value {
    let mut explicit=entities.iter().filter(|e|e.classname()=="func_buyzone").peekable();
    let mut rows=Vec::new();
    if explicit.peek().is_some(){
        // In stock CBaseTrigger::InitTrigger the map angle is a movedir,
        // and SetMovedir clears pev angles. The brush vertices and original
        // entity origin therefore describe the actual trigger projection.
        for e in explicit.take(256){
            let Some(model)=e.brush_model().filter(|&n|n>0)else{continue};
            let Some(brush)=bsp.models.get(model)else{continue};
            let origin=e.vec3("origin").unwrap_or([0.;3]);
            if !finite(origin){continue;}
            let footprint=super::replay_overview::brush_footprint(bsp,brush,origin);
            if !footprint.is_empty(){rows.push(json!({"team":team(e),"source":"func_buyzone","model":model,"footprint":footprint}));}
        }
        return json!({"method":"bspBrush","areas":rows});
    }
    for (class,team) in [("info_player_deathmatch","T"),("info_player_start","CT")]{
        for origin in entities.iter().filter(|e|e.classname()==class).filter_map(|e|e.vec3("origin")).filter(|p|finite(*p)).take(256){
            rows.push(json!({"team":team,"source":"stockSpawnRadiusProjection","origin":origin,"radius":FALLBACK_RADIUS}));
        }
    }
    if rows.is_empty(){json!({"method":"unavailable","areas":[]})}else{json!({"method":"stockSpawnRadiusProjection","areas":rows,"radius":FALLBACK_RADIUS})}
}

#[cfg(test)]
mod tests {
    use super::*;
    fn synthetic_bsp()->Bsp{Bsp{entities:String::new(),planes:vec![],textures:vec![],vertices:vec![],visibility:vec![],nodes:vec![],texinfo:vec![],faces:vec![],lighting:vec![],clipnodes:vec![],leafs:vec![],mark_surfaces:vec![],edges:vec![],surfedges:vec![],models:vec![]}}
    #[test]
    fn defaults_only_without_explicit_buyzone(){
        let bsp=synthetic_bsp();
        let spawns=gs_formats::entities::parse("{\"classname\" \"info_player_start\" \"origin\" \"13 25 37\"}\n{\"classname\" \"info_player_deathmatch\" \"origin\" \"-44 66 8\"}").unwrap();
        let v=buy_zones(&bsp,&spawns);assert_eq!(v["method"],"stockSpawnRadiusProjection");
        assert_eq!(v["areas"].as_array().unwrap().len(),2);assert_eq!(v["areas"][0]["team"],"T");assert_eq!(v["areas"][0]["radius"],200.);assert_eq!(v["areas"][1]["origin"],json!([13.,25.,37.]));
        let mut explicit=spawns;explicit.extend(gs_formats::entities::parse("{\"classname\" \"func_buyzone\" \"model\" \"*999\"}").unwrap());
        let v=buy_zones(&bsp,&explicit);assert_eq!(v["method"],"bspBrush");assert_eq!(v["areas"],json!([]));
    }
    #[test]fn native_team_number(){for (raw,expected) in [("0","both"),("1","T"),("2","CT"),("3","both"),("-1","both")]{let ent=gs_formats::entities::parse(&format!("{{\"classname\" \"func_buyzone\" \"team\" \"{raw}\"}}")).unwrap();assert_eq!(team(&ent[0]),expected);}}
}
