import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

interface PhantomPublicKey {
  toString(): string;
}

interface PhantomProvider {
  isPhantom?: boolean;
  publicKey?: PhantomPublicKey | null;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey: PhantomPublicKey }>;
  disconnect: () => Promise<void>;
  on?: (event: "accountChanged" | "connect" | "disconnect", handler: (args?: unknown) => void) => void;
  off?: (event: "accountChanged" | "connect" | "disconnect", handler: (args?: unknown) => void) => void;
}

interface WalletCtx {
  address: string | null;
  connecting: boolean;
  notInstalled: boolean;
  setNotInstalled: (v: boolean) => void;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
}

const Ctx = createContext<WalletCtx | null>(null);

function getProvider(): PhantomProvider | undefined {
  if (typeof window === "undefined") return;
  const w = window as unknown as { phantom?: { solana?: PhantomProvider }; solana?: PhantomProvider };
  const p = w.phantom?.solana ?? w.solana;
  return p?.isPhantom ? p : undefined;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [notInstalled, setNotInstalled] = useState(false);

  useEffect(() => {
    const provider = getProvider();
    if (!provider) return;

    // Jika sudah terhubung sebelumnya di sesi ini, sinkronkan alamatnya
    if (provider.publicKey) {
      setAddress(provider.publicKey.toString());
    } else {
      provider
        .connect({ onlyIfTrusted: true })
        .then((res) => {
          if (res?.publicKey) {
            setAddress(res.publicKey.toString());
          }
        })
        .catch(() => {
          // Abaikan jika belum trusted
        });
    }

    const handleAccountChanged = (nextPubkey?: unknown) => {
      const pubkeyObj = nextPubkey as PhantomPublicKey | null | undefined;
      const nextAddress =
        pubkeyObj && typeof pubkeyObj.toString === "function"
          ? pubkeyObj.toString()
          : provider.publicKey?.toString() ?? null;

      setAddress(nextAddress);
      if (nextAddress) {
        toast.info("Akun Phantom diganti, menyinkronkan role...");
      }
    };

    const handleDisconnect = () => {
      setAddress(null);
    };

    provider.on?.("accountChanged", handleAccountChanged);
    provider.on?.("disconnect", handleDisconnect);

    return () => {
      provider.off?.("accountChanged", handleAccountChanged);
      provider.off?.("disconnect", handleDisconnect);
    };
  }, []);

  const connect = async () => {
    const p = getProvider();
    if (!p) return setNotInstalled(true);
    setConnecting(true);
    try {
      const res = await p.connect();
      setAddress(res.publicKey.toString());
      toast.success("Phantom terhubung ke Solana Devnet");
    } catch {
      toast.error("Koneksi dibatalkan");
    } finally {
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    try {
      await getProvider()?.disconnect();
    } catch {}
    setAddress(null);
    toast("Dompet diputuskan");
  };

  return (
    <Ctx.Provider value={{ address, connecting, notInstalled, setNotInstalled, connect, disconnect }}>
      {children}
    </Ctx.Provider>
  );
}

export function useWallet() {
  const c = useContext(Ctx);
  if (!c) throw new Error("WalletProvider missing");
  return c;
}