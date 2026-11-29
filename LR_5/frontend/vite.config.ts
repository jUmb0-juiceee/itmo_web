import {defineConfig} from 'vite';
import analog from '@analogjs/platform';
export default defineConfig({
  plugins: [analog({prerender: {routes: []}, nitro: {preset: 'node-server'}})],
  build: {target: 'es2022'},
  server: {host: '127.0.0.1', port: 5502},
});
