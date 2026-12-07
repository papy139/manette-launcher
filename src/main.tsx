import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { t } from "./i18n";
import "@fontsource/unbounded/500.css";
import "@fontsource/unbounded/700.css";
import "@fontsource/unbounded/900.css";
import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "@fontsource/chakra-petch/700.css";
import "./index.css";

class Guard extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error(e);
    const last = Number(sessionStorage.getItem("crashAt") ?? 0);
    sessionStorage.setItem("crashAt", String(Date.now()));
    if (Date.now() - last > 15000) setTimeout(() => location.reload(), 1500);
  }
  render() {
    return this.state.failed ? <div id="crash">{t("Un problème est survenu, l'application redémarre…")}</div> : this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Guard>
      <App />
    </Guard>
  </React.StrictMode>,
);
