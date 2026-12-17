// Standalone cloud test build only. The normal Vite config never imports this.
import {defineConfig, mergeConfig} from 'vite'
import studio from '../vite.studio.config'

const seam='       loadOfficial(info,original)\n       return'
export default mergeConfig(studio,defineConfig({
  build:{outDir:'dist-test-toybox-review-probe'},
  plugins:[{
    name:'generated-toybox-review-probe',
    enforce:'pre',
    transform(code,id){
      if(!id.endsWith('/advancedResinPanel.ts'))return
      if(code.split(seam).length!==2)this.error('Fixture renderer seam moved; no probe generated.')
      return code.replace(seam,`       loadOfficial(info,original)
       const probe = (globalThis as any).__toyboxGeneratedFixtureGate
       if (typeof probe !== 'function') return
       const verdict = await probe({bytes:Array.from(original),
         roles:info.parts.map(p=>({id:p.id,role:p.role==='supports'?'support':p.role})),
         selection:source?.key})
       if (verdict==='fixture-saved' && valid(ctl)) {
         const selection=source?.key
         setTimeout(()=>{if(!ctl.signal.aborted && ready() && source?.key===selection &&
             officialInfo===info && officialBytes===original && !task)button('run').click()},0)
       }
       return`)
    },
  }],
}))
