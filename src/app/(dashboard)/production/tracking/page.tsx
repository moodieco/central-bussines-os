import { redirect } from "next/navigation";

export default function ProductionTrackingRedirectPage() {
  redirect("/production/orders");
}
