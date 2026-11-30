import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
// Polices embarquées (rien n'est chargé depuis Internet) : Unbounded pour les titres, Chakra Petch pour le texte.
import "@fontsource/unbounded/500.css";
import "@fontsource/unbounded/700.css";
import "@fontsource/unbounded/900.css";
import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "@fontsource/chakra-petch/700.css";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
