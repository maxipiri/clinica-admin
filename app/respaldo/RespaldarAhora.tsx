"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { makeBackup } from "@/app/actions/respaldo";

export function RespaldarAhora({ latestId }: { latestId: string | null }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {latestId && (
          <a
            href={`/respaldo/descargar?id=${latestId}`}
            download
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold"
          >
            Descargar la última copia
          </a>
        )}
        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              const res = await makeBackup();
              setMsg(res.error ? { ok: false, text: res.error } : { ok: true, text: "Copia guardada." });
              if (!res.error) router.refresh();
            })
          }
          className="px-4 py-2 rounded-lg border border-border text-sm font-semibold hover:bg-accent disabled:opacity-50"
        >
          {isPending ? "Guardando..." : "Respaldar ahora"}
        </button>
      </div>
      {msg && <p className={msg.ok ? "text-sm text-emerald-700" : "text-sm text-rose-600"}>{msg.text}</p>}
    </div>
  );
}
