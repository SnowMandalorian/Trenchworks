import type {TileProject} from '../editor/projectFile'
import type {MeshData} from '../geometry/buildTile'
import type {ImportSettings} from '../geometry/importProp'
import type {Tile,Kind,PropDefinition} from '../geometry/profile'
// Restore revision must be a fresh tile revision; requestId identifies this load.
export type Request=
 |{action:'restore';revision:number;requestId:number;text:string}
 |{action:'build';revision:number;tile:Tile;draft:boolean}
 |{action:'export';revision:number;tile:Tile;hybrid:boolean}
 |{action:'import';data:ArrayBuffer;settings:ImportSettings}
 |{action:'library'}
export type Reply=
 |({action:'restore';revision:number;requestId:number;mesh:MeshData}&TileProject)
 |{action:'build';revision:number;mesh:MeshData;draft:boolean}
 |{action:'export';revision:number;bytes:ArrayBuffer;name:string;hybrid:boolean}
 |{action:'import';kind:Kind;def:PropDefinition;item:MeshData}
 |{action:'library';items:Record<Kind,MeshData>}
 |{action:'error';source:Exclude<Request['action'],'restore'>;revision:number;message:string}
 |{action:'error';source:'restore';revision:number;requestId:number;message:string}
