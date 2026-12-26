import { createRoot } from "react-dom/client";
import "../app.css";
import "../mobile-execution.css";
import "../ui-primitives.css";
import { DeveloperApp } from "./DeveloperApp";
import "./developer.css";
createRoot(document.getElementById("root")!).render(<DeveloperApp />);
