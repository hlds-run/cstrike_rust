//! Numeric and simple identifier fields from safe, bounded recorded services.
//! No raw bytes, userinfo, server names, commands, voices or audio contents.
use gs_common::layout::clientdata as cd;
use gs_hltv::world::{World,ReplayServiceRecord};
use gs_protocol::MsgReader;
use serde_json::{Value,json};
fn ident(bytes:&[u8])->Option<String>{
    let s=bytes.split(|&v|v==0).next()?;
    (!s.is_empty()&&s.len()<=128&&s.iter().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'.'|b'/'|b'-'|b'{'|b'}'))).then(||String::from_utf8_lossy(s).into_owned())
}
fn scalar(b:&[u8],i:usize)->i32{i32::from_le_bytes(b[i..i+4].try_into().unwrap())}
fn float(b:&[u8],i:usize)->f32{f32::from_bits(scalar(b,i)as u32)}
fn xyz(b:&[u8],i:usize)->[f32;3]{[float(b,i),float(b,i+4),float(b,i+8)]}
fn fields(world:&World,record:&ReplayServiceRecord)->Option<Value>{
    let p=&record.fields;let len=p.len();let mut r=MsgReader::new(p);
    let mut row=match record.id{
        1|19|20|27|28|30|42=>json!({"signal":true}),
        3|21 if len==20=>{
            let seq=r.read_i32()as u32;let offset=r.read_i32()as u32;let count=r.read_i32()as usize;
            let first=r.read_i32()as usize;let retained=r.read_i32()as usize;
            if count>31||retained>count{return None;}
            let events=world.replay_protocol_events.get(first..first.checked_add(retained)?)?;
            if !events.iter().all(|e|e.service==record.id&&e.packet_time==record.time&&e.packet_sequence==seq&&e.packet_payload_offset==offset){return None;}
            json!({"originalPacket":true,"sourcePacketSequence":seq,"packetPayloadOffset":offset,"eventCount":count,
                "retainedEventCount":retained,"eventsTruncated":count!=retained,"events":events.iter().map(|e|super::protocol_client_fields(world,e)).collect::<Vec<_>>()})
        },
        17 if len>=12&&(len-12)%4==0=>{
            let seq=r.read_i32()as u32;let offset=r.read_i32()as u32;let count=r.read_i32()as u32;
            let retained=(len-12)/4;
            if retained>64||retained>count as usize{return None;}
            let mut players=Vec::with_capacity(retained);
            for _ in 0..retained{
                let raw_slot=r.read_u8();let ping=r.read_u16();let loss=r.read_u8();
                if raw_slot>31||ping>4095||loss>127{return None;}
                players.push(json!({"wireSlot":raw_slot,"slot":raw_slot+1,"ping":ping,"loss":loss}));
            }
            json!({"originalPacket":true,"sourcePacketSequence":seq,"packetPayloadOffset":offset,"playerEntryCount":count,
                "retainedPlayerEntries":retained,"entriesTruncated":count as usize!=retained,"players":players})
        },
        4 if len==4=>json!({"protocol":r.read_i32()}),
        5 if len==2=>json!({"viewEntity":r.read_i16()}),
        7 if len==4=>json!({"serverTime":r.read_f32()}),
        10 if len==6=>json!({"angles":[r.read_hires_angle(),r.read_hires_angle(),r.read_hires_angle()]}),
        11 if len>=17=>{
            let protocol=r.read_i32();let count=r.read_i32();let crc=r.read_i32()as u32;let max=r.read_u8();let local=r.read_u8();let mode=r.read_u8();
            let game=r.read_string();let level=r.read_string();
            json!({"protocol":protocol,"serverCount":count,"mapCrc":crc,"maxClients":max,"playerIndex":local,"gameType":mode,
                "gameDirectory":ident(game.as_bytes()),"map":ident(level.as_bytes()),"privateFieldsOmitted":true})
        },
        12 if len>=2=>{let index=r.read_u8();let style=r.read_string();json!({"styleIndex":index,"pattern":ident(style.as_bytes())})},
        13 if len==5=>json!({"playerIndex":r.read_u8(),"userId":r.read_i32(),"privateFieldsOmitted":true}),
        14 if len>0=>{
            let end=p.iter().position(|&b|b==0)?;
            let version=p.get(end+1..end+3).and_then(|v|v.try_into().ok()).map(u16::from_le_bytes);
            let schema=version.and_then(|v|world.replay_delta_schemas.get(v as usize));
            json!({"deltaName":ident(p),"schemaVersion":version,"descriptorDetailsUnavailable":schema.is_none(),"fieldCount":schema.map(|s|s.field_count),"schemaFields":schema.map(|s|super::replay_snapshots::schema_fields(&s.delta))})
        },
        15 if len==0=>json!({"hltvNoPayload":true,"recipientSlot":null,"clientReceiptAvailable":false}),
        15 if len==140||len==144=>json!({"origin":xyz(p,cd::ORIGIN),"velocity":xyz(p,cd::VELOCITY),"viewModelIndex":scalar(p,cd::VIEWMODEL),
            "punchAngle":xyz(p,cd::PUNCHANGLE),"flags":scalar(p,cd::FLAGS),"waterLevel":scalar(p,cd::WATERLEVEL),"waterType":scalar(p,cd::WATERTYPE),
            "viewOffset":xyz(p,cd::VIEW_OFS),"health":float(p,cd::HEALTH),"ducking":scalar(p,cd::IN_DUCK),"weaponInventoryBits":scalar(p,cd::WEAPONS)as u32,
            "maxSpeed":float(p,cd::MAXSPEED),"fov":float(p,cd::FOV),"weaponAnimation":scalar(p,cd::WEAPONANIM),"weaponId":scalar(p,cd::M_ID),
            "ammoSlots":[scalar(p,cd::AMMO_SHELLS),scalar(p,cd::AMMO_NAILS),scalar(p,cd::AMMO_CELLS),scalar(p,cd::AMMO_ROCKETS)],
            "nextAttack":float(p,cd::NEXT_ATTACK),"deadFlag":scalar(p,cd::DEADFLAG),"privateFieldsOmitted":true}),
        18 if len==11=>{let origin=r.read_coord3();let direction=[0;3].map(|_|f32::from(r.read_i8())*0.0625);let count=match r.read_u8(){255=>1024,c=>u16::from(c)};
            json!({"origin":origin,"direction":direction,"count":count,"colorIndex":r.read_u8()})},
        22 if len==12||len==16=>{
            let count=r.read_i32();let max=r.read_i32();let instances=r.read_i32();
            let index=(len==16).then(||r.read_i32()as u32);
            let receipt=index.and_then(|i|world.replay_baseline_packets.get(i as usize));
            json!({"entityBaselineCount":count,"maximumBaselineEntity":max,"instancedBaselineCount":instances,"decodedSummaryOnly":true,
                "baselineReceiptIndex":index,"baselineReceiptAvailable":receipt.is_some(),"retainedBaselineEntries":receipt.map(|p|p.trace.entries.len()),"baselineTraceCapped":receipt.map(|p|p.trace.capped)})
        },
        24 if len==1=>json!({"paused":r.read_u8()!=0}),
        25 if len==1=>json!({"signonNumber":r.read_u8()}),
        35 if len==2=>json!({"sequence":r.read_u8(),"body":r.read_u8()}),
        36 if len>=2=>{let index=r.read_u8();let name=r.read_string();json!({"decalIndex":index,"name":ident(name.as_bytes())})},
        37 if len==2=>json!({"roomType":r.read_i16()}),
        38 if len==2=>json!({"angle":r.read_hires_angle()}),
        39 if len==18=>{let id=r.read_u8();let size=r.read_u8();let name=r.read_bytes(16);json!({"messageId":id,"size":if size==255{-1}else{i16::from(size)},"name":ident(name)})},
        40 if len==2=>json!({"entityCount":r.read_i16(),"delta":false}),
        41 if len==3=>json!({"entityCount":r.read_i16(),"delta":true,"deltaSequenceByte":r.read_u8()}),
        43 if len==2||len==6=>{
            let count=r.read_u16()&4095;let index=(len==6).then(||r.read_i32()as u32);
            let receipt=index.and_then(|i|world.replay_resource_packets.get(i as usize));
            json!({"resourceCount":count,"resourceNamesOmitted":true,"resourceReceiptIndex":index,"resourceReceiptAvailable":receipt.is_some(),"retainedResourceEntries":receipt.map(|p|p.entries.len()),"consistencyCount":receipt.map(|p|p.consistency_count)})
        },
        44 if len>=97=>{
            let v=[0;16].map(|_|r.read_f32());let footsteps=r.read_u8()!=0;
            let rollangle=r.read_f32();let rollspeed=r.read_f32();let skycolor=[0;3].map(|_|r.read_f32());let skyvec=[0;3].map(|_|r.read_f32());
            let sky=r.read_string();
            json!({"gravity":v[0],"stopSpeed":v[1],"maxSpeed":v[2],"spectatorMaxSpeed":v[3],"accelerate":v[4],
                "airAccelerate":v[5],"waterAccelerate":v[6],"friction":v[7],"edgeFriction":v[8],"waterFriction":v[9],
                "entityGravity":v[10],"bounce":v[11],"stepSize":v[12],"maxVelocity":v[13],"zMax":v[14],"waveHeight":v[15],
                "footsteps":footsteps,"rollAngle":rollangle,"rollSpeed":rollspeed,"skyColor":skycolor,"skyVector":skyvec,"sky":ident(sky.as_bytes())})
        },
        45 if len==8=>json!({"spawnCount":r.read_i32(),"startIndex":r.read_i32()}),
        46 if len==2=>json!({"playerIndex":r.read_u8(),"resourceType":r.read_u8(),"resourceDetailsOmitted":true}),
        47 if len==2=>json!({"pitch":f32::from(r.read_i8())*0.2,"yaw":f32::from(r.read_i8())*0.2}),
        48 if len==4=>json!({"parameters":([0;4].map(|_|r.read_u8()))}),
        50 if len==1=>json!({"subtype":p[0],"active":p[0]==0}),
        54 if len==1=>json!({"cheats":p[0]!=0,"value":p[0],"fallbackDirectoryOmitted":true}),
        _=>return None,
    };
    if record.id==15&&len>0{
        let index=(len==144).then(||u32::from_le_bytes(p[140..144].try_into().unwrap())as usize);
        let packet=index.and_then(|i|world.replay_local_client_packets.get(i));
        row["clientReceiptIndex"]=json!(index);row["clientReceiptAvailable"]=json!(packet.is_some());
        if let Some(packet)=packet{
            row["sourcePacketSequence"]=json!(packet.packet_sequence);row["recipientSlot"]=json!(packet.recipient);
            row["deltaSequenceByte"]=json!(packet.delta_sequence_byte);row["deltaBaseFrame"]=json!(packet.delta_base_frame);
            row["weaponDeltaCount"]=json!(packet.trace.weapon_count);row["retainedWeaponDeltas"]=json!(packet.trace.weapons.len());
            row["clientFieldMask"]=json!(packet.trace.client.as_ref().map(|r|format!("0x{:014x}",r.mask)));
        }
    }
    if r.bad(){return None;}
    row["time"]=json!(record.time);row["serviceId"]=json!(record.id);row["payloadBytes"]=json!(record.payload_bytes);
    Some(row)
}
pub fn records(world:&World,id:u8)->Value{
    json!(world.replay_protocol_services.iter().filter(|r|r.id==id).filter_map(|r|fields(world,r)).collect::<Vec<_>>())
}
