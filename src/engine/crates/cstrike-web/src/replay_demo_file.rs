//! Bounded inspection of the original DEM container, independent of world reset and
//! network snapshot time. Nothing from the container is executed by the inspector.
use gs_common::layout::{demo_header as h,demo_entry as d,demo_info as di,ref_params as rp};
use serde_json::{json,Value};
use std::collections::BTreeMap;
use crate::{i32_at as i32v,f32_at as f32v};
const INDEX_LIMIT:usize=200_000;
const SCAN_LIMIT:usize=1_000_000;
const SETTINGS_LIMIT:usize=4096;
const PACKET_PREFIX:usize=di::SIZE+32;
#[derive(Default)]
struct Group{count:usize,first:Option<f32>,last:Option<f32>,records:Vec<Record>}
struct Record{time:f32,frame:i32,section:usize,offset:usize,payload_bytes:usize,fields:Vec<u8>}
#[derive(Default)]
pub struct DemoFileIndex{groups:BTreeMap<u8,Group>,scanned:usize,indexed:usize,sections:usize,errors:usize,trailing:usize,unterminated:usize,limit:bool,playback_packets:Vec<(u32,[u8;12])>,settings:Vec<Value>,settings_total:usize}
fn read_len(b:&[u8],at:usize)->Option<usize>{usize::try_from(i32::from_le_bytes(b.get(at..at+4)?.try_into().ok()?)).ok()}
fn fixed(b:&[u8],len:usize)->Option<&[u8]>{b.get(..len)}
fn vector(b:&[u8],at:usize)->[f32;3]{[f32v(b,at),f32v(b,at+4),f32v(b,at+8)]}
fn label(id:u8)->(&'static str,&'static str){match id{
 0=>("Sign-on packet","Partial"),1=>("Network packet","Partial"),2=>("Start time","Partial"),3=>("Console command","Excluded"),4=>("Client data","Partial"),5=>("End of section","Partial"),6=>("Local event","Partial"),7=>("Weapon animation","Partial"),8=>("Local sound","Partial"),9=>("Client-DLL data","Excluded"),_=>("Other demo record","Counted")}}
