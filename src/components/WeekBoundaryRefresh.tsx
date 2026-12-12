"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { nextWeek, weekRange } from "@/lib/date-time";

export function WeekBoundaryRefresh() {
  const router = useRouter();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const nextMonday = nextWeek(weekRange().start);
      const delay = new Date(`${nextMonday}T00:00:00+07:00`).getTime() - Date.now();
      timer = setTimeout(() => {
        router.refresh();
        schedule();
      }, Math.max(1, delay));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [router]);

  return null;
}
