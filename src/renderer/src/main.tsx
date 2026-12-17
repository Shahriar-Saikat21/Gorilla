import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { MainWindow } from "./views/MainWindow";
import { Onboarding } from "./views/Onboarding";
import { Overlay } from "./views/Overlay";
import { Panel } from "./views/Panel";
import { startMediaHost } from "./media";

function route(): string {
  return window.location.hash.replace(/^#\/?/u, "") || "panel";
}

function App() {
  const [r, setR] = useState(route());
  useEffect(() => {
    const onHash = (): void => setR(route());
    window.addEventListener("hashchange", onHash);
    const off = window.gorilla.onNavigate((to) => {
      window.location.hash = `#/${to}`;
    });
    return () => {
      window.removeEventListener("hashchange", onHash);
      off();
    };
  }, []);
  const [top, sub] = r.split("/");
  if (top === "overlay") return <Overlay />;
  if (top === "panel") return <Panel />;
  if (top === "onboarding") return <Onboarding />;
  return <MainWindow section={top === "history" ? "history" : (sub ?? "general")} />;
}

const r0 = route().split("/")[0];
const platform = navigator.userAgent.includes("Mac") ? "mac" : navigator.userAgent.includes("Windows") ? "win" : "linux";
document.documentElement.classList.add(platform);
if (r0 !== "panel" && r0 !== "overlay") {
  document.documentElement.classList.add("follow-os");
  document.body.classList.add("page");
}

if (r0 === "media") {
  startMediaHost();
} else {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
