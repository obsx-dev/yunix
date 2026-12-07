import React from "react";
import ReactDOM from "react-dom/client";
import DesktopApp from "./DesktopApp";
import "@fontsource-variable/dm-sans";
import "@fontsource/dm-mono/400.css";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <DesktopApp />
  </React.StrictMode>,
);
