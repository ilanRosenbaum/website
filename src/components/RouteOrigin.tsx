import React from "react";
import { useLocation } from "react-router-dom";

export const RouteOrigin = React.createContext("");

// Keep the route we actually left, including browser Back, but not a reload.
export function RouteOriginProvider({ children }: React.PropsWithChildren) {
  const { pathname } = useLocation();
  const [route, setRoute] = React.useState({ pathname, from: "" });
  if (route.pathname !== pathname) setRoute({ pathname, from: route.pathname });
  return <RouteOrigin.Provider value={route.from}>{children}</RouteOrigin.Provider>;
}