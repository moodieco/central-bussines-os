import { redirect } from "next/navigation";

export default function LegacyArchivedProductsRedirectPage() {
  redirect("/production/products/archived");
}
