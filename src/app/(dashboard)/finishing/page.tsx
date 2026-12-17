import { redirect } from "next/navigation";

export default function FinishingRedirectPage() {
  redirect("/inventory/adjustments");
}
