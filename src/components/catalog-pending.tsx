"use client";

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";

interface CatalogPendingValue {
  pending: boolean;
  setPending: (pending: boolean) => void;
}

const CatalogPendingContext = createContext<CatalogPendingValue | null>(null);

export function CatalogPendingProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState(false);
  const value = useMemo(() => ({ pending, setPending }), [pending]);
  return <CatalogPendingContext.Provider value={value}>{children}</CatalogPendingContext.Provider>;
}

export function useCatalogPending(): CatalogPendingValue | null {
  return useContext(CatalogPendingContext);
}
