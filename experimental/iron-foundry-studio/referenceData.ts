// Measured envelopes, never digital copies of artwork. Axes X=width, Y=length, Z=height (mm).
export const officialBases = 'https://assets.warhammer-community.com/eng_12-06_warhammer40000_event_companion-s3bfb5f9s1-ivswuij3fo.pdf#page=54'
const bases = 'https://hobbyheaven.org/en-ca/blogs/guides/warhammer-base-size-reference-guide'
const guard = 'https://www.reddit.com/r/Warhammer40k/comments/114uayn/'
const marine = 'https://www.reddit.com/r/PrintedWarhammer/comments/1f4hcc3/'
const armor = 'https://www.reddit.com/r/TheAstraMilitarum/comments/1am6v7z/size_comparisons_for_some_tanks/'
const rhino = 'https://www.reddit.com/r/Grey_Knights/comments/p2h18s/'
const land = 'https://www.reddit.com/r/AdeptusCustodes/comments/1cqzm07/'
const dread = 'https://www.reddit.com/r/Warhammer40k/comments/14fw90s/'
export type Reference = {
  hash:string; name:string; width:number; length:number; height:number
  shape:'human'|'armored'|'heavy'|'walker'|'dread'|'team'|'transport'|'tank'
  note:string; sources:string[]; confidence:'moderate'|'low'
}
function foot(key:string,name:string,shape:Reference['shape'],diameter:number,height:number,
  note:string,sources:string[],confidence:Reference['confidence']='moderate'):Reference {
  return {hash:'reference:'+key,name,shape,width:diameter,length:diameter,height,note,
    sources:[officialBases,...sources],confidence}
}
function hull(key:string,name:string,shape:'tank'|'transport',length:number,width:number,height:number,
  note:string,sources=[armor],confidence:Reference['confidence']='moderate'):Reference {
  return {hash:'reference:'+key,name,shape,width,length,height,note,sources,confidence}
}
export const references:readonly Reference[] = [
  foot('guard','Guardsman','human',25,35,'Astra Militarum infantry, using Cadian Shock Troops as a stand-in. Includes base.',[guard],'low'),
  foot('cadian','Cadian','human',25,35,'Cadian Shock Troops, approximate standing height including base.',[guard]),
  foot('team','Heavy weapons team','team',50,48,'Cadian Heavy Weapons Squad. Photo estimate: ≈38 mm to helmet, ≈48 mm including aerial. Perspective bias; equipment overhang not measured.',['https://www.thegamestore.com/cdn/shop/files/Astra_Militarum-Cadian_Heavy_Weapons_Squad4.jpg?v=1723056360&width=1445'],'low'),
  foot('marine','Space Marine','armored',32,38.2,'Tactical Squad base. Firstborn Vanguard Veteran stand-in, 34.2 sole to helmet + estimated 4 base.',[marine,bases],'low'),
  foot('primaris','Primaris Marine','armored',32,41.6,'Intercessor base. Primaris 37.6 sole to helmet + estimated 4 base.',[marine,bases]),
  foot('terminator','Terminator','heavy',40,46.25,'2023 Terminator, 42.25 sole to armour top + estimated 4 base. Helmet at 39.75 before base.',[marine,bases]),
  foot('sentinel','Armoured Sentinel','walker',80,89,'Approximate assembled height on 80 mm base. Equipment varies.',[armor]),
  foot('dread','Redemptor Dreadnought','dread',90,105,'Upper estimate of 100–105 including base and launcher.',[dread],'low'),
  hull('chimera','Chimera','transport',116,87,65,'Later kit. Check protrusions separately.'),
  hull('russ','Leman Russ','tank',119,78,70,'Hull without side pods. With pods, allow about 105 mm width.'),
  hull('dorn','Rogal Dorn','tank',148,105,84,'No side pods.'),
  hull('rhino','Rhino','transport',127,76.2,50.8,'Approximate 5 × 3 × 2 inch transport.',[rhino],'low'),
  hull('land','Land Raider','transport',170,150,70,'With side pods. Hull width reportedly 100 mm; another sample without pods is about 159 × 127 × 64.',[land,rhino],'low'),
  hull('bane','Baneblade','tank',232,181,100,'Chassis; upper estimate of 85–100 mm height.',[armor],'low'),
]
const lookup = new Map(references.map(r=>[r.hash,r]))
export const referenceInfo = (hash:string) => lookup.get(hash)
export const isReference = (hash:string) => lookup.has(hash)
export const roundBase = (r:Reference) => r.shape!=='transport' && r.shape!=='tank'
export const dimensions = (r:Reference) => roundBase(r)
  ? 'Ø'+r.width+' mm'+' · ≈'+Math.round(r.height)+' mm tall'
  : '≈'+[r.length,r.width,r.height].map(Math.round).join(' × ')+' mm L/W/H'
