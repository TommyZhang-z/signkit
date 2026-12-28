import { env, loggedIn } from "@/lib/backend";
import { Login, Workspace } from "./workspace";
export default async function Home() {
  const origin = new URL(env("APP_URL")).origin;
  return (await loggedIn()) ? (
    <Workspace origin={origin} />
  ) : (
    <Login origin={origin} />
  );
}
