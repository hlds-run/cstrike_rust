//! Original resource-list metadata only. Resource paths are validated and
//! displayed as data, never fetched or executed. Custom hashes, reserved bytes,
//! arbitrary text and non-effect sound names are not exported.
use gs_hltv::world::{World,ReplayResourceEntry};
use serde_json::{json,Value};
const PAGE:usize=32;
fn kind_name(kind:u8)->&'static str{match kind{0=>"sound",1=>"skin",2=>"model",3=>"decal",4=>"generic",5=>"event script",6=>"world",_=>"unknown"}}
fn safe_name(r:&ReplayResourceEntry)->(Option<&str>,Option<String>,bool){
 if r.flags&4!=0{return (None,None,false)}
 let Some(name)=r.name.as_deref()else{return (None,None,false)};
 if r.kind==0{
  let path=crate::effect_path(name.as_bytes());return (path.as_ref().map(|_|name),path,false);
 }
 let l=name.to_ascii_lowercase();
 if r.kind==2&&l.starts_with('*'){return (Some(name),None,true)}
 let path=if matches!(r.kind,1|2|4|6){Some(if l.ends_with(".wad")&&!l.contains('/') {format!("wads/{l}")}else{l})}else{None};
 (Some(name),path,false)
}
pub fn packet(world:&World,index:usize,offset:usize,filter:&str)->Value{
 let Some(p)=world.replay_resource_packets.get(index)else{return json!({"available":false,"reason":"Original resource-list receipt not retained"})};
 let filter=filter.chars().take(128).collect::<String>().trim().to_ascii_lowercase();let resource_index=filter.parse::<u16>().ok();let list_index=filter.strip_prefix('#').and_then(|v|v.parse::<usize>().ok());
 let mut selected=Vec::new();let mut visible=0usize;let mut custom=0usize;
 for (ordinal,r) in p.entries.iter().enumerate(){
  let (name,path,embedded)=safe_name(r);if name.is_some(){visible+=1;}if r.flags&4!=0{custom+=1;}
  let kind=kind_name(r.kind);
  if !filter.is_empty()&&!resource_index.map_or_else(||list_index.map_or_else(||kind.contains(&filter)||name.is_some_and(|n|n.to_ascii_lowercase().contains(&filter))||path.as_ref().is_some_and(|p|p.contains(&filter))||filter=="custom"&&r.flags&4!=0||filter=="omitted"&&name.is_none(),|i|i==ordinal),|i|r.index==i){continue;}
  selected.push((ordinal,r,kind,name,path,embedded));
 }
 let total=selected.len();let start=offset.min(total);
 let resources=selected[start..(start+PAGE).min(total)].iter().map(|(ordinal,r,kind,name,path,embedded)|json!({
    "listIndex":ordinal,"resourceKind":r.kind,"resourceType":kind,"resourceIndex":r.index,"downloadBytes":r.download_bytes,"wireFlags":r.flags,
    "fatalIfMissing":r.flags&1!=0,"wasMissingBit":r.flags&2!=0,"custom":r.flags&4!=0,"customDigestPresent":r.flags&4!=0,"reservedPresent":r.reserved_present,
    "nameBytes":r.name_bytes,"nameLengthCapped":r.name_bytes>=8191,"name":name,"nameExcluded":name.is_none(),"catalogPath":path,"embeddedModel":embedded,"retainedByCore":r.retained_by_core,
 })).collect::<Vec<_>>();
 let consistency=p.consistency.iter().map(|e|json!({"bitWidth":e.bit_width,"encodedValue":e.encoded,"listIndex":e.list_index,"withinDeclaredList":e.list_index<p.declared_count})).collect::<Vec<_>>();
 json!({"available":true,"stateKind":"originalResourceList","resourceReceiptIndex":index,"time":p.time,"sourcePacketSequence":p.packet_sequence,"packetPayloadOffset":p.packet_payload_offset,"packetPayloadBytes":p.packet_payload_bytes,
   "declaredResources":p.declared_count,"retainedResources":p.entries.len(),"visibleNames":visible,"omittedNames":p.entries.len().saturating_sub(visible),"customResources":custom,
   "consistencyPresent":p.consistency_present,"consistencyCount":p.consistency_count,"retainedConsistencyEntries":consistency.len(),"consistencyCapped":consistency.len()<p.consistency_count,"consistency":consistency,
   "filter":filter,"filteredResources":total,"offset":start,"pageSize":PAGE,"resources":resources,
   "note":"Original precache resource-list metadata. List index and resource index are separate. Names are limited to validated asset paths and allowlisted discrete game-effect identifiers. Custom hashes, reserved contents and arbitrary names are excluded; nothing is fetched or executed by this inspector. Catalog presence cannot prove an exact historical asset revision."})
}
#[cfg(test)]
mod tests{
 use super::*;
 fn entry(kind:u8,name:&str,flags:u8)->ReplayResourceEntry{ReplayResourceEntry{kind,index:1,download_bytes:1,flags,name_bytes:name.len(),name:Some(name.into()),reserved_present:false,retained_by_core:true}}
 #[test]fn sound_names_and_custom_assets_are_not_inferred(){
   assert_eq!(safe_name(&entry(0,"weapons/usp_unsil-1.wav",0)),(Some("weapons/usp_unsil-1.wav"),Some("sound/weapons/usp_unsil-1.wav".into()),false));
   assert_eq!(safe_name(&entry(0,"music/example.wav",0)),(None,None,false));
   assert_eq!(safe_name(&entry(2,"models/secret.mdl",4)),(None,None,false));
   assert_eq!(safe_name(&entry(2,"*23",0)),(Some("*23"),None,true));
 }
}
