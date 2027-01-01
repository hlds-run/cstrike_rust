//! Lazy typed receipts for original local client and weapon data delta masks.
//! No weapon state is inferred from zeroed or missing fields, and client strings
//! (including physinfo) are never exposed.
use gs_hltv::{delta::dt,world::{World,ReplayLocalDeltaReceipt}};
use serde_json::{json,Value};
use crate::replay_snapshots::{decoded_wire_value,field_label,schema_fields};
pub(crate) fn receipt(world:&World,r:&ReplayLocalDeltaReceipt)->Value{
 let schema=r.schema_version.and_then(|v|world.replay_delta_schemas.get(v as usize));let mut pos=0usize;let mut fields=Vec::new();
 for i in 0..64{if r.mask&(1u64<<i)==0{continue;}
  let field=schema.and_then(|s|s.delta.fields.get(i));let numeric=r.numeric_mask&(1u64<<i)!=0;
  let value=if numeric{let bits=r.values.get(pos).copied();pos+=1;field.zip(bits).and_then(|(f,b)|decoded_wire_value(f,b))}else{None};
  fields.push(json!({"index":i,"name":field.and_then(field_label),"value":value,"available":value.is_some(),"excluded":field.is_some_and(|f|f.kind&!dt::SIGNED==dt::STRING)}));
 }
 json!({"schemaVersion":r.schema_version,"schema":schema.map(|s|json!({"name":s.name,"fieldCount":s.field_count,"fields":schema_fields(&s.delta)})),"fieldMask":format!("0x{:014x}",r.mask),"fieldMaskBytes":r.mask_bytes,"presentFields":r.mask.count_ones(),"numericFields":r.numeric_mask.count_ones(),"fields":fields})
}
pub fn packet(world:&World,index:usize)->Value{
 let Some(p)=world.replay_local_client_packets.get(index)else{return json!({"available":false,"reason":"Local client receipt not retained"})};
 let weapons=p.trace.weapons.iter().map(|(i,r)|json!({"weaponIndex":i,"delta":receipt(world,r)})).collect::<Vec<_>>();
 json!({"available":true,"receiptIndex":index,"stateKind":"originalLocalClientDelta","time":p.time,"decoderTimeBase":p.trace.time_base,"sourcePacketSequence":p.packet_sequence,"recipientSlot":p.recipient,
 "deltaSequenceByte":p.delta_sequence_byte,"deltaBaseFrame":p.delta_base_frame,"packetPayloadOffset":p.packet_payload_offset,"packetPayloadBytes":p.packet_payload_bytes,
 "clientData":p.trace.client.as_ref().map(|r|receipt(world,r)),"weaponDeltaCount":p.trace.weapon_count,"retainedWeaponDeltas":weapons.len(),"weapons":weapons,
 "note":"Original selected delta fields only, captured before recompression. Weapon index is the virtual game protocol record index, not an inferred weapon ID. Fields absent from the mask and all string contents are omitted."})
}
pub fn summary(world:&World)->Value{
 let records=&world.replay_local_client_packets;let mut weapon_count=0;let mut numeric=0usize;let mut retained_weapons=0;for p in records{weapon_count+=p.trace.weapon_count;retained_weapons+=p.trace.weapons.len();numeric+=p.trace.client.as_ref().map_or(0,|r|r.values.len())+p.trace.weapons.iter().map(|(_,r)|r.values.len()).sum::<usize>();}
 json!({"retainedPackets":records.len(),"weaponDeltaCount":weapon_count,"retainedWeaponDeltas":retained_weapons,"numericValues":numeric})
}

