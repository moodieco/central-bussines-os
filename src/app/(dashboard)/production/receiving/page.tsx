import { redirect } from "next/navigation";

export default function ProductionReceivingRedirectPage() {
  redirect("/production/orders");
}
