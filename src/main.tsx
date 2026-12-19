import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/source-serif-4/latin-400.css";
import "@fontsource/source-serif-4/latin-600.css";
import "@fontsource/source-serif-4/latin-700.css";
import "@fontsource/source-serif-4/greek-400.css";
import "@fontsource/source-serif-4/greek-600.css";
import "@fontsource/source-serif-4/greek-700.css";
import "@fontsource/source-sans-3/latin-400.css";
import "@fontsource/source-sans-3/latin-600.css";
import "@fontsource/source-sans-3/latin-700.css";
import "@fontsource/source-sans-3/greek-400.css";
import "@fontsource/noto-serif-hebrew/hebrew-400.css";
import "@fontsource/noto-serif-hebrew/hebrew-700.css";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { readLocalStorage, THEME_STORAGE_KEY } from "./lib/safe-browser";
import "./styles.css";

const stored = readLocalStorage(THEME_STORAGE_KEY);
const theme =
  stored === "light" || stored === "dark"
    ? stored
    : window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
document.documentElement.dataset.theme = theme;

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
