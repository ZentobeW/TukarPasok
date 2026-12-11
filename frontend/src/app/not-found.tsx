"use client";

import Link from "next/link";
import { useLang } from "@/lib/i18n";

export default function NotFound() {
  const { lang } = useLang();
  const id = lang === "id";

  return (
    <main className="mx-auto flex min-h-dvh max-w-[560px] flex-col justify-center gap-5 px-6">
      <div className="flex items-center gap-4">
        <span aria-hidden="true" className="num flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent-bg text-[17px] font-bold text-accent-ink">
          404
        </span>
        <div>
          <h1 className="text-[26px]">{id ? "Halaman ini tidak ada" : "This page doesn't exist"}</h1>
          <p className="mt-1 text-muted">{id ? "Alamatnya mungkin salah ketik atau sudah dipindah." : "The address may be mistyped or moved."}</p>
        </div>
      </div>
      <div>
        <Link href="/" className="btn btn-secondary">
          {id ? "Kembali ke ruang kerja" : "Back to the workspace"}
        </Link>
      </div>
    </main>
  );
}
