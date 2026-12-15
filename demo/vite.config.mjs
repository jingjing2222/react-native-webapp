import { defineConfig } from 'vite';
import webApp from 'react-native-webapp/unplugin';

export default defineConfig({
  plugins: [webApp.vite({ maxBrotliBytes: 100_000 })],
  build: {
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
