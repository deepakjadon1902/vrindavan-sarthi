import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "node:fs";
import { resolveApiBaseUrl } from "./src/lib/apiBaseUrl";
import { resolveAndroidOAuthConfig } from "./src/lib/androidOAuthConfig";

const androidReleaseMarker = "vrs-android-production-api-v2";

const androidAssets = (): Plugin => ({
  name: "android-packaged-assets",
  apply: "build",
  // Without viewport-fit=cover, SystemBars keeps the WebView inside the native insets
  // even on WebViews that can pass system bar insets through to CSS.
  transformIndexHtml(html) {
    return html.replace(", viewport-fit=cover", "");
  },
  writeBundle(output) {
    if (!output.dir) this.error("The Android build requires an asset output directory.");
    const publicDir = path.resolve(__dirname, "public");
    fs.cpSync(publicDir, output.dir, {
      recursive: true,
      filter(source) {
        return !/\.apk$/i.test(source) && source !== path.join(publicDir, "android-app-update.json");
      },
    });
  },
});

const buildModeMarker = (mode: string): Plugin => ({
  name: "android-release-build-mode-marker",
  apply: "build",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "vrs-android-build-mode.txt",
      source: mode === "android" ? androidReleaseMarker : "not-android-production",
    });
  },
});

const manifestHasVerifiedCallback = (manifest: string, hostname: string, callbackPath: string) => {
  const filters = manifest.match(/<intent-filter\b[^>]*>[\s\S]*?<\/intent-filter>/gi) || [];
  return filters.some((filter) => {
    if (
      !/android:autoVerify\s*=\s*["']true["']/i.test(filter) ||
      !/android:name\s*=\s*["']android\.intent\.action\.VIEW["']/i.test(filter) ||
      !/android:name\s*=\s*["']android\.intent\.category\.DEFAULT["']/i.test(filter) ||
      !/android:name\s*=\s*["']android\.intent\.category\.BROWSABLE["']/i.test(filter)
    ) return false;
    const dataTags = filter.match(/<data\b[^>]*\/?\s*>/gi) || [];
    if (dataTags.length !== 1) return false;
    const attributes = Object.fromEntries(
      Array.from(dataTags[0].matchAll(/android:([\w]+)\s*=\s*["']([^"']*)["']/gi), (match) => [match[1], match[2]])
    );
    return attributes.scheme === "https" && attributes.host === hostname && attributes.path === callbackPath;
  });
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // This validation runs before Vite starts bundling. It also makes the
  // production API choice used by api.ts deterministic for Android builds.
  resolveApiBaseUrl(mode, env.VITE_API_BASE_URL);
  const androidOAuth = resolveAndroidOAuthConfig(
    mode,
    env.VITE_ANDROID_OAUTH_CALLBACK_URL,
    env.VITE_ANDROID_OAUTH_APP_LINK_VERIFIED
  );
  if (androidOAuth.enabled) {
    const manifestPath = path.resolve(__dirname, "./android/app/src/main/AndroidManifest.xml");
    let manifest = "";
    try {
      manifest = fs.readFileSync(manifestPath, "utf8");
    } catch {
      throw new Error("Android OAuth cannot be enabled until its verified App Link intent filter is configured.");
    }
    if (!manifestHasVerifiedCallback(manifest, androidOAuth.hostname!, androidOAuth.path!)) {
      throw new Error("Android OAuth cannot be enabled until its verified App Link host and path match the configured callback.");
    }
  }
  const proxyTarget = env.VITE_API_PROXY_TARGET || env.VITE_BACKEND_URL || "http://localhost:5001";
  const devPort = Number(env.VITE_DEV_PORT || 8081);

  return {
    server: {
      host: "::",
      port: Number.isFinite(devPort) && devPort > 0 ? devPort : 8081,
      fs: {
        // Prevent dev server from attempting to crawl outside the project root in locked-down environments.
        strict: true,
        allow: [path.resolve(__dirname)],
      },
      hmr: {
        overlay: false,
      },
      proxy: {
        "/api": {
          target: proxyTarget,
          changeOrigin: true,
        },
        "/uploads": {
          target: proxyTarget,
          changeOrigin: true,
        },
      },
    },
    plugins: [react(), buildModeMarker(mode), ...(mode === "android" ? [androidAssets()] : [])],
    build: {
      ...(mode === "android" ? { outDir: "dist-android", copyPublicDir: false } : {}),
      sourcemap: false,
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks: {
            react: ["react", "react-dom", "react-router-dom"],
            query: ["@tanstack/react-query", "axios", "zustand"],
            motion: ["framer-motion"],
            forms: ["react-hook-form", "@hookform/resolvers", "zod"],
            charts: ["recharts"],
            ui: ["@radix-ui/react-dialog", "@radix-ui/react-dropdown-menu", "@radix-ui/react-select", "lucide-react"],
          },
        },
      },
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
      dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    },
  };
});
