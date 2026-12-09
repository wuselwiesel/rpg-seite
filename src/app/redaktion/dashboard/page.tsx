import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isAppAdmin } from "@/lib/account-marks";
import type { DashboardDaten } from "@/lib/admin-dashboard";
import { DashboardView } from "./dashboard-view";

export const metadata = { title: "Dashboard" };

// Verlauf, Mitglieder und Welten für App-Admins (die Datenbank-Funktion admin_dashboard prüft das selbst).
// Testkonten, das offizielle Konto und die Übungswelt zählen nicht mit; es kommen nur Zahlen und Namen, nie Inhalte.
export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!(await isAppAdmin())) notFound();

  const { data, error } = await supabase.rpc("admin_dashboard");
  if (error || !data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="mb-2 font-serif text-3xl text-fg">Dashboard</h1>
        <p className="text-sm text-muted">Die Zahlen sind noch nicht eingerichtet (supabase/migration_admin_dashboard.sql). {error?.message}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8">
      <div>
        <h1 className="font-serif text-3xl text-fg">Dashboard</h1>
        <p className="mt-1 text-sm text-muted">
          Wie Wortwinkel genutzt wird. Eine kurze Fassung mit Registrierungen steht unter{" "}
          <Link href="/redaktion/ueberblick" className="underline underline-offset-2 hover:text-fg">
            Überblick
          </Link>
          .
        </p>
      </div>
      <DashboardView daten={data as DashboardDaten} />
    </div>
  );
}
