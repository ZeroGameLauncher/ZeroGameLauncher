import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react-swc'
import svgr from 'vite-plugin-svgr'
import path from 'path'

const srcAliases = ['backend', 'frontend', 'common'].map((aliasName) => ({
  find: aliasName,
  replacement: path.join(__dirname, 'src', aliasName)
}))

// For src/common/build.ts
const buildInfo = {
  'process.env.COMMIT': JSON.stringify(
    (process.env.GITHUB_SHA ?? '').slice(0, 7)
  ),
  'process.env.BUILT': JSON.stringify(process.env.BUILT ?? '0')
}

export default defineConfig(({ mode }) => ({
  main: {
    // Keeps names readable in logged errors
    esbuild: { minifyIdentifiers: false },
    // Lets the bundler drop the code for other platforms
    define:
      mode === 'development'
        ? {}
        : {
            // The build for macOS runs on Linux
            'process.platform': JSON.stringify(
              process.env.BUILD_PLATFORM ?? process.platform
            ),
            ...buildInfo
          },
    build: {
      rollupOptions: {
        input: 'src/backend/main.ts',
        external: ['original-fs'],
        output: {
          chunkFileNames: `chunks/[name].js`,
          assetFileNames: `chunks/[name].[ext]`
        }
      },
      outDir: 'build/main',
      minify: mode !== 'development',
      sourcemap: mode === 'development' ? 'inline' : false
    },
    resolve: { alias: srcAliases },
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    build: {
      rollupOptions: {
        input: {
          index: 'src/preload/index.ts',
          webviewPreload: 'src/webviewPreload/index.ts'
        },
        output: {
          chunkFileNames: `chunks/[name].js`,
          assetFileNames: `chunks/[name].[ext]`
        }
      },
      outDir: 'build/preload',
      minify: true,
      sourcemap: mode === 'development' ? 'inline' : false
    },
    resolve: { alias: srcAliases },
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    esbuild: { minifyIdentifiers: !process.env.READABLE_NAMES },
    define: buildInfo,
    root: '.',
    build: {
      rollupOptions: {
        input: path.resolve('index.html'),
        output: {
          chunkFileNames: `assets/[name].js`,
          assetFileNames: `assets/[name].[ext]`
        }
      },
      target: 'esnext',
      outDir: 'build',
      emptyOutDir: false,
      minify: true,
      sourcemap: mode === 'development' ? 'inline' : false
    },
    resolve: { alias: srcAliases },
    plugins: [react(), svgr()]
  }
}))
