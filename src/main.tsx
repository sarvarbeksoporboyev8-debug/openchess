import React, { lazy } from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { SessionProvider } from "./lib/session";
import { ErrorBoundary } from "./shell/ErrorBoundary";
import { installErrorReporter } from "./lib/errorReporter";
import AppShell from "./shell/AppShell";

installErrorReporter();
import Placeholder from "./pages/Placeholder";
import { routes } from "./shell/nav";
import "./styles/global.css";

// Lazy-loaded pages → each route is its own chunk (shared engine/board chunk is
// pulled in on demand). AppShell wraps <Outlet> in <Suspense>.
const Home = lazy(() => import("./pages/Home"));
const Game = lazy(() => import("./pages/Game"));
const Puzzles = lazy(() => import("./pages/Puzzles"));
const AnalysisPage = lazy(() => import("./pages/Analysis"));
const Variants = lazy(() => import("./pages/Variants"));
const Learn = lazy(() => import("./pages/Learn"));
const Theory = lazy(() => import("./pages/Theory"));
const Settings = lazy(() => import("./pages/Settings"));
const Watch = lazy(() => import("./pages/Watch"));
const Tournaments = lazy(() => import("./pages/Tournaments"));
const Broadcasts = lazy(() => import("./pages/Broadcasts"));
const Studies = lazy(() => import("./pages/Studies"));
const Community = lazy(() => import("./pages/Community"));
const Correspondence = lazy(() => import("./pages/Correspondence"));
const Profile = lazy(() => import("./pages/Profile"));
const OnlineGame = lazy(() => import("./pages/OnlineGame"));
const Terms = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Terms })));
const Privacy = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Privacy })));

const ported: Record<string, JSX.Element> = {
  "/game": <Game />,
  "/puzzles": <Puzzles />,
  "/analysis": <AnalysisPage />,
  "/variants": <Variants />,
  "/learn": <Learn />,
  "/theory": <Theory />,
  "/settings": <Settings />,
  "/watch": <Watch />,
  "/tournaments": <Tournaments />,
  "/broadcasts": <Broadcasts />,
  "/studies": <Studies />,
  "/community": <Community />,
  "/correspondence": <Correspondence />,
};
const children = [
  { index: true, element: <Home /> },
  { path: "user/:username", element: <Profile /> },
  { path: "play/:gameId", element: <OnlineGame /> },
  { path: "terms", element: <Terms /> },
  { path: "privacy", element: <Privacy /> },
  ...routes
    .filter((r) => r.path !== "/")
    .map((r) => ({ path: r.path.slice(1), element: ported[r.path] ?? <Placeholder name={r.label} /> })),
];

const router = createBrowserRouter([{ path: "/", element: <AppShell />, children }]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </ErrorBoundary>
  </React.StrictMode>
);
