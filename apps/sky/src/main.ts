import { mount } from "svelte";
import "./style.css";
import "./ui/surfaces.css";
import "./ui/controls.css";
import "./ui/pickers.css";
import App from "./App.svelte";
mount(App, { target: document.getElementById("app")! });
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(
        "./sky-worker.js?v=" +
          encodeURIComponent(
            new URL(import.meta.url).pathname.split("/").pop()!,
          ),
        { updateViaCache: "none" },
      )
      .catch(() => {});
  });
}
