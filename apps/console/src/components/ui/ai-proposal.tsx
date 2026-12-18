import clsx from 'clsx';
import type { ReactNode } from 'react';

/** Fila de una lista que marca, con el color de la IA, lo que la IA ha propuesto y nadie ha decidido aún. */
export function AiProposalItem({ proposed, className, children }: { proposed: boolean; className?: string; children: ReactNode }) {
  return <li className={clsx(className, proposed ? 'bg-ia-subtle' : 'bg-surface')}>{children}</li>;
}
