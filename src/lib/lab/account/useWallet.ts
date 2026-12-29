import { useEffect, useState } from "react";
import { listWallets, watchWallets, type WalletOption } from "@/lib/lab/account/wallets";

/** Wallets found in this browser. Empty until the page has loaded, because wallets announce themselves late. */
export function useWalletOptions(): { options: WalletOption[]; looked: boolean } {
  const [options, setOptions] = useState<WalletOption[]>([]);
  const [looked, setLooked] = useState(false);
  useEffect(() => {
    const refresh = () => setOptions(listWallets());
    refresh();
    setLooked(true);
    const stop = watchWallets(refresh);
    // Some wallets inject a moment after load.
    const late = window.setTimeout(refresh, 800);
    return () => {
      stop();
      window.clearTimeout(late);
    };
  }, []);
  return { options, looked };
}

/** Runs one wallet step at a time and keeps its status and error in plain words. */
export function useWalletStep() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const run = async (fn: (say: (text: string) => void) => Promise<void>) => {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await fn(setStatus);
    } catch (e) {
      setStatus("");
      setError(e instanceof Error && e.message ? e.message : "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, status, error, run, setStatus };
}
