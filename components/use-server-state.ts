"use client";

import { useState } from "react";

/** useState for something the server sent and the reader can change here. When the page is read again
 *  (components/refresh-on-return.tsx) and the server's value is a new one, it replaces the one on screen. */
export function useServerState<T>(given: T) {
  const [value, setValue] = useState(given);
  const [read, setRead] = useState(given);
  if (read !== given) {
    setRead(given);
    setValue(given);
  }
  return [value, setValue] as const;
}
