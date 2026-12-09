import { getCurrentWindow } from "@tauri-apps/api/window";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { MiniJarvisWidget } from "./components/jarvis/MiniJarvisWidget";
import "./index.css";

function isWidgetWindowMode(): boolean {
  if (typeof window !== "undefined" && window.location.search.includes("window=widget")) {
    return true;
  }
  try {
    return getCurrentWindow().label === "widget";
  } catch {
    return false;
  }
}

const isWidget = isWidgetWindowMode();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isWidget ? <MiniJarvisWidget /> : <App />}
  </React.StrictMode>
);
