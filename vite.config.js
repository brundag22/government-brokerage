import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Demo mode is STRICTLY opt-in via explicit VITE_DEMO_MODE=true or DEMO=true.
  // Production live builds NEVER enable or fall back to demo mode.
  const demoFlag = env.VITE_DEMO_MODE === 'true' || env.DEMO === 'true';

  return {
    plugins: [react()],
    base: './',
    define: {
      __DEMO_FLAG__: JSON.stringify(demoFlag),
    },
    build: {
      outDir: 'docs',
      emptyOutDir: true,
      sourcemap: false,
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5000',
          changeOrigin: true,
        },
      },
    },
  };
});
