import type { ReactNode } from "react";

export default function PartilhaLayout({ children }: { children: ReactNode }) {
  return <main className="min-h-dvh p-4 sm:p-5 lg:p-6">{children}</main>;
}
