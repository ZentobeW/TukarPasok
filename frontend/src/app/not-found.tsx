"use client";

import Link from "next/link";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import { LogoMark } from "@/components/icons";
import { useLang } from "@/lib/i18n";

export default function NotFound() {
  const { lang } = useLang();
  const id = lang === "id";

  return (
    <main className="mx-auto flex min-h-dvh max-w-[480px] flex-col justify-center gap-6 px-6">
      <LogoMark size={40} />
      <div>
        <p className="num text-[56px] font-semibold leading-none tracking-[-0.04em] text-muted">404</p>
        <h1 className="mt-4 text-[22px]">{id ? "Halaman ini tidak ada" : "This page doesn't exist"}</h1>
        <p className="mt-1.5 text-muted">{id ? "Alamatnya mungkin salah ketik atau sudah dipindah." : "The address may be mistyped or moved."}</p>
      </div>
      <div>
        <Link href="/" className="btn btn-secondary">
          <ArrowLeftIcon size={16} />
          {id ? "Kembali ke ruang kerja" : "Back to the workspace"}
        </Link>
      </div>
    </main>
  );
}
