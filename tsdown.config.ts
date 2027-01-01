import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'react/index': 'src/react/index.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  sourcemap: true,
  fixedExtension: false,
  target: 'es2022',
  deps: {
    neverBundle: ['react', 'react/jsx-runtime'],
  },
});
