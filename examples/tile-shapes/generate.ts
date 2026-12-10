import Module from 'manifold-3d'
import {writeFileSync} from 'node:fs'
import {fourWayCross} from '../../src/geometry/shapePrototypes/fourWayCross'
import {binaryStl,verifyStl} from '../../src/geometry/binaryStl'
const api=await Module(); api.setup()
const bytes=binaryStl(fourWayCross(api)); verifyStl(bytes)
writeFileSync(new URL('./four-way-cross.stl',import.meta.url),new Uint8Array(bytes))
