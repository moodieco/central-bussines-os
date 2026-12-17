import { redirect } from "next/navigation";

export default function HppRedirectPage() {
  redirect("/finance/valuation?tab=hpp");
}
