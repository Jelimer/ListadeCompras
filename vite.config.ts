import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
  },
  build: {
    target: 'es2022',
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: true,
          groups: [
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-zrender',
              test: /[\\/]node_modules[\\/]zrender[\\/]/,
              priority: 22,
            },
            {
              name: 'vendor-echarts',
              test: /[\\/]node_modules[\\/]echarts[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-icons',
              test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-tesseract',
              test: /[\\/]node_modules[\\/](tesseract\.js|tesseract\.js-core)[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-confetti',
              test: /[\\/]node_modules[\\/]canvas-confetti[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-leaflet',
              test: /[\\/]node_modules[\\/]leaflet[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
});
