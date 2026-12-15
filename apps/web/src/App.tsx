import { ConfirmHost } from "./components/ConfirmDialog";
import { matchRoute, usePathname } from "./lib/router";
import { Landing } from "./screens/Landing";
import { RoomScreen } from "./screens/RoomScreen";

export function App() {
  const route = matchRoute(usePathname());
  return (
    <>
      {route.name === "room" ? <RoomScreen key={route.code} code={route.code} /> : <Landing />}
      <ConfirmHost />
    </>
  );
}
