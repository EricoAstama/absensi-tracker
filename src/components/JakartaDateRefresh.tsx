"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { jakartaDate } from "@/lib/date-time";

export function JakartaDateRefresh({ serverTime }: { serverTime: number }) {
  const router = useRouter();
  const hydrationMismatch = useRef<string | null>(null);
  const requestedDate = useRef<string | null>(null);

  useEffect(() => {
    const receivedAt = Date.now();
    const serverDate = jakartaDate(new Date(serverTime));
    // A prefetched page can first mount after midnight. Revalidate it once,
    // even when a persistent device-clock offset keeps the dates different.
    const deviceDate = jakartaDate(new Date(receivedAt));
    const mismatch = deviceDate === serverDate ? null : `${serverDate}/${deviceDate}`;
    if (mismatch && hydrationMismatch.current !== mismatch) router.refresh();
    hydrationMismatch.current = mismatch;

    let timer: ReturnType<typeof setTimeout>;
    function checkDate() {
      clearTimeout(timer);
      // Use elapsed time since this server render so a fast device clock
      // cannot refresh early and leave a fully exempt form closed overnight.
      const now = new Date(serverTime + Date.now() - receivedAt);
      const today = jakartaDate(now);
      if (serverDate === today) {
        requestedDate.current = null;
      } else if (requestedDate.current !== today) {
        requestedDate.current = today;
        router.refresh();
      }
      // Jakarta is UTC+7 year-round. Recheck on resume in case the browser
      // suspended the midnight timer while this tab was in the background.
      const nextMidnight = Date.parse(`${today}T00:00:00+07:00`) + 86_400_000;
      timer = setTimeout(checkDate, nextMidnight - now.getTime());
    }
    checkDate();
    document.addEventListener("visibilitychange", checkDate);
    window.addEventListener("pageshow", checkDate);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkDate);
      window.removeEventListener("pageshow", checkDate);
    };
  }, [router, serverTime]);

  return null;
}
