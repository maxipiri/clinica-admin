"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MessageCircle, PhoneOff } from "lucide-react";
import { whatsappLink } from "@/lib/whatsapp";
import { formatCLP } from "@/lib/utils";

type Trato = "Don" | "Sra.";
const KEY = "clinica-admin:trato-pacientes";

// Nombres que terminan en "a" pero son de hombre, y al revés (los más comunes)
const HOMBRES_A = ["luca", "nicola", "andrea", "joshua", "elias", "jonas", "tobias", "matias", "isaias", "jeremias"];
const MUJERES_OTRA = ["isabel", "raquel", "carmen", "pilar", "ruth", "beatriz", "inés", "ines", "mercedes", "dolores", "rocio", "rocío", "consuelo", "soledad", "luz", "maribel", "nicole", "yasmin", "jazmin", "ester", "esther", "lourdes", "abigail", "belen", "belén", "marisol", "rosario", "ingrid", "evelyn", "karen", "noemi", "noemí", "elizabeth", "margarita"];

function adivinarTrato(nombre: string): Trato {
  const n = nombre.trim().split(/\s+/)[0].toLowerCase();
  if (MUJERES_OTRA.includes(n)) return "Sra.";
  if (HOMBRES_A.includes(n)) return "Don";
  return n.endsWith("a") ? "Sra." : "Don";
}

function capitalizar(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

/** Botón de recordatorio por WhatsApp, siempre de usted (Don / Sra.). */
export function RecordatorioWhatsApp({
  patientId,
  name,
  phone,
  balance,
  items,
}: {
  patientId: string;
  name: string;
  phone: string | null;
  balance: number;
  items: string[];
}) {
  const [trato, setTrato] = useState<Trato>(() => adivinarTrato(name));

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
      if (saved[patientId] === "Don" || saved[patientId] === "Sra.") setTrato(saved[patientId]);
    } catch {}
  }, [patientId]);

  function cambiar(t: Trato) {
    setTrato(t);
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
      saved[patientId] = t;
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {}
  }

  const nombre = capitalizar(name.trim().split(/\s+/)[0] || "");
  const saludo = trato === "Don" ? `Estimado Don ${nombre}` : `Estimada Sra. ${nombre}`;
  const mensaje =
    `${saludo}, le saludamos de Clínica Plaza Dent. ` +
    `Le recordamos que tiene un saldo pendiente de ${formatCLP(balance)} (${items.join(", ")}). ` +
    `Puede abonarlo en su próxima visita o por transferencia. Muchas gracias por su preferencia.`;
  const wa = whatsappLink(phone, mensaje);

  if (!wa) {
    return (
      <Link
        href={`/pacientes`}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-xs text-muted-foreground hover:bg-accent"
        title="Agregue el celular del paciente para enviarle WhatsApp"
      >
        <PhoneOff className="w-4 h-4" /> Sin celular
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <div className="inline-flex rounded-lg border border-border overflow-hidden text-xs" role="group" aria-label="Trato">
        {(["Don", "Sra."] as Trato[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => cambiar(t)}
            className={`px-2 py-2 font-semibold ${trato === t ? "bg-emerald-600 text-white" : "text-muted-foreground hover:bg-accent"}`}
            aria-pressed={trato === t}
          >
            {t}
          </button>
        ))}
      </div>
      <a
        href={wa}
        target="_blank"
        rel="noopener noreferrer"
        title={mensaje}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
      >
        <MessageCircle className="w-4 h-4" /> WhatsApp
      </a>
    </div>
  );
}
