//! Recorded text for the local playback overlay only. No commands, HTML or URLs
//! are executed; inspector metadata intentionally remains text-free.
use gs_hltv::world::World;
use gs_protocol::{MsgReader,messages::TempEntity,tempent};
use serde_json::{json,Value};

fn strings(mut bytes:&[u8],limit:usize)->Option<Vec<String>>{
    let mut out=Vec::new();
    while !bytes.is_empty()&&out.len()<limit {
        let n=bytes.iter().position(|&b|b==0)?;
        out.push(String::from_utf8_lossy(&bytes[..n]).into_owned());
        bytes=&bytes[n+1..];
    }
    Some(out)
}
fn user(time:f32,name:&str,p:&[u8])->Option<Value>{
    if !time.is_finite()||p.is_empty(){return None;}
    match name{
        "SayText"=>{
            let mut s=strings(&p[1..],5)?;
            if s.is_empty(){return None;}
            let format=s.remove(0);
            Some(json!({"time":time,"kind":"chat","source":name,"sender":p[0],"format":format,"args":s}))
        }
        "TextMsg"=>{
            let destination=p[0];if !matches!(destination,3|4|5){return None;}
            let mut s=strings(&p[1..],6)?;
            let sender=if destination==5 {if s.is_empty(){return None;}s.remove(0).parse::<u8>().ok()} else {None};
            if s.is_empty(){return None;}
            let format=s.remove(0);
            Some(json!({"time":time,"kind":if destination==4{"hud"}else{"chat"},"source":name,"sender":sender,"destination":destination,"format":format,"args":s,"duration":if destination==4{3.0}else{6.0}}))
        }
        "HudText"|"HudTextPro"|"HudTextArgs"=>{
            let n=p.iter().position(|&b|b==0)?;
            let format=String::from_utf8_lossy(&p[..n]);
            let rest=&p[n+1..];let hint=rest.first().copied().unwrap_or(0)!=0;
            let args=if name=="HudTextArgs" {let count=usize::from(*rest.get(1)?).min(4);strings(rest.get(2..)?,count)?}else{vec![]};
            Some(json!({"time":time,"kind":"hud","source":name,"format":format,"args":args,"hint":hint,"duration":6.5,"y":0.7,"x":-1}))
        }
        _=>None,
    }
}
fn te(time:f32,p:&[u8])->Option<Value>{
    if !time.is_finite()||p.first()!=Some(&29){return None;}
    let mut r=MsgReader::new(p);
    let TempEntity::TextMessage(m)=tempent::parse(&mut r).ok()? else{return None;};
    if r.bad()||!r.at_end(){return None;}
    Some(json!({"time":time,"kind":"hud","source":"TE_TEXTMESSAGE","format":String::from_utf8_lossy(&gs_common::bytestr::encode(&m.text)),"channel":m.channel,"x":m.x,"y":m.y,"color":m.color1,"effect":m.effect,"hold":m.hold,"fadeIn":m.fade_in,"fadeOut":m.fade_out,"duration":m.hold+m.fade_out+if m.effect==2{m.fade_in*m.text.chars().count() as f32}else{m.fade_in}}))
}
fn director(time:f32,p:&[u8])->Option<Value>{
    if !time.is_finite(){return None;}
    let mut r=MsgReader::new(p);
    let effect=r.read_u8();let c=r.read_i32() as u32;
    let x=r.read_f32();let y=r.read_f32();let fade_in=r.read_f32();let fade_out=r.read_f32();let hold=r.read_f32();let _fx=r.read_f32();
    let text=r.read_string();
    if r.bad()||!r.at_end()||[x,y,fade_in,fade_out,hold].iter().any(|v|!v.is_finite()){return None;}
    Some(json!({"time":time,"kind":"hud","source":"Director MESSAGE","format":String::from_utf8_lossy(&gs_common::bytestr::encode(&text)),"x":x,"y":y,"effect":effect,"color":[(c>>16)&255,(c>>8)&255,c&255,255],"hold":hold,"fadeIn":fade_in,"fadeOut":fade_out,"duration":hold+fade_out+if effect==2{fade_in*text.chars().count() as f32}else{fade_in}}))
}
pub fn messages(world:&World)->Value{
    let mut rows:Vec<_>=world.replay_display_messages.iter().filter_map(|m|user(m.time,&super::cstr(&m.name),&m.payload)).collect();
    rows.extend(world.replay_temps.iter().filter_map(|(t,p)|te(*t,p)));
    rows.extend(world.replay_display_director.iter().filter_map(|(t,p)|director(*t,p)));
    rows.sort_by(|a,b|a["time"].as_f64().unwrap_or_default().total_cmp(&b["time"].as_f64().unwrap_or_default()));
    json!(rows)
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn local_text_routing(){
        let m=user(1.,"SayText",b"\x01#Cstrike_Chat_All\0Name\0hello\0").unwrap();
        assert_eq!(m["args"][1],"hello");assert_eq!(m["sender"],1);
        assert!(user(1.,"TextMsg",b"\x02console\0").is_none());
        assert_eq!(user(1.,"TextMsg",b"\x04center\0").unwrap()["kind"],"hud");
        assert_eq!(user(1.,"TextMsg",b"\x053\0#Game_radio\0Name\0test\0").unwrap()["sender"],3);
        assert_eq!(user(1.,"HudTextArgs",b"custom %s\0\x01\x01argument\0").unwrap()["args"][0],"argument");
        assert!(user(1.,"SayText",b"\x01unterminated").is_none());
        assert!(user(1.,"MOTD",b"\x01hello\0").is_none());
    }
}
