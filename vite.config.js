import { defineConfig } from 'vite'
import { resolve } from 'path'

export default defineConfig({
  server: {
    port: 4000,
    host: '0.0.0.0'
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        prepayment: resolve(__dirname, 'prepayment.html'),
        privacy: resolve(__dirname, "privacy.html"),
      }
    }
  }
})