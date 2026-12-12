import { localShelf } from './scripts/localShelf'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig({
  plugins: [react(), tailwind(), localShelf()],
  base: './',
  build: {
    rollupOptions: {
      input: [
        'index.html',
        'src/battlefield/index.html',
        'src/foundry/index.html',
        'src/field/index.html',
        'src/field/linked/index.html',
      ],
    },
  },
  worker: { format: 'es' },
})
