import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { queryClient } from "@/app/query-client";
import { router } from "@/app/router";
import { restoreSession } from "@/auth/session";
import { initMonitoring } from "@/lib/monitoring";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

initMonitoring();

// Silently restore the session from the refresh cookie; guards wait for it.
void restoreSession();

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
