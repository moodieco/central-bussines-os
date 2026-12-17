import { redirect } from "next/navigation";

export default function ProductionDispatchesRedirectPage() {
  redirect("/production/orders");
}
