import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { createSwimoraApiMiddleware } from './server/apiHandler.mjs'

function swimoraApiPlugin() {
  const middleware = createSwimoraApiMiddleware()
  return {
    name: 'swimora-api-middleware',
    configureServer(server: { middlewares: { use: (fn: unknown) => void } }) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server: { middlewares: { use: (fn: unknown) => void } }) {
      server.middlewares.use(middleware)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), swimoraApiPlugin()],
  appType: 'spa',
})
