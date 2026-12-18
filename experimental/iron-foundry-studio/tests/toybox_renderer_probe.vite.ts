// Standalone cloud test build only. The normal Vite config never imports this.
import {defineConfig, mergeConfig} from 'vite'
import studio from '../vite.studio.config'

const seam=' download:offerDownload,\n})\nconst resizePanel'
export default mergeConfig(studio,defineConfig({
  build:{outDir:'dist-test-toybox-review-probe'},
  plugins:[{
    name:'generated-toybox-review-probe',
    enforce:'pre',
    transform(code,id){
      if(!id.endsWith('/main.ts'))return
      if(code.split(seam).length!==2)this.error('Fixture app-entry seam moved; no probe generated.')
      return code.replace(seam,` download:offerDownload,
}, (() => {
  const g = globalThis as any
  if(location.protocol!=='http:' || location.hostname!=='127.0.0.1' ||
      typeof g.__toyboxGeneratedFixtureGate!=='function' || !g.ifsAdvancedResin) return
  return {bridge:{...g.ifsAdvancedResin},prove:g.__toyboxGeneratedFixtureGate}
})())
const resizePanel`)
    },
  }],
}))
