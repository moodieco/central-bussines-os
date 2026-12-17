import { redirect } from "next/navigation";

export default function ControlAppsRedirectPage() {
  redirect("/control/users");
}
