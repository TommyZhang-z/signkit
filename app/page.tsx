import { loggedIn } from "@/lib/backend";
import { Login, Workspace } from "./workspace";
export default async function Home() {
  return (await loggedIn()) ? <Workspace /> : <Login />;
}
