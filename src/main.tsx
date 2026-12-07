import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/inter";
import "@/styles/globals.css";

function App() {
  return <div className="p-7 text-[22px] font-semibold">Spendly</div>;
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