// Type only a single allowlisted client cvar assignment. Do not retain or
// execute arbitrary console text, aliases, binds, chat, userinfo, addresses,
// tokens, or chained commands. The resulting value is evidence of a recorded
// command, not proof the engine accepted it nor a config snapshot.
fn recorded_setting(bytes:&[u8])->Option<(&'static str,Value)>{
 let text=std::str::from_utf8(bytes.split(|b|*b==0).next()?).ok()?.trim();
 if text.contains([';','\n','\r','\\'])||!text.is_ascii(){return None;}
 let (name,value)=text.split_once(char::is_whitespace)?;
 let value=value.trim();
 let value=if let Some(inner)=value.strip_prefix('"'){inner.strip_suffix('"')?}else{value};
 if value.contains('"'){return None;}
 let name=name.to_ascii_lowercase();
 let (key,kind)=match name.as_str(){
  "cl_righthand"=>("cl_righthand",0),"cl_crosshair_translucent"=>("cl_crosshair_translucent",0),
  "cl_dynamiccrosshair"=>("cl_dynamiccrosshair",0),"crosshair"=>("crosshair",0),
  "cl_lw"=>("cl_lw",0),"cl_lc"=>("cl_lc",0),"cl_minmodels"=>("cl_minmodels",0),
  "m_filter"=>("m_filter",0),"m_rawinput"=>("m_rawinput",0),
  "hud_fastswitch"=>("hud_fastswitch",0),"hud_draw"=>("hud_draw",0),
  "cl_crosshair_size"=>("cl_crosshair_size",1),"cl_crosshair_color"=>("cl_crosshair_color",2),
  "cl_bob"=>("cl_bob",3),"cl_bobcycle"=>("cl_bobcycle",3),"cl_bobup"=>("cl_bobup",3),
  "sensitivity"=>("sensitivity",3),"zoom_sensitivity_ratio"=>("zoom_sensitivity_ratio",3),
  "m_pitch"=>("m_pitch",3),"m_yaw"=>("m_yaw",3),"viewsize"=>("viewsize",3),
  "fps_max"=>("fps_max",3),"cl_cmdrate"=>("cl_cmdrate",3),"cl_updaterate"=>("cl_updaterate",3),
  "ex_interp"=>("ex_interp",3),_=>return None};
 let value=match kind{
  0=>{let num=value.parse::<u8>().ok()?;if num>1{return None;}json!(num)},
  1=>match value.to_ascii_lowercase().as_str(){"auto"=>json!("auto"),"small"=>json!("small"),"medium"=>json!("medium"),"large"=>json!("large"),_=>return None},
  2=>{let rgb=value.split_whitespace().map(str::parse::<u8>).collect::<Result<Vec<_>,_>>().ok()?;if rgb.len()!=3{return None;}json!(rgb)},
  _=>{let num=value.parse::<f64>().ok()?;if !num.is_finite()||num.abs()>10_000.{return None;}json!(num)}
 };
 Some((key,value))
}
impl DemoFileIndex{
 pub fn parse(b:&[u8])->Self{
  let mut out=Self::default();
  let Some(dir)=read_len(b,h::DIRECTORY_OFFSET) else{return out};
  let Some(n)=read_len(b,dir).filter(|n|(1..=1024).contains(n))else{return out};
  out.sections=n;
  let mut ranges=Vec::<(usize,usize)>::new();
  for section in 0..n{
   let at=dir+4+section*d::SIZE;
   let playback=read_len(b,at+d::ENTRY_TYPE)==Some(1);
   let Some(start)=read_len(b,at+d::OFFSET)else{out.errors+=1;continue};
   let Some(len)=read_len(b,at+d::FILE_LENGTH)else{out.errors+=1;continue};
   let Some(end)=start.checked_add(len).filter(|end|start>=h::SIZE&&*end<=dir&&*end<=b.len())else{out.errors+=1;continue};
   if ranges.iter().any(|&(s,e)|start<e&&s<end){out.errors+=1;continue}ranges.push((start,end));
   let mut pos=start;let mut terminated=false;
   while pos<end{
    if out.scanned>=SCAN_LIMIT{out.limit=true;return out}
    let Some(header)=b.get(pos..end).and_then(|b|b.get(..9))else{out.errors+=1;break};
    let id=header[0];let time=f32v(header,1);let frame=i32v(header,5);let rest=&b[pos+9..end];
    let payload=match id{
     0|1=>read_len(rest,di::SIZE+28).filter(|n|*n<=65536).and_then(|n|fixed(rest,PACKET_PREFIX+n)),
     2|5=>fixed(rest,0),3=>fixed(rest,64),4=>fixed(rest,32),6=>fixed(rest,84),7=>fixed(rest,8),
     8=>read_len(rest,4).and_then(|n|n.checked_add(24)).and_then(|n|fixed(rest,n)),
     9=>read_len(rest,0).and_then(|n|n.checked_add(4)).and_then(|n|fixed(rest,n)),_=>None};
    let Some(payload)=payload else{out.errors+=1;break};
    out.scanned+=1;
    if id==3&&time.is_finite(){if let Some((name,value))=recorded_setting(payload){
      out.settings_total+=1;
      if out.settings.len()<SETTINGS_LIMIT{out.settings.push(json!({"name":name,"value":value,"fileTime":time,"fileFrame":frame,"source":"recordedDemoConsoleCommand"}));}
    }}
    // The first real network packets in the Playback directory identify the
    // recorded start independently of the server's pre-existing game clock.
    if playback&&id==1&&time.is_finite()&&time>=0.&&out.playback_packets.len()<512 {
      let seq=i32v(payload,di::SIZE) as u32;
      let view=payload[di::REF_PARAMS+rp::VIEWORG..di::REF_PARAMS+rp::VIEWORG+12].try_into().unwrap();
      out.playback_packets.push((seq,view));
    }
    let g=out.groups.entry(id).or_default();g.count+=1;
    if time.is_finite(){g.first=Some(g.first.map_or(time,|v|v.min(time)));g.last=Some(g.last.map_or(time,|v|v.max(time)));}
    if out.indexed<INDEX_LIMIT&&time.is_finite(){
      // Only fixed numeric fields are retained. Skip command/buffer contents,
      // local sample names, network payloads and serialized client pointers.
      let mut fields=Vec::new();match id{
       0|1=>{for (a,z) in [(0,4),(di::REF_PARAMS+rp::VIEWORG,di::REF_PARAMS+rp::VIEWANGLES+12),(di::REF_PARAMS+rp::SIMVEL,di::REF_PARAMS+rp::VIEWHEIGHT+12),(di::REF_PARAMS+rp::PUNCHANGLE,di::REF_PARAMS+rp::PUNCHANGLE+12),(di::VIEW,di::VIEWMODEL+4),(di::SIZE,PACKET_PREFIX)]{fields.extend_from_slice(&payload[a..z]);}},
       4|6|7=>fields.extend_from_slice(payload),
       8=>{fields.extend_from_slice(&payload[..8]);fields.extend_from_slice(&payload[payload.len()-16..]);},
       9=>fields.extend_from_slice(&payload[..4]),_=>{}
      }
      g.records.push(Record{time,frame,section,offset:pos,payload_bytes:payload.len(),fields});out.indexed+=1;
    }
    pos+=9+payload.len();
    if id==5{out.trailing+=end-pos;terminated=true;break}
   }
   if !terminated{out.unterminated+=1;}
  }out
 }
 /// Match a local event's fixed, numeric 84-byte body to the original file
 /// records. Duplicate equal bodies are returned as ambiguous, never assigned
 /// an invented file offset based on a network clock.
 pub(crate) fn local_event_file_index(&self)->BTreeMap<[u8;84],Vec<(usize,usize,i32,f32)>>{
  let mut map=BTreeMap::<[u8;84],Vec<_>>::new();
  if let Some(group)=self.groups.get(&6){for r in &group.records{
   if let Ok(key)=r.fields.as_slice().try_into(){map.entry(key).or_default().push((r.section,r.offset,r.frame,r.time));}
  }}map
 }
 pub(crate) fn playback_packets(&self)->&[(u32,[u8;12])]{&self.playback_packets}
 pub fn recorded_settings(&self)->Value{json!({"changes":self.settings,"matched":self.settings_total,"consoleRecords":self.groups.get(&3).map_or(0,|g|g.count),"complete":self.errors==0&&self.unterminated==0&&!self.limit&&self.settings.len()==self.settings_total})}
 pub fn status(&self)->Value{json!({"sections":self.sections,"framedRecords":self.scanned,"indexedRecords":self.indexed,"framingErrors":self.errors,"trailingBytesAfterTerminator":self.trailing,"unterminatedSections":self.unterminated,"scanLimitReached":self.limit,"complete":self.errors==0&&self.unterminated==0&&!self.limit})}
 pub fn rows(&self)->Vec<Value>{self.groups.iter().map(|(&id,g)|{let (name,coverage)=label(id);json!({"group":"Demo record","id":id.to_string(),"name":name,"coverage":coverage,"count":g.count,"first":g.first,"last":g.last,"indexed":g.records.len()})}).collect()}
 pub fn page(&self,id:&str,offset:usize)->Value{
  let Ok(id)=id.parse::<u8>()else{return json!({"count":0,"indexed":0,"times":[],"details":[]})};
  let Some(g)=self.groups.get(&id)else{return json!({"count":0,"indexed":0,"times":[],"details":[]})};
  let start=offset.min(g.records.len());let records=&g.records[start..(start+100).min(g.records.len())];
  let times=records.iter().map(|r|r.time).collect::<Vec<_>>();let details=records.iter().map(|r|{
    let mut fields=json!({"directoryEntry":r.section,"fileOffset":r.offset,"fileFrame":r.frame,"fileTime":r.time,"payloadBytes":r.payload_bytes});
    let p=&r.fields;let data=match id{
     0|1=>json!({"recordedInfoTime":f32v(p,0),"viewOrigin":vector(p,4),"viewAngles":vector(p,16),"simulationVelocity":vector(p,28),"simulationOrigin":vector(p,40),"viewHeight":vector(p,52),"punchAngle":vector(p,64),"viewModelOrigin":vector(p,76),"viewModelIndex":i32v(p,88),"incomingSequence":i32v(p,92),"sequenceFields":((0..7).map(|i|i32v(p,92+i*4)).collect::<Vec<_>>()),"networkPayloadBytes":i32v(p,120)}),
     4=>json!({"origin":vector(p,0),"viewAngles":vector(p,12),"weaponInventoryBits":i32v(p,24)as u32,"fov":f32v(p,28)}),
     6=>json!({"flags":i32v(p,0),"eventIndex":i32v(p,4),"delay":f32v(p,8),"arguments":{"flags":i32v(p,12),"entity":i32v(p,16),"origin":vector(p,20),"angles":vector(p,32),"velocity":vector(p,44),"ducking":i32v(p,56),"floatParameters":[f32v(p,60),f32v(p,64)],"integerParameters":[i32v(p,68),i32v(p,72)],"booleanParameters":[i32v(p,76),i32v(p,80)]}}),
     7=>json!({"animation":i32v(p,0),"body":i32v(p,4)}),
     8=>json!({"channel":i32v(p,0),"sampleNameBytes":i32v(p,4),"volume":f32v(p,8),"attenuation":f32v(p,12),"flags":i32v(p,16),"pitch":i32v(p,20),"resourceExcluded":true}),
     3=>json!({"commandExcluded":true}),9=>json!({"bufferBytes":i32v(p,0),"bufferExcluded":true}),_=>json!({})};
    fields.as_object_mut().unwrap().extend(data.as_object().unwrap().clone());
    json!({"match":"indexedOccurrence","records":[{"fields":fields,"notes":["Exact DEM container file clock; not a network playback timestamp."]}],"count":1,"indexed":1,"omitted":0})
  }).collect::<Vec<_>>();
  json!({"count":g.count,"indexed":g.records.len(),"offset":start,"times":times,"details":details})
 }
}
#[cfg(test)]
mod tests{
 use super::*;
 fn put32(b:&mut [u8],at:usize,n:i32){b[at..at+4].copy_from_slice(&n.to_le_bytes());}
 fn record(kind:u8,t:f32,frame:i32,bytes:&[u8])->Vec<u8>{let mut b=vec![kind];b.extend_from_slice(&t.to_le_bytes());b.extend_from_slice(&frame.to_le_bytes());b.extend_from_slice(bytes);b}
 fn fixture(sections:&[Vec<u8>])->Vec<u8>{let mut b=vec![0;h::SIZE];let mut dir=Vec::new();for s in sections{let mut entry=vec![0;d::SIZE];put32(&mut entry,d::OFFSET,b.len()as i32);put32(&mut entry,d::FILE_LENGTH,s.len()as i32);dir.extend_from_slice(&entry);b.extend_from_slice(s);}let off=b.len();put32(&mut b,h::DIRECTORY_OFFSET,off as i32);b.extend_from_slice(&(sections.len()as i32).to_le_bytes());b.extend_from_slice(&dir);b}
 #[test]fn recorded_settings_accept_only_typed_allowlist(){
  assert_eq!(recorded_setting(b"cl_righthand 0\0"),Some(("cl_righthand",json!(0))));
  assert_eq!(recorded_setting(b"cl_crosshair_color \"12 34 56\"\0"),Some(("cl_crosshair_color",json!([12,34,56]))));
  assert_eq!(recorded_setting(b"cl_bob 0.01"),Some(("cl_bob",json!(0.01))));
  for invalid in [b"cl_righthand 2".as_slice(),b"cl_bob NaN",b"cl_bob 1;password secret",b"cl_crosshair_color \"12 34 token\"",b"cl_crosshair_size large\nconnect hidden",b"bind x \"secret\"",b"password hidden"]{assert!(recorded_setting(invalid).is_none());}
 }
 #[test]fn file_clock_and_private_bytes(){
  let mut a=record(7,1.,2,&[14,0,0,0,2,0,0,0]);a.extend(record(3,1.,3,&[b'X';64]));a.extend(record(5,2.,4,&[]));a.extend([0xff;3]);
  let mut b=record(7,1.,5,&[8,0,0,0,0,0,0,0]);b.extend(record(5,2.,6,&[]));
  let ix=DemoFileIndex::parse(&fixture(&[a,b]));assert_eq!(ix.status()["complete"],true);assert_eq!(ix.status()["trailingBytesAfterTerminator"],3);
  let first=ix.page("7",0);let r=&first["details"];assert_eq!(r[0]["records"][0]["fields"]["animation"],14);assert_eq!(r[1]["records"][0]["fields"]["animation"],8);assert_eq!(r[1]["records"][0]["fields"]["directoryEntry"],1);
  let cmd=ix.page("3",0).to_string();assert!(!cmd.contains("XXXX"));assert!(cmd.contains("commandExcluded"));
 }
 #[test]fn only_playback_directory_network_packets_seed_real_start(){
  let mut payload=vec![0;PACKET_PREFIX];
  put32(&mut payload,di::SIZE,77);
  payload[di::REF_PARAMS+rp::VIEWORG..di::REF_PARAMS+rp::VIEWORG+12].copy_from_slice(&[1;12]);
  let mut signon=record(1,5.,9,&payload);signon.extend(record(5,5.,9,&[]));
  put32(&mut payload,di::SIZE,123);
  let mut playback=record(0,0.,0,&payload);playback.extend(record(1,0.,0,&payload));playback.extend(record(5,1.,1,&[]));
  let mut demo=fixture(&[signon,playback]);
  let dir=i32v(&demo,h::DIRECTORY_OFFSET) as usize;
  put32(&mut demo,dir+4+d::SIZE+d::ENTRY_TYPE,1);
  let ix=DemoFileIndex::parse(&demo);
  assert_eq!(ix.playback_packets(),&[(123,[1;12])]);
 }
 #[test]fn truncated_record_does_not_invent_fields(){let ix=DemoFileIndex::parse(&fixture(&[record(7,0.,0,&[1,2])]));assert_eq!(ix.status()["complete"],false);assert_eq!(ix.status()["framedRecords"],0);assert_eq!(ix.status()["framingErrors"],1);}
}
