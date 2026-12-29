import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { applyTheme } from "./lib/theme";
import { Capacitor } from "@capacitor/core";
import { App as NativeApp } from "@capacitor/app";
import { restoreAndroidAuth, useAuthStore } from "./store/authStore";
import "./index.css";

applyTheme("light");

const root = createRoot(document.getElementById("root")!);
const start = () => {
  root.render(<App />);
  if (Capacitor.getPlatform() === "android") {
    void useAuthStore.getState().refreshMe();
    void NativeApp.addListener("backButton", ({ canGoBack }) => {
      const target = document.activeElement ?? document;
      const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      if (target.dispatchEvent(escape) && canGoBack) window.history.back();
    }).catch(() => undefined);
  }
};

if (Capacitor.getPlatform() === "android") {
  root.render(<p className="p-5 text-center text-muted-foreground" role="status">Opening Vrindavan Sarthi…</p>);
  void restoreAndroidAuth().then(start);
} else {
  start();
}
