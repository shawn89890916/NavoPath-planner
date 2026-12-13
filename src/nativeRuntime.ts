import { Capacitor } from "@capacitor/core";
import { StatusBar, Style } from "@capacitor/status-bar";

if (Capacitor.getPlatform() === "ios") {
  if (window.location.pathname === "/") {
    window.history.replaceState({}, "", "/app");
  }
  document.documentElement.classList.add("is-native-ios");

  const syncStatusBarStyle = () => {
    const theme = document.documentElement.dataset.theme;
    const darkTheme = theme ? theme === "dark" : Boolean(document.querySelector(".df-app.theme-dark"));
    void StatusBar.setStyle({ style: darkTheme ? Style.Dark : Style.Light });
  };

  void StatusBar.setOverlaysWebView({ overlay: true });
  syncStatusBarStyle();
  new MutationObserver(syncStatusBarStyle).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
}
