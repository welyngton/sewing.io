import { defineConfig } from 'vite';

// Caminhos relativos: funciona em https://<usuario>.github.io/sewing.io/ e em qualquer outra pasta.
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 2000 },
});
