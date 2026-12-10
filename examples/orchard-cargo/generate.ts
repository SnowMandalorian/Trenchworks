import {writeFileSync} from 'node:fs'
import Module from 'manifold-3d'
import {orchardStl} from '../../src/geometry/orchardCargo'
const api=await Module();api.setup();writeFileSync(new URL('orchard-skid.stl',import.meta.url),new Uint8Array(orchardStl(api)))
