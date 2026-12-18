import { useEffect, useState } from "react";

export interface ResendCountdown {
  /** Seconds left before another code may be requested; zero when idle. */
  secondsLeft: number;
  /** Start (or restart) the cooldown with the backend's reported seconds. */
  startCooldown: (seconds: number) => void;
}

/**
 * Ticking resend cooldown shared by the sign-in and password-recovery pages.
 * The timer only runs while the counter is positive, so an idle page holds no
 * interval.
 */
export function useResendCountdown(): ResendCountdown {
  const [secondsLeft, setSecondsLeft] = useState(0);
  const isCountingDown = secondsLeft > 0;

  useEffect(() => {
    if (!isCountingDown) return;
    const timer = setInterval(() => setSecondsLeft((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearInterval(timer);
  }, [isCountingDown]);

  return { secondsLeft, startCooldown: setSecondsLeft };
}
