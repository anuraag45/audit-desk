"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// While the speed test is pending, re-render the server page every 5 s (up to 2 minutes).
// router.refresh() re-fetches server data without losing the enquiry form's state.
export default function SpeedRefresh() {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => {
      if (++n > 24) return clearInterval(t);
      router.refresh();
    }, 5000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}
