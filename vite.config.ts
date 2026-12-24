import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import postcss from 'postcss';
import {defineConfig, type Plugin} from 'vite';
import {handleAdApiRequest} from './server/adRewardHandler';
import {applyNitroApiCors} from './server/firestoreRestCore';
import {handleFootballApiRequest} from './server/footballHandler';
import {handleNitroCardsApiRequest} from './server/nitroCardsHandler';

const WEBKIT_PREFIXED_PROPS = new Set([
  'backdrop-filter',
  'transform',
  'transform-origin',
  'transform-style',
  'perspective',
  'perspective-origin',
  'backface-visibility',
  'filter',
  'clip-path',
  'mask',
  'mask-image',
  'mask-composite',
  'mask-repeat',
  'mask-size',
  'mask-position',
  'user-select',
  'appearance',
  'font-feature-settings',
  'box-decoration-break',
  'hyphens',
  'animation',
  'animation-name',
  'animation-duration',
  'animation-delay',
  'animation-timing-function',
  'animation-iteration-count',
  'animation-fill-mode',
  'animation-direction',
  'animation-play-state',
  'transition',
  'transition-property',
  'transition-duration',
  'transition-timing-function',
  'transition-delay',
  'flex',
  'flex-direction',
  'flex-wrap',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'align-items',
  'align-self',
  'align-content',
  'justify-content',
  'order',
]);

const DYNAMIC_VH_PATTERN = /\b(\d+(?:\.\d+)?)(?:dvh|svh|lvh)\b/gi;

function androidWebViewCssPrefixPlugin(): Plugin {
  return {
    name: 'nitro-android-webview-webkit-prefixes',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue;
        const source =
          typeof asset.source === 'string'
            ? asset.source
            : Buffer.from(asset.source).toString('utf8');

        const root = postcss.parse(source);

        // 1. Add explicit -webkit- prefixed declarations and vh fallbacks before standard properties
        root.walkDecls((decl) => {
          const prop = decl.prop.toLowerCase();
          const parent = decl.parent;
          if (!parent) return;

          if (prop === 'display') {
            const val = decl.value.trim().toLowerCase();
            if (val === 'flex' || val === 'inline-flex') {
              const webkitVal = `-webkit-${val}`;
              const hasWebkitDisplay = parent.some(
                (n) =>
                  n.type === 'decl' &&
                  n.prop.toLowerCase() === 'display' &&
                  n.value.trim().toLowerCase() === webkitVal
              );
              if (!hasWebkitDisplay) {
                decl.cloneBefore({ prop: 'display', value: webkitVal });
              }
            }
            return;
          }

          if (prop === 'position' && decl.value.trim().toLowerCase() === 'sticky') {
            const hasWebkitSticky = parent.some(
              (n) =>
                n.type === 'decl' &&
                n.prop.toLowerCase() === 'position' &&
                n.value.trim().toLowerCase() === '-webkit-sticky'
            );
            if (!hasWebkitSticky) {
              decl.cloneBefore({ prop: 'position', value: '-webkit-sticky' });
            }
            return;
          }

          if (prop === 'background-clip' && decl.value.trim().toLowerCase() === 'text') {
            const hasWebkitClip = parent.some(
              (n) => n.type === 'decl' && n.prop.toLowerCase() === '-webkit-background-clip'
            );
            if (!hasWebkitClip) {
              decl.cloneBefore({ prop: '-webkit-background-clip', value: 'text' });
            }
            return;
          }

          if (prop === 'overflow-x' && decl.value.trim().toLowerCase() === 'clip') {
            const hasOverflowYVisible = parent.some(
              (n) =>
                n.type === 'decl' &&
                n.prop.toLowerCase() === 'overflow-y' &&
                n.value.trim().toLowerCase() === 'visible'
            );
            const hasOverflowHiddenFallback = parent.some(
              (n) =>
                n.type === 'decl' &&
                n.prop.toLowerCase() === 'overflow-x' &&
                n.value.trim().toLowerCase() === 'hidden'
            );
            if (!hasOverflowYVisible && !hasOverflowHiddenFallback) {
              decl.cloneBefore({ prop: 'overflow-x', value: 'hidden' });
            }
            return;
          }

          if (DYNAMIC_VH_PATTERN.test(decl.value)) {
            DYNAMIC_VH_PATTERN.lastIndex = 0;
            const vhFallback = decl.value.replace(DYNAMIC_VH_PATTERN, '$1vh');
            const hasVhFallback = parent.some(
              (n) =>
                n.type === 'decl' &&
                n.prop.toLowerCase() === prop &&
                n.value.trim().toLowerCase() === vhFallback.trim().toLowerCase()
            );
            if (!hasVhFallback) {
              decl.cloneBefore({ prop: decl.prop, value: vhFallback });
            }
          }

          if (WEBKIT_PREFIXED_PROPS.has(prop)) {
            const webkitProp = `-webkit-${prop}`;
            const alreadyPrefixed = parent.some(
              (n) => n.type === 'decl' && n.prop.toLowerCase() === webkitProp
            );
            if (!alreadyPrefixed) {
              decl.cloneBefore({ prop: webkitProp, value: decl.value });
            }
          }
        });

        // 2. Emit @-webkit-keyframes alongside standard @keyframes for older Android WebView
        const existingWebkitKeyframes = new Set<string>();
        root.walkAtRules('webkit-keyframes', (atRule) => {
          existingWebkitKeyframes.add(atRule.params.trim());
        });
        const standardKeyframes: postcss.AtRule[] = [];
        root.walkAtRules('keyframes', (atRule) => {
          if (!existingWebkitKeyframes.has(atRule.params.trim())) {
            standardKeyframes.push(atRule);
          }
        });
        for (const kf of standardKeyframes) {
          const cloned = kf.clone({ name: '-webkit-keyframes' });
          kf.parent?.insertBefore(kf, cloned);
        }

        asset.source = root.toString();
      }
    },
  };
}

function adRewardApiPlugin(): Plugin {
  const apiMiddleware = async (
    req: import('http').IncomingMessage,
    res: import('http').ServerResponse,
    next: (err?: unknown) => void
  ) => {
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
      if (applyNitroApiCors(req, res)) return;
      if (await handleAdApiRequest(req, res)) return;
      if (await handleNitroCardsApiRequest(req, res)) return;
      if (await handleFootballApiRequest(req, res)) return;
      const pathname = (req.url || '').split('?')[0];
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            ok: false,
            errorCode: 'API_NOT_FOUND',
            error: 'المسار المطلوب في واجهة البرمجة غير موجود.',
          })
        );
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };

  return {
    name: 'nitro-ad-reward-api',
    configureServer(server) {
      server.middlewares.use(apiMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(apiMiddleware);
    },
  };
}

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      adRewardApiPlugin(),
      androidWebViewCssPrefixPlugin(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: [
        'react',
        'react-dom',
        'firebase',
        'firebase/app',
        '@firebase/app',
        '@firebase/component',
      ],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'motion/react',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'firebase/storage',
      ],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) {
              return 'vendor-motion';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('node_modules/leaflet')) {
              return 'vendor-leaflet';
            }
            if (id.includes('node_modules/jsqr')) {
              return 'vendor-jsqr';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
    },
  };
});
