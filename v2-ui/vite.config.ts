import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [tailwindcss()],
  server: { fs: { allow: ['.', '../assets'] } },
  build: { target: 'es2022' },
})
