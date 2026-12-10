// From the Trenchworks checkout: node src/battlefield/build.mjs
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
const root=fileURLToPath(new URL('../../',import.meta.url))
await build({root,configFile:false,base:'./',worker:{format:'es'},build:{outDir:'dist-battlefield',rollupOptions:{input:fileURLToPath(new URL('index.html',import.meta.url))}}})
