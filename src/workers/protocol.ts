import type {MeshData} from '../geometry/buildTile'
import type {ImportSettings} from '../geometry/importProp'
import type {Tile,Kind,PropDefinition} from '../geometry/profile'
export type Request=
 |{action:'build';revision:number;tile:Tile;draft:boolean}
 |{action:'export';revision:number;tile:Tile;hybrid:boolean}
 |{action:'import';data:ArrayBuffer;settings:ImportSettings}
 |{action:'library'}
export type Reply=
 |{action:'build';revision:number;mesh:MeshData;draft:boolean}
 |{action:'export';revision:number;bytes:ArrayBuffer;name:string;hybrid:boolean}
 |{action:'import';kind:Kind;def:PropDefinition;item:MeshData}
 |{action:'library';items:Record<Kind,MeshData>}
 |{action:'error';source:Request['action'];revision:number;message:string}