/// A virtual-game equipment value whose origin was an explicitly selected
/// field. A later delta can inherit the value only from its referenced known
/// base frame, never from a guessed chronological state.
#[derive(Clone,Copy,Debug,PartialEq)]
struct Observed<T>{value:T,time:f32,frame:u32,packet:u32}
impl<T:Copy> Observed<T>{fn new(value:T,time:f32,frame:u32,packet:u32)->Self{Self{value,time,frame,packet}}}
#[derive(Clone,Copy,Debug,Default,PartialEq)]
struct WeaponKnown{id:Option<Observed<u8>>,clip:Option<Observed<Option<u8>>>,reloading:Option<Observed<bool>>}
#[derive(Clone,Debug,PartialEq)]
struct EquipmentKnown{active:Option<Observed<u8>>,inventory:Option<Observed<u32>>,weapons:[WeaponKnown;64]}
impl Default for EquipmentKnown{fn default()->Self{Self{active:None,inventory:None,weapons:[WeaponKnown::default();64]}}}
fn observation<T>(v:Option<Observed<T>>,value:impl FnOnce(T)->Value)->Value{v.map_or(Value::Null,|o|json!({"value":value(o.value),"observedTime":o.time,"observedFrame":o.frame,"sourcePacketSequence":o.packet}))}
fn apply_weapon_id(w:&mut WeaponKnown,id:Option<Observed<u8>>){
 if id.is_none_or(|o|o.value==0){*w=WeaponKnown::default();return;}
 if w.id.map(|o|o.value)!=id.map(|o|o.value){*w=WeaponKnown::default();}
 w.id=id;
}
/// Small, recipient-local equipment snapshot stream. Rebuild only explicitly
/// observed values through the actual referenced delta-base frame. A missing
/// base, missing schema, identity reset or unobserved field never invents data.
/// Match receipt to exact stored packet for playback clock; other receipts
/// remain available in the event inspector only.
pub fn hud_events(world:&World)->Value{
 use std::collections::{HashMap,VecDeque};
 if world.is_hltv||!world.is_player_index(world.player_num+1){return json!([]);}
 let slot=world.player_num+1;
 let mut clock:HashMap<(u32,u32),Option<(f32,u32,Option<i32>)>>=HashMap::new();
 for id in world.frame_ids(){if let Some(f)=world.frame(id){let p=f.replay_source;
  if p.has_svc_time&&p.ingest_time.is_finite()&&f.time.is_finite()&&p.entity_packet.is_some_and(|p|p.decoded_valid){
   let identity=world.player_history.partition_point(|(seq,_)|*seq<=f.seqnr).checked_sub(1).and_then(|i|world.player_history.get(i)).and_then(|(_,players)|players.get((slot-1)as usize)).and_then(|(name,_,uid)|(!name.is_empty()).then_some(*uid));
   let key=(p.packet_sequence,p.ingest_time.to_bits());clock.entry(key).and_modify(|v|*v=None).or_insert(Some((f.time,f.seqnr,identity)));
  }
 }}
 let mut rows=Vec::new();let mut cache:HashMap<u32,(Option<i32>,EquipmentKnown)>=HashMap::new();let mut order=VecDeque::new();let mut previous=EquipmentKnown::default();
 // The actual GoldSrc reference sequence is an 8-bit packet index. Keeping
 // 1024 stored frames is deliberately bounded; missing older bases invalidate
 // inherited knowledge rather than reusing the wrong weapon mapping.
 for packet in &world.replay_local_client_packets{
  if packet.recipient!=Some(slot){continue;}
  let Some(Some((time,frame_seq,identity)))=clock.get(&(packet.packet_sequence,packet.time.to_bits())).copied()else{continue};
  let base=packet.delta_sequence_byte.and(packet.delta_base_frame).and_then(|b|cache.get(&b)).filter(|(who,_)|*who==identity).map(|(_,state)|state);
  let base_resolved=packet.delta_sequence_byte.is_none()||base.is_some();
  let mut state=base.cloned().unwrap_or_default();
  let obs=|v|Observed::new(v,time,frame_seq,packet.packet_sequence);
  if let Some(r)=&packet.trace.client{
   if !schema_available(world,r,"clientdata_t")&&r.mask!=0{state.active=None;state.inventory=None;}
   if let Some(value)=numeric_selected(world,r,"clientdata_t","m_iId"){state.active=value.and_then(weapon_id).map(obs);}
   if let Some(mask)=numeric_selected(world,r,"clientdata_t","weapons"){
    state.inventory=mask.and_then(inventory_mask).map(|v|Observed::new(v,time,frame_seq,packet.packet_sequence));
    if let Some(mask)=state.inventory{for w in &mut state.weapons{if w.id.is_some_and(|id|mask.value&(1u32<<id.value)==0){*w=WeaponKnown::default();}}}
   }
  }else{state.active=None;state.inventory=None;}
  if packet.trace.weapon_count!=packet.trace.weapons.len(){state.weapons=[WeaponKnown::default();64];}
  for (index,r) in &packet.trace.weapons{
   let Some(w)=state.weapons.get_mut(*index as usize)else{continue};
   if !schema_available(world,r,"weapon_data_t")&&r.mask!=0{*w=WeaponKnown::default();continue;}
   if let Some(id)=numeric_selected(world,r,"weapon_data_t","m_iId"){apply_weapon_id(w,id.and_then(weapon_id).map(obs));}
   if w.id.is_none(){continue;}
   if let Some(clip)=numeric_selected(world,r,"weapon_data_t","m_iClip"){w.clip=clip.and_then(clip_value).map(|v|Observed::new(v,time,frame_seq,packet.packet_sequence));}
   if let Some(reload)=numeric_selected(world,r,"weapon_data_t","m_fInReload"){w.reloading=reload.and_then(bool_value).map(|v|Observed::new(v,time,frame_seq,packet.packet_sequence));}
  }
  if state!=previous{
   let weapons=state.weapons.iter().enumerate().filter_map(|(i,w)|w.id.map(|_|json!({"weaponIndex":i,"id":observation(w.id,|v|json!(v)),"clip":observation(w.clip,|v|json!(v)),"reloading":observation(w.reloading,|v|json!(v))}))).collect::<Vec<_>>();
   rows.push(json!({"kind":"localEquipmentSnapshot","slot":slot,"time":time,"source":"recorded_client_weapon_delta","sourcePacketSequence":packet.packet_sequence,"packetTime":packet.time,"frameSequence":frame_seq,"deltaBaseFrame":packet.delta_base_frame,"baseResolved":base_resolved,"active":observation(state.active,|v|json!(v)),"inventory":observation(state.inventory,|v|json!(v)),"weapons":weapons}));
   previous=state.clone();
  }
  if !cache.contains_key(&frame_seq){order.push_back(frame_seq);}
  cache.insert(frame_seq,(identity,state));
  while order.len()>1024{if let Some(old)=order.pop_front(){cache.remove(&old);}}
 }
 json!(rows)
}
fn schema_available(world:&World,r:&ReplayLocalDeltaReceipt,name:&str)->bool{
 r.schema_version.and_then(|v|world.replay_delta_schemas.get(v as usize)).is_some_and(|s|s.name==name)
}
// None means not selected by this original packet. Some(None) means selected
// but unavailable or invalid, so a previous known value must not survive it.
fn numeric_selected(world:&World,r:&ReplayLocalDeltaReceipt,schema_name:&str,name:&str)->Option<Option<Value>>{
 let schema=world.replay_delta_schemas.get(r.schema_version?as usize)?;
 if schema.name!=schema_name{return None;}
 let mut matched=schema.delta.fields.iter().enumerate().take(64).filter(|(i,f)|r.mask&(1u64<<i)!=0&&field_label(f)==Some(name));
 let (i,f)=matched.next()?;if matched.next().is_some()||r.numeric_mask&(1u64<<i)==0{return Some(None);}
 let pos=(r.numeric_mask&((1u64<<i)-1)).count_ones()as usize;
 Some(r.values.get(pos).and_then(|bits|decoded_wire_value(f,*bits)))
}
fn integral(v:Value)->Option<i64>{v.as_i64().or_else(||v.as_f64().filter(|x|x.is_finite()&&x.fract()==0.0&&*x>=i32::MIN as f64&&*x<=u32::MAX as f64).map(|x|x as i64))}
fn weapon_id(v:Value)->Option<u8>{let x=integral(v)?;(0..=31).contains(&x).then_some(x as u8)}
fn clip_value(v:Value)->Option<Option<u8>>{let x=integral(v)?;if x== -1||x==255{Some(None)}else{(0..=254).contains(&x).then_some(Some(x as u8))}}
fn bool_value(v:Value)->Option<bool>{match integral(v)?{0=>Some(false),1=>Some(true),_=>None}}
fn inventory_mask(v:Value)->Option<u32>{let x=integral(v)?;if x<0{i32::try_from(x).ok().map(|x|x as u32)}else{u32::try_from(x).ok()}}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn weapon_mapping_change_or_zero_invalidates_inherited_clip(){
  let mut w=WeaponKnown{id:Some(Observed::new(16,1.,1,1)),clip:Some(Observed::new(Some(12),1.,1,1)),reloading:Some(Observed::new(true,1.,1,1))};
  apply_weapon_id(&mut w,Some(Observed::new(16,2.,2,2)));assert_eq!(w.clip.unwrap().value,Some(12));
  apply_weapon_id(&mut w,Some(Observed::new(29,3.,3,3)));assert_eq!(w.id.unwrap().value,29);assert!(w.clip.is_none());assert!(w.reloading.is_none());
  apply_weapon_id(&mut w,Some(Observed::new(0,4.,4,4)));assert_eq!(w,WeaponKnown::default());
 }
 #[test]fn equipment_values_keep_explicit_zero_and_no_magazine(){
  assert_eq!(weapon_id(json!(0)),Some(0));assert_eq!(weapon_id(json!(32)),None);assert_eq!(weapon_id(json!(16.5)),None);
  assert_eq!(clip_value(json!(0)),Some(Some(0)));assert_eq!(clip_value(json!(-1)),Some(None));assert_eq!(clip_value(json!(255)),Some(None));assert_eq!(clip_value(json!(-2)),None);
  assert_eq!(inventory_mask(json!(2684420096u32)),Some(2684420096));assert_eq!(inventory_mask(json!(-1)),Some(u32::MAX));assert_eq!(bool_value(json!(0.0)),Some(false));assert_eq!(bool_value(json!(2)),None);
 }
}
