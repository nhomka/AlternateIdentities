import { matchRoute, usePathname } from "./lib/router";
import { Landing } from "./screens/Landing";
import { RoomScreen } from "./screens/RoomScreen";

export function App() {
  const route = matchRoute(usePathname());
  if (route.name === "room") return <RoomScreen key={route.code} code={route.code} />;
  return <Landing />;
}
