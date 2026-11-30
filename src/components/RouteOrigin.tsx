import React from "react";
import { useLocation, useNavigate } from "react-router-dom";

export const RouteOrigin = React.createContext("");
// Cached map actions use absolute paths; dispatch through the current router.
export const MapNavigate = React.createContext<(url: string) => void>(() => { throw new Error("Missing map router"); });

// Keep the route we actually left, including browser Back, but not a reload.
export function RouteOriginProvider({ children }: React.PropsWithChildren) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const latest = React.useRef(navigate);
  React.useLayoutEffect(() => { latest.current = navigate; }, [navigate]);
  const go = React.useCallback((url: string) => latest.current(url), []);
  const [route, setRoute] = React.useState({ pathname, from: "" });
  if (route.pathname !== pathname) setRoute({ pathname, from: route.pathname });
  return <MapNavigate.Provider value={go}><RouteOrigin.Provider value={route.from}>{children}</RouteOrigin.Provider></MapNavigate.Provider>;
}