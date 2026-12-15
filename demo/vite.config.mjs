import { defineConfig } from 'vite';
import webApp from 'react-native-webapp/unplugin';

export default defineConfig({
  // Preserve the signed size-calculator fixture byte for byte. The device
  // recovery fixture and the Vite tests exercise the default startup detector.
  plugins: [webApp.vite({ maxBrotliBytes: 100_000, detectStartupErrors: false })],
  build: {
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
