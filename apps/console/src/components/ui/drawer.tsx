'use client';

import { Icon } from './icon';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import { buttonClass } from './index';

/** Panel lateral sobre `<dialog>`: foco atrapado y Escape de serie. Al cerrar vuelve a `closeHref`. */
export function Drawer({ title, closeHref, children }: { title: string; closeHref: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={() => router.push(closeHref, { scroll: false })}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="my-0 ml-auto mr-0 h-dvh max-h-none w-[min(35rem,100%)] max-w-none overflow-y-auto border-l border-border bg-surface p-6 text-text shadow-drawer backdrop:bg-scrim"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <h2 className="min-w-0 break-words text-section-title">{title}</h2>
        <button type="button" className={buttonClass.secondary} onClick={() => ref.current?.close()}>
          <Icon name="cerrar" size={16} /> Cerrar
        </button>
      </div>
      {children}
    </dialog>
  );
}
