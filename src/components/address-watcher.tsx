"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/** Reports search changes to a parent without pulling the rest of the page into client rendering. */
export function AddressWatcher({ onChange }: { onChange: (search: string) => void }) {
  const search = useSearchParams().toString();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    onChangeRef.current(search);
  }, [search]);

  return null;
}
