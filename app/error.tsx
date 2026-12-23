"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { WifiOff } from "lucide-react";

/** Si algo no carga se avisa aquí, en vez de mostrar $0 como si no hubiera plata. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  useEffect(() => console.error(error), [error]);

  return (
    <div role="alert" className="max-w-md mx-auto mt-16 rounded-2xl border border-border bg-card p-6 text-center">
      <WifiOff className="w-8 h-8 mx-auto text-amber-600" aria-hidden />
      <h1 className="mt-3 text-lg font-bold text-foreground">No se pudieron cargar los datos</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Tu información sigue guardada. Revisa la conexión a internet y vuelve a intentarlo.
      </p>
      <button
        type="button"
        disabled={isPending}
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
        className="mt-4 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60"
      >
        {isPending ? "Cargando…" : "Reintentar"}
      </button>
    </div>
  );
}
