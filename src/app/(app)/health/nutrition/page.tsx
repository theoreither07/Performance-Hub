import { redirect } from "next/navigation";

// Ernaehrung ist seit 2026-12-18 ein eigener Menuepunkt (/ernaehrung) — alte Links weiterleiten.
export default function NutritionRedirect() {
  redirect("/ernaehrung");
}
