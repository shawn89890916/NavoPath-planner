try {
  const root = document.documentElement;
  const mode =
    localStorage.getItem("navopath-developer-theme") ||
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
  root.style.backgroundColor = mode === "dark" ? "#171717" : "#F5F1E8";
} catch {}
